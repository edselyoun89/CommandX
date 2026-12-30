"""Use a separately verified host public key. Never trust a key learned on first contact."""

import base64
import ipaddress
import socket

import paramiko


def parse_key(value, host=None, port=22):
    try:
        if len(value.strip().splitlines()) != 1:
            raise ValueError()
        parts = value.strip().split()
        if host and parts[0].lower() == (host if port == 22 else f'[{host}]:{port}').lower():
            parts.pop(0)
        algorithm, data, *_ = parts
        if algorithm not in (
            'ssh-ed25519',
            'ssh-rsa',
            'ecdsa-sha2-nistp256',
            'ecdsa-sha2-nistp384',
            'ecdsa-sha2-nistp521',
        ):
            raise ValueError()
        raw = base64.b64decode(data, validate=True)
        key = paramiko.PKey.from_type_string(algorithm, raw)
        if key.asbytes() != raw or key.get_name() != algorithm:
            raise ValueError()
        return key
    except Exception as exc:
        raise ValueError('Invalid host public key') from exc


class RestrictedDestination(Exception):
    pass


def public_socket(host, port, timeout):
    """Resolve once and connect to the vetted address. The original host name is still used for SSH."""
    targets = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    for _, _, _, _, address in targets:
        addr = ipaddress.ip_address(address[0])
        if isinstance(addr, ipaddress.IPv6Address) and (
            addr.ipv4_mapped
            or addr.sixtofour
            or addr.teredo
            or addr in ipaddress.ip_network('64:ff9b::/96')
        ):
            raise RestrictedDestination()
        if not addr.is_global or addr.is_multicast or addr.is_reserved or str(addr) == '168.63.129.16':
            raise RestrictedDestination()
    if not targets:
        raise socket.gaierror()
    # Do not let a downstream library perform a second DNS lookup.
    family, kind, proto, _, endpoint = next((x for x in targets if x[0] == socket.AF_INET), targets[0])
    conn = socket.socket(family, kind, proto)
    try:
        conn.settimeout(timeout)
        conn.connect(endpoint)
        return conn
    except BaseException:
        conn.close()
        raise
