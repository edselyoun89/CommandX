"""Read the public identity of a single SSH destination without authenticating."""

import socket
from contextlib import closing

import paramiko
from django.conf import settings
from rest_framework.response import Response
from rest_framework.views import APIView

from .host_trust import RestrictedDestination, parse_key, public_socket
from .models import Server
from .parsers import ObjectParser
from .serializers import HostEndpointSerializer


def read_identity(host, port, preferred=()):
    # In hosted installations connect to the vetted address, without resolving twice.
    sock = (
        socket.create_connection((host, port), timeout=5)
        if settings.LOCAL_MODE
        else public_socket(host, port, 5)
    )
    with closing(sock), paramiko.Transport(sock) as transport:
        transport.banner_timeout = 5
        transport.handshake_timeout = 5
        if preferred:
            # Prefer previously seen algorithms, including SHA-2 signatures for an RSA key.
            options = transport.get_security_options()

            def priority(algorithm):
                name = 'ssh-rsa' if algorithm.startswith('rsa-sha2-') else algorithm
                return preferred.index(name) if name in preferred else len(preferred)

            options.key_types = sorted(options.key_types, key=priority)
        transport.start_client(timeout=6)
        key = transport.get_remote_server_key()
        line = f'{key.get_name()} {key.get_base64()}'
        parse_key(line)
        return line, key.fingerprint


def trusted_keys(user, host, port):
    pinned = Server.objects.filter(created_by=user, host__iexact=host, port=port).exclude(host_key='')
    lines = list(pinned.order_by('pk').values_list('host_key', flat=True))
    known = settings.PROJECT_ROOT / 'known_hosts'
    if not lines and settings.LOCAL_MODE and known.exists():
        lookup = host if port == 22 else f'[{host}]:{port}'
        keys = paramiko.HostKeys(str(known)).lookup(lookup)
        if keys:
            lines = [f'{key.get_name()} {key.get_base64()}' for key in keys.values()]
    return lines


class HostIdentityView(APIView):
    parser_classes = [ObjectParser]
    throttle_scope = 'host_identity'

    def post(self, request):
        if set(request.data) - {'host', 'port'}:
            return Response({'code': 'invalid_endpoint'}, status=400)
        endpoint = HostEndpointSerializer(data=request.data)
        endpoint.is_valid(raise_exception=True)
        host = endpoint.validated_data['host']
        port = endpoint.validated_data['port']
        if not settings.LOCAL_MODE and port != 22:
            return Response({'code': 'manual_key'}, status=400)
        try:
            saved = trusted_keys(request.user, host, port)
            preferred = [parse_key(key).get_name() for key in saved]
            line, fingerprint = read_identity(host, port, preferred)
            # Conflicting pins for the negotiated algorithm require manual review.
            same_type = [value for value in saved if value.split()[0] == line.split()[0]]
            if saved and set(same_type) != {line}:
                return Response({'code': 'changed_identity'}, status=409)
        except RestrictedDestination:
            return Response({'code': 'restricted'}, status=400)
        except (OSError, EOFError, ValueError, paramiko.SSHException):
            return Response({'code': 'no_identity'}, status=422)
        # This is only a candidate. Never write known_hosts or pin a key on behalf of a user.
        return Response({'host_key': line, 'fingerprint': fingerprint})
