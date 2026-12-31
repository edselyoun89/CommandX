from unittest.mock import patch

import pyotp
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.utils.dateparse import parse_datetime
from rest_framework.test import APITestCase

from .models import LoginEvent, RecoveryCode

User = get_user_model()


@override_settings(LOCAL_MODE=True)
class AccountSecurityTests(APITestCase):
    password = 'Sequence848!April'
    security = '/api/auth/security/'

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.user = User.objects.create_user(
            username='reader', email='reader@example.org', password=self.password
        )
        self.clock = self.enterContext(patch('api.security.otp_time', return_value=1800000010))

    def login(self, **fields):
        data = {'username': self.user.username, 'password': self.password, **fields}
        return self.client.post('/api/auth/token/', data, format='json', secure=True)

    def sign_in(self, **fields):
        response = self.login(**fields)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.data), {'access', 'refresh'})
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + response.data['access'])
        return response.data['refresh']

    def action(self, action, **fields):
        data = {'action': action, 'password': self.password, **fields}
        return self.client.post(self.security, data, format='json')

    def status(self):
        response = self.client.get(self.security)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.data), {'enabled', 'recovery_remaining', 'recent_logins'})
        return response.json()

    def assert_revoked(self, refresh):
        self.assertEqual(self.client.get(self.security).status_code, 401)
        self.client.credentials()
        response = self.client.post('/api/auth/token/refresh/', {'refresh': refresh}, format='json')
        self.assertEqual(response.status_code, 401)

    def assert_codes(self, response):
        self.assertEqual(response.status_code, 200)
        codes = response.data['recovery_codes']
        self.assertEqual(len(codes), 10)
        self.assertEqual(len(set(codes)), 10)
        for code in codes:
            self.assertRegex(code, r'^(?:[A-F0-9]{4}-){3}[A-F0-9]{4}$')
        stored = list(RecoveryCode.objects.filter(user=self.user).values_list('digest', flat=True))
        self.assertEqual(len(stored), 10)
        raw_codes = {code.replace('-', '') for code in codes}
        for digest in stored:
            self.assertNotIn(digest.upper().replace('-', ''), raw_codes)
        return codes

    def enable(self):
        refresh = self.sign_in()
        begin = self.action('begin')
        self.assertEqual(begin.status_code, 200)
        self.otp = pyotp.TOTP(begin.data['secret'])
        codes = self.assert_codes(self.action('enable', otp=self.otp.at(self.clock.return_value)))
        self.assert_revoked(refresh)
        return codes

    def assert_factor_required(self, **fields):
        response = self.login(**fields)
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.data['otp_required'], 'yes')

    def test_recovery_login_and_disable_require_distinct_codes(self):
        codes = self.enable()
        self.assert_factor_required()
        self.assertEqual(self.login(password='wrong', recovery_code=codes[0]).status_code, 401)
        self.clock.return_value += 30
        self.assert_factor_required(otp=self.otp.at(self.clock.return_value), recovery_code=codes[0])
        refresh = self.sign_in(recovery_code=codes[0].lower().replace('-', ''))
        self.assert_factor_required(recovery_code=codes[0])
        self.assertEqual(self.action('disable', recovery_code=codes[0]).status_code, 400)
        refused = self.action('disable', password='wrong', recovery_code=codes[1])
        self.assertEqual(refused.status_code, 400)
        state = self.status()
        self.assertTrue(state['enabled'])
        self.assertEqual(state['recovery_remaining'], 9)
        self.assertEqual([e['method'] for e in state['recent_logins']], ['recovery', 'password'])
        self.assertEqual(self.action('disable', recovery_code=codes[1]).status_code, 200)
        self.assert_revoked(refresh)
        self.assertFalse(RecoveryCode.objects.filter(user=self.user).exists())
        self.sign_in()
        state = self.status()
        self.assertFalse(state['enabled'])
        self.assertEqual(state['recovery_remaining'], 0)

    def test_regeneration_requires_fresh_totp_and_invalidates_old_codes(self):
        old = self.enable()
        self.clock.return_value += 30
        used = self.otp.at(self.clock.return_value)
        refresh = self.sign_in(otp=used)
        self.assertEqual(self.action('regenerate', otp=used).status_code, 400)
        self.assertEqual(self.action('regenerate', recovery_code=old[0]).status_code, 400)
        self.clock.return_value += 30
        fresh = self.otp.at(self.clock.return_value)
        self.assertEqual(self.action('regenerate', password='wrong', otp=fresh).status_code, 400)
        self.assertEqual(self.status()['recovery_remaining'], 10)
        new = self.assert_codes(self.action('regenerate', otp=fresh))
        self.assertTrue(set(old).isdisjoint(new))
        self.assert_revoked(refresh)
        self.assert_factor_required(otp=fresh)
        self.assert_factor_required(recovery_code=old[0])
        self.sign_in(recovery_code=new[0])
        state = self.status()
        self.assertEqual(state['recovery_remaining'], 9)
        self.assertEqual([e['method'] for e in state['recent_logins']], ['recovery', 'totp', 'password'])

    def test_recent_logins_are_private_bounded_and_sanitized(self):
        self.assertEqual(self.client.get(self.security).status_code, 401)
        self.client.force_authenticate(user=self.user)
        self.assertEqual(self.status()['recent_logins'], [])
        self.client.force_authenticate(user=None)
        for i in range(15):
            LoginEvent.objects.create(user=self.user, device=f'device-{i}', method='password')
        User.objects.create_user(username='other', password=self.password)
        self.assertEqual(self.login(username='other').status_code, 200)
        self.client.credentials(
            HTTP_USER_AGENT='Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 PRIVATE-MARKER',
            REMOTE_ADDR='192.0.2.42',
        )
        self.sign_in()
        history = self.status()['recent_logins']
        self.assertEqual(len(history), 15)
        self.assertEqual([e['device'] for e in history[1:]], [f'device-{i}' for i in range(14, 0, -1)])
        latest = history[0]
        self.assertEqual(set(latest), {'created_at', 'device', 'method'})
        self.assertEqual(latest['method'], 'password')
        self.assertEqual(latest['device'], 'Chrome · Windows')
        self.assertIsNotNone(parse_datetime(latest['created_at']))

    def test_hosted_email_challenge_consumes_code_without_recording_login(self):
        codes = self.enable()
        with override_settings(
            LOCAL_MODE=False,
            CHECKOUT_ORIGIN='https://app.example.org',
            EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
            DEFAULT_FROM_EMAIL='CommandX <noreply@example.org>',
        ):
            challenge = self.login(recovery_code=codes[0])
            self.assertEqual(challenge.status_code, 200)
            self.assertTrue(challenge.data['verification_required'])
            self.assertNotIn('access', challenge.data)
            self.assertNotIn('refresh', challenge.data)
            self.assert_factor_required(recovery_code=codes[0])
            limited = self.login(recovery_code=codes[1])
            self.assertEqual(limited.status_code, 429)
            self.assertTrue(limited.data['recovery_consumed'])
            self.assert_factor_required(recovery_code=codes[1])
            self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(LoginEvent.objects.filter(user=self.user).count(), 1)
