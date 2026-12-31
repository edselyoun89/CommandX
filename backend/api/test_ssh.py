"""Loopback interoperability test. The peer only replies with fixed bytes."""

import tempfile
import threading
from contextlib import contextmanager
from io import StringIO
from pathlib import Path
from socket import socket

import paramiko
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from django.contrib.auth import get_user_model
from django.test import TestCase

from .models import Server
from .ssh_utils import _connection_pool, exec_command


class Fixture(paramiko.ServerInterface):
    def __init__(self):
        self.ready = threading.Event()

    def check_auth_password(self, username, password):
        if (username, password) == ('tester', 'test-only'):
            return paramiko.AUTH_SUCCESSFUL
        return paramiko.AUTH_FAILED

    def check_channel_request(self, kind, chanid):
        return (
            paramiko.OPEN_SUCCEEDED
            if kind == 'session'
            else paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED
        )

    def check_channel_exec_request(self, channel, command):
        if command == b'fixture':
            self.ready.set()
            return True
        return False


class Interoperability(TestCase):
    def test_pinned_host_and_streams(self):
        with (
            socket() as listener,
            tempfile.TemporaryDirectory() as root,
            self.settings(PROJECT_ROOT=Path(root)),
        ):
            listener.bind(('127.0.0.1', 0))
            listener.listen(1)
            listener.settimeout(8)
            host, port = listener.getsockname()
            key = paramiko.RSAKey.generate(2048)
            hosts = paramiko.HostKeys()
            hosts.add(f'[{host}]:{port}', key.get_name(), key)
            hosts.save(str(Path(root) / 'known_hosts'))
            user = get_user_model().objects.create_user(username='operator')
            server = Server.objects.create(
                name='loopback',
                host=host,
                port=port,
                created_by=user,
                password='test-only',
                username='tester',
            )
            done = threading.Event()

            def respond():
                peer = Fixture()
                conn, _ = listener.accept()
                with paramiko.Transport(conn) as transport:
                    transport.add_server_key(key)
                    transport.start_server(server=peer)
                    channel = transport.accept(5)
                    if channel and peer.ready.wait(5):
                        channel.sendall(b'x' * 100000)
                        channel.sendall_stderr(b'log')
                        channel.send_exit_status(0)
                        channel.shutdown_write()
                        done.wait(8)

            thread = threading.Thread(target=respond, daemon=True)
            thread.start()
            try:
                status, out, err = exec_command(server, 'fixture', timeout=6)
                self.assertEqual((status, len(out), err), (0, 100000, 'log'))
            finally:
                done.set()
                _connection_pool.close_connection(server)
                thread.join(10)


@contextmanager
def local_ed25519(connections=1, extra_key=None):
    private = Ed25519PrivateKey.generate().private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.OpenSSH, serialization.NoEncryption()
    )
    key = paramiko.Ed25519Key.from_private_key(StringIO(private.decode()))
    with socket() as listener:
        listener.bind(('127.0.0.1', 0))
        listener.listen(1)
        listener.settimeout(12)

        def respond():
            for _ in range(connections):
                try:
                    conn, _ = listener.accept()
                except TimeoutError:
                    return
                with paramiko.Transport(conn) as tr:
                    tr.add_server_key(key)
                    if extra_key:
                        tr.add_server_key(extra_key)
                    try:
                        tr.start_server(server=Fixture())
                        tr.accept(6)
                    except (EOFError, ConnectionResetError):
                        # A key-only client closes as soon as it has the public key.
                        continue

        thread = threading.Thread(target=respond, daemon=True)
        thread.start()
        try:
            yield key, listener.getsockname()[1]
        finally:
            thread.join(12)
