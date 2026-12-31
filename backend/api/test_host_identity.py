from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import paramiko
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import Server
from .serializers import ServerSerializer
from .test_ssh import local_ed25519


@override_settings(LOCAL_MODE=True)
class HostIdentityTests(APITestCase):
    url = '/api/servers/identity/'
    host = '127.0.0.1'

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(override_settings(PROJECT_ROOT=self.root))
        self.user = get_user_model().objects.create_user(username='owner')
        self.client.force_authenticate(self.user)

    def post(self, **fields):
        return self.client.post(self.url, {'host': self.host, **fields}, format='json', secure=True)

    def test_reads_real_key_without_authenticating_or_pinning(self):
        with (
            patch('api.test_ssh.Fixture.check_auth_password') as auth,
            local_ed25519() as (public, port),
        ):
            response = self.post(port=port)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(
                response.json(),
                {
                    'host_key': f'ssh-ed25519 {public.get_base64()}',
                    'fingerprint': public.fingerprint,
                },
            )
            auth.assert_not_called()
        self.assertFalse(Server.objects.exists())
        self.assertFalse((self.root / 'known_hosts').exists())

    @patch('api.host_identity.read_identity')
    def test_unauthorized_and_invalid_inputs_do_not_connect(self, read):
        for fields in ({'password': 'test-only'}, {'host': 'https://example.org'}, {'port': 65536}):
            self.assertEqual(self.post(**fields).status_code, 400)
        self.client.force_authenticate(None)
        self.assertEqual(self.post().status_code, 401)
        read.assert_not_called()

    @patch('api.host_identity.read_identity', side_effect=TimeoutError)
    def test_bound_attempts(self, read):
        for _ in range(6):
            self.assertEqual(self.post().status_code, 422)
        self.assertEqual(self.post().status_code, 429)
        self.assertEqual(read.call_count, 6)

    @override_settings(LOCAL_MODE=False)
    def test_rejects_nonpublic_and_nonstandard_destinations(self):
        self.assertEqual(self.post().json(), {'code': 'restricted'})
        self.assertEqual(self.post(port=2222).json(), {'code': 'manual_key'})

    def test_rechecks_existing_key_on_multi_algorithm_host(self):
        rsa = paramiko.RSAKey.generate(2048)
        line = f'ssh-rsa {rsa.get_base64()}'
        with local_ed25519(extra_key=rsa) as (_, port):
            Server.objects.create(
                created_by=self.user,
                host=self.host,
                port=port,
                username='tester',
                name='saved',
                host_key=line,
                password='test-only',
            )
            response = self.post(port=port)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()['host_key'], line)

    def test_detects_mismatch_and_scopes_pins_to_owner(self):
        with local_ed25519() as (key, port):
            self.post(port=port)
            old = f'ssh-ed25519 {key.get_base64()}'
        server = Server.objects.create(
            created_by=self.user,
            host=self.host,
            port=22,
            name='node',
            username='tester',
            password='test-only',
            host_key=old,
        )
        with local_ed25519() as (new_key, port):
            candidate = self.post(port=port).json()
        with patch(
            'api.host_identity.read_identity', return_value=(candidate['host_key'], new_key.fingerprint)
        ):
            self.assertEqual(self.post().status_code, 409)
            server.refresh_from_db()
            self.assertEqual(server.host_key, old)
            self.client.force_authenticate(get_user_model().objects.create_user(username='other'))
            self.assertEqual(self.post().status_code, 200)
            known = self.root / 'known_hosts'
            known.write_text(f'{self.host} {old}\n')
            self.assertEqual(self.post().status_code, 409)
            self.assertEqual(known.read_text(), f'{self.host} {old}\n')

    @override_settings(LOCAL_MODE=False)
    def test_hosted_requires_key_for_new_or_changed_destination(self):
        data = dict(name='node', username='tester', host='example.org', password='test-only')
        serializer = ServerSerializer(data=data)
        self.assertFalse(serializer.is_valid())
        self.assertIn('host_key', serializer.errors)
        server = Server.objects.create(created_by=self.user, **data)
        self.assertTrue(ServerSerializer(server, data={'favorite': True}, partial=True).is_valid())
        for fields in ({'host': 'example.net'}, {'port': 2222}, {'host_key': ''}):
            serializer = ServerSerializer(server, data={**fields, 'password': 'new-test'}, partial=True)
            self.assertFalse(serializer.is_valid())
            self.assertIn('host_key', serializer.errors)
