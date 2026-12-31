import os
import struct
import zlib
from datetime import timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from .avatars import chunk
from .models import Server, ServerMetric, Transaction
from .ssh_utils import SSHClientFactory, SSHConnectionError

User = get_user_model()


@override_settings(LOCAL_MODE=True)
class ProductTests(APITestCase):
    def setUp(self):
        cache.clear()
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        options = override_settings(
            MEDIA_ROOT=Path(tmp.name), ALLOCATED_SERVERS_ROOT=Path(tmp.name), PROJECT_ROOT=Path(tmp.name)
        )
        options.enable()
        self.addCleanup(options.disable)
        self.user = User.objects.create_user(username="tester")
        self.client.force_authenticate(user=self.user)

    def post(self, url, data=None):
        return self.client.post('/api/' + url, data or {}, format='json')

    def server(self):
        result = self.post(
            "servers/",
            dict(
                host="node.example.org",
                name="Node",
                username="test",
                password="Example secret",
                auth_type="password",
            ),
        )
        self.assertEqual(result.status_code, 201, result.data)
        self.assertNotIn("password", result.data)
        self.assertTrue(result.data["is_active"])
        return Server.objects.get(pk=result.data["id"])

    def space(self):
        result = self.post('servers/create-allocated/', {'name': 'Личные файлы'})
        self.assertEqual(result.status_code, 201, result.data)
        return f"servers/allocated/{result.data['server']['id']}/"

    def test_registration_login_rotation_logout(self):
        self.client.force_authenticate(user=None)
        password = "River!8049beta"
        response = self.post(
            'auth/register/',
            dict(
                username="reader",
                email="reader@example.com",
                password=password,
                password_confirm=password,
            ),
        )
        self.assertEqual(response.status_code, 201, response.data)
        pair = self.post('auth/token/', dict(username="reader", password=password)).data
        old = {'refresh': pair['refresh']}
        refreshed = self.post('auth/token/refresh/', old)
        self.assertEqual(refreshed.status_code, 200)
        self.assertEqual(self.post('auth/token/refresh/', old).status_code, 401)
        current = {'refresh': refreshed.data['refresh']}
        self.assertEqual(self.post('auth/logout/', current).status_code, 200)
        self.assertEqual(self.post('auth/token/refresh/', current).status_code, 401)

    def test_unauthenticated(self):
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get('/api/servers/').status_code, 401)
        self.assertEqual(self.post('auth/register/', {'username': []}).status_code, 400)

    def test_storage_and_update(self):
        server = self.server()
        self.assertEqual(server.password, "Example secret")
        with connection.cursor() as cursor:
            cursor.execute("SELECT password FROM api_server")
            self.assertNotIn("Example secret", cursor.fetchone()[0])
        url = f'/api/servers/{server.pk}/'
        self.assertEqual(self.client.patch(url, {'name': 'Office'}).status_code, 200)
        self.assertEqual(self.client.patch(url, {'port': 70000}).status_code, 400)
        self.assertEqual(self.client.patch(url, {'host': 'other.example.org'}).status_code, 400)

    def test_owner(self):
        server = self.server()
        path = self.space()
        self.client.force_authenticate(user=User.objects.create_user(username='other'))
        self.assertEqual(self.client.get(f'/api/servers/{server.pk}/').status_code, 404)
        self.assertEqual(self.client.get('/api/' + path + 'ls/').status_code, 404)
        self.assertEqual(self.client.get('/api/admin/users/').status_code, 403)

    def test_disabled_server(self):
        server = self.server()
        path = f'servers/{server.pk}/'
        self.assertEqual(self.post(path + 'toggle_status/').status_code, 200)
        self.assertEqual(self.post(path + 'test_connection/').status_code, 403)

    def test_untrusted_host_offline(self):
        with patch("paramiko.SSHClient.connect") as connect:
            with self.assertRaises(SSHConnectionError):
                SSHClientFactory.connect(self.server())
            connect.assert_not_called()

    def test_file_roundtrip(self):
        path = self.space()
        payload = {'file_path': '~/проект.txt', 'content': 'Привет'}
        self.assertTrue(self.post(path + 'write_file/', payload).data['success'])
        result = self.client.get('/api/' + path + 'read_file/', payload)
        self.assertEqual(result.data['content'], 'Привет')
        self.assertIn('проект.txt', self.client.get('/api/' + path + 'ls/').data['stdout'])
        self.assertFalse(self.post(path + 'delete_file/', {'file_path': '~'}).data['success'])
        self.assertTrue(self.post(path + 'delete_file/', payload).data['success'])

    def test_space_console(self):
        path = self.space()
        self.assertTrue(self.post(path + 'exec/', {'command': 'pwd'}).data['success'])
        self.assertFalse(self.post(path + 'exec/', {'command': 'unknown'}).data['success'])

    def test_no_payment_without_provider(self):
        self.assertEqual(self.post('payment/deposit/', {'amount': 5}).status_code, 503)
        self.assertEqual(Transaction.objects.count(), 0)

    def test_balance(self):
        self.user.is_staff = True
        self.user.save()
        self.assertEqual(
            self.post('admin/add-balance/', {'amount': 'NaN', 'user_id': self.user.pk}).status_code, 400
        )
        self.assertEqual(
            self.post('admin/add-balance/', {'amount': 400, 'user_id': self.user.pk}).status_code, 200
        )
        for _ in range(2):
            self.assertEqual(
                self.post('payment/buy-subscription/', {'subscription_type': 'pro'}).status_code, 200
            )
        self.user.profile.refresh_from_db()
        self.assertEqual(self.user.profile.balance, 0)
        self.assertGreater(
            self.user.profile.subscription_expires_at, timezone.now() + timedelta(days=59)
        )
        self.assertEqual(Transaction.objects.count(), 3)
        self.assertEqual(self.post('admin/delete-user/', {'user_id': self.user.pk}).status_code, 403)

    @override_settings(LOCAL_MODE=False)
    def test_hosted_entitlements(self):
        host_key = (
            Ed25519PrivateKey.generate()
            .public_key()
            .public_bytes(serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH)
            .decode()
        )
        for i in range(3):
            response = self.post(
                'servers/',
                dict(
                    name=f'Node {i}',
                    host='node.example.org',
                    username='reader',
                    password='Test',
                    host_key=host_key,
                ),
            )
            self.assertEqual(response.status_code, 201 if i < 2 else 403)
        self.assertEqual(Server.objects.filter(created_by=self.user).count(), 2)

    @patch.dict(os.environ, {'OPENAI_API_KEY': ''})
    def test_assistant_offline(self):
        self.assertEqual(self.post('ai/chat/').status_code, 400)
        self.assertEqual(
            self.post('ai/chat/', {'messages': [{'role': 'user', 'content': 'Hello'}]}).status_code, 503
        )

    def test_avatar(self):
        url = '/api/auth/profile/'
        self.assertEqual(
            self.client.patch(url, {'avatar': SimpleUploadedFile('x.png', b'invalid')}).status_code, 400
        )
        header = struct.pack('>IIBBBBB', 1, 1, 8, 6, 0, 0, 0)
        png = (
            bytes.fromhex('89504e470d0a1a0a')
            + chunk(b'IHDR', header)
            + chunk(b'IDAT', zlib.compress(bytes(5)))
            + chunk(b'IEND', b'')
        )
        self.assertEqual(
            self.client.patch(url, {'avatar': SimpleUploadedFile('x.png', png)}).status_code, 200
        )

    @patch('api.views.get_detailed_stats', return_value={'cpu_percent': 12})
    def test_monitoring(self, stats):
        path = f'/api/servers/{self.server().pk}/'
        for _ in range(2):
            self.assertEqual(self.client.get(path + 'detailed_stats/').status_code, 200)
        self.assertEqual(ServerMetric.objects.count(), 1)
        self.assertEqual(len(self.client.get(path + 'metrics_history/?hours=0.5').data), 1)
        self.assertEqual(self.client.get(path + 'metrics_history/?hours=bad').status_code, 400)

    @patch('api.security.otp_time', return_value=1800000001)
    def test_second_factor_and_session_revocation(self, clock):
        import pyotp

        password = 'Sequence848!April'
        self.user.set_password(password)
        self.user.save()
        login = {'username': self.user.username, 'password': password}
        old = self.post('auth/token/', login).data
        start = self.post('auth/security/', {'action': 'begin', 'password': password})
        self.assertTrue(start.data['qr'].startswith('data:image/png;base64,'))
        otp = pyotp.TOTP(start.data['secret'])
        result = self.post(
            'auth/security/',
            {'action': 'enable', 'password': password, 'otp': otp.at(clock.return_value - 2)},
        )
        self.assertEqual(result.status_code, 200)
        self.client.force_authenticate(user=None)
        self.assertEqual(self.post('auth/token/', login).status_code, 401)
        self.assertEqual(self.post('auth/token/refresh/', {'refresh': old['refresh']}).status_code, 401)
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + old['access'])
        self.assertEqual(self.client.get('/api/auth/profile/').status_code, 401)
        self.client.credentials()
        login['otp'] = otp.at(clock.return_value - 2)
        self.assertEqual(self.post('auth/token/', login).status_code, 401)
        login['otp'] = otp.at(clock.return_value)
        result = self.post('auth/token/', login)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(self.post('auth/token/', login).status_code, 401)

    def test_password_change(self):
        old = 'Secure_4893!x'
        self.user.set_password(old)
        self.user.save()
        self.assertEqual(
            self.post(
                'auth/security/',
                {'action': 'password', 'password': old, 'new_password': 'May_9273_blue!'},
            ).status_code,
            200,
        )
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password('May_9273_blue!'))

    def test_request_validation_and_headers(self):
        response = self.client.post('/api/auth/register/', ['bad'], format='json')
        self.assertEqual(response.status_code, 400)
        profile = self.client.get('/api/auth/profile/')
        self.assertEqual(profile.headers['Cache-Control'], 'no-store')
        self.assertIn("frame-ancestors 'none'", profile.headers['Content-Security-Policy'])
        self.assertEqual(self.client.patch('/api/auth/profile/', {'email': 'bad'}).status_code, 400)

    def test_registration_rate_limit(self):
        self.client.force_authenticate(user=None)
        for _ in range(10):
            self.assertEqual(self.post('auth/register/').status_code, 400)
        self.assertEqual(self.post('auth/register/').status_code, 429)
        cache.clear()

    def test_public_key_credentials(self):
        result = self.post(
            'servers/',
            {
                'name': 'Key',
                'auth_type': 'private_key',
                'username': 'operator',
                'host': 'example.org',
                'private_key': 'placeholder',
                'passphrase': 'example',
            },
        )
        self.assertEqual(result.status_code, 201, result.data)
        self.assertNotIn('private_key', result.data)
        self.assertNotIn('passphrase', result.data)
        url = "/api/servers/" + str(result.data['id']) + "/"
        response = self.client.patch(
            url, {'private_key': '', 'passphrase': '', 'name': 'new'}, format='json'
        )
        self.assertEqual(response.status_code, 200)
        server = Server.objects.get(pk=result.data['id'])
        self.assertEqual(server.passphrase, 'example')

    def test_file_names_and_upload(self):
        base = '/api/' + self.space()
        upload = SimpleUploadedFile('заметки', b'content')
        response = self.client.post(
            base + 'upload_file/', {'file': upload, 'remote_path': '~/заметки'}, format='multipart'
        )
        self.assertTrue(response.data['success'])
        result = self.client.get(base + 'read_file/', {'file_path': '~/заметки'})
        self.assertEqual(result.data['content'], 'content')

    def test_ai_text_only(self):
        from types import SimpleNamespace

        with (
            patch.dict(os.environ, {'OPENAI_API_KEY': 'unit-test', 'OPENAI_MODEL': 'fixture'}),
            patch('openai.OpenAI') as client,
        ):
            create = client.return_value.__enter__.return_value.chat.completions.create
            create.return_value = SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content='OK'))]
            )
            response = self.post(
                'ai/chat/',
                {
                    'messages': [
                        {'role': 'system', 'content': 'not used'},
                        {'role': 'user', 'content': 'question'},
                    ]
                },
            )
            self.assertEqual(response.data['response'], 'OK')
            self.assertNotIn('not used', str(create.call_args))
