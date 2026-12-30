import tempfile
import threading
from pathlib import Path
from socket import socket
from unittest.mock import patch

import paramiko
from django.contrib.auth import get_user_model
from django.utils import timezone
from prepare_hosted import write_config
from rest_framework.test import APITestCase

from .host_trust import RestrictedDestination, public_socket
from .models import Server, ServerMetric
from .test_ssh import Fixture


class WorkspaceTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="owner")
        self.client.force_authenticate(self.user)
        self.data = dict(
            name='web',
            project='sites',
            favorite=True,
            host='127.0.0.1',
            port=22,
            username='tester',
            password='test-only',
            auth_type='password',
        )

    def test_api_pinned_login_without_known_hosts(self):
        key = paramiko.RSAKey.generate(2048)
        line = f'ssh-rsa {key.get_base64()}'
        with socket() as listener:
            listener.bind(('127.0.0.1', 0))
            listener.listen(1)
            listener.settimeout(8)
            host, port = listener.getsockname()
            self.data.update(port=port, host_key=f'[{host}]:{port} {line} host')
            result = self.client.post('/api/servers/', self.data, format='json')
            self.assertEqual(result.status_code, 201, result.data)
            url = f"/api/servers/{result.data['id']}/"
            self.assertEqual(result.data['host_key'], line)
            self.assertNotIn('password', result.data)
            self.assertTrue(result.data['favorite'])
            self.assertIsNone(result.data['checked_at'])

            def respond():
                conn, _ = listener.accept()
                with paramiko.Transport(conn) as tr:
                    tr.add_server_key(key)
                    tr.start_server(server=Fixture())
                    tr.accept(6)

            thread = threading.Thread(target=respond, daemon=True)
            thread.start()
            try:
                reply = self.client.post(url + 'test_connection/')
                self.assertEqual(reply.data['code'], 'ok', reply.data)
            finally:
                thread.join(8)
            self.assertEqual(self.client.get(url).data['check_code'], 'ok')
            self.assertEqual(self.client.patch(url, {'host_key': ''}, format='json').status_code, 400)
            self.assertEqual(
                self.client.patch(url, {'host': 'localhost'}, format='json').status_code, 400
            )
            self.assertEqual(
                self.client.patch(url, {'favorite': False}, format='json').data['check_code'], 'ok'
            )
            self.assertIsNone(
                self.client.patch(url, {'password': 'new'}, format='json').data['checked_at']
            )

    def test_host_formats_and_mismatch(self):
        key = paramiko.RSAKey.generate(2048)
        line = f'ssh-rsa {key.get_base64()}'
        for invalid in [
            key.fingerprint,
            'other ' + line,
            '-----BEGIN PRIVATE KEY-----',
            line + '\n' + line,
            'ssh-ed25519 ' + key.get_base64(),
        ]:
            response = self.client.post(
                '/api/servers/', dict(self.data, host_key=invalid), format='json'
            )
            self.assertEqual(response.status_code, 400)
            self.assertIn('host_key', response.data)
        created = self.client.post(
            '/api/servers/', dict(self.data, host_key=line + ' comment'), format='json'
        )
        self.assertEqual(created.data['host_key'], line)
        error = paramiko.BadHostKeyException('localhost', paramiko.RSAKey.generate(2048), key)
        with patch('paramiko.SSHClient.connect', side_effect=error):
            result = self.client.post(f"/api/servers/{created.data['id']}/test_connection/")
            self.assertEqual(result.data['code'], 'mismatch', result.data)

    def test_private_events_latest_sample_and_receipts(self):
        server = Server.objects.create(
            created_by=self.user, checked_at=timezone.now(), check_code='auth', **self.data
        )
        other = get_user_model().objects.create_user(username='other')
        foreign = Server.objects.create(
            created_by=other, checked_at=timezone.now(), check_code='auth', **self.data
        )
        ServerMetric.objects.create(server=foreign, cpu_percent=25)
        ServerMetric.objects.create(server=server, cpu_percent=10)
        ServerMetric.objects.create(server=server, cpu_percent=20)
        url = '/api/workspace/'
        snapshot = self.client.get(url).json()
        self.assertEqual(list(snapshot['samples']), [str(server.pk)])
        self.assertEqual(snapshot['samples'][str(server.pk)]['cpu_percent'], 20)
        (event,) = snapshot['events']
        self.assertFalse(event['seen'])
        self.client.post(url, {'ids': [event['id'], 'unknown']}, format='json')
        # force_authenticate reuses the same user and caches the reverse profile relation.
        self.user.refresh_from_db()
        self.assertTrue(self.client.get(url).json()['events'][0]['seen'])
        self.assertEqual(self.user.profile.seen_notices, [event['id']])
        self.assertEqual(
            self.client.post(f'/api/servers/{foreign.pk}/test_connection/').status_code, 404
        )

    def test_restricted_targets(self):
        for addr in ('127.0.0.1', '::1', '169.254.169.254', '::ffff:127.0.0.1'):
            with self.assertRaises(RestrictedDestination):
                public_socket(addr, 22, 1)

    def test_no_simulated_checkout(self):
        self.assertEqual(self.client.get('/api/demo/').status_code, 404)
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / 'env'
            with self.assertRaises(ValueError):
                write_config('https://invalid/', path)
            write_config('panel.example.org', path)
            self.assertIn('YOOKASSA_MODE=off', path.read_text())
            with self.assertRaises(FileExistsError):
                write_config('panel.example.org', path)
