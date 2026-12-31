import re
from datetime import timedelta
from unittest.mock import patch
from urllib.parse import parse_qs

import pyotp
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from .models import EmailVerification

User = get_user_model()


@override_settings(
    LOCAL_MODE=False,
    CHECKOUT_ORIGIN='https://app.example.org',
    EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
    DEFAULT_FROM_EMAIL='CommandX <noreply@example.org>',
)
class EmailVerificationTests(APITestCase):
    login = {'username': 'reader', 'password': 'River!8049beta'}
    email = 'reader@example.org'

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)

    def post(self, path, **data):
        return self.client.post(f'/api/auth/{path}/', data, format='json', secure=True)

    def register(self):
        return self.post(
            'register',
            **self.login,
            email=self.email,
            password_confirm=self.login['password'],
            language='ru',
        )

    def read_challenge(self, response, language='ru'):
        self.assertIn(response.status_code, (200, 201))
        self.assertEqual(
            set(response.data), {'verification_required', 'challenge', 'email', 'retry_after'}
        )
        self.assertIs(response.data['verification_required'], True)
        self.assertEqual(response.data['email'], self.email)
        self.assertIn(response.data['retry_after'], (59, 60))
        challenge = response.data['challenge']
        self.assertIsInstance(challenge, str)
        message = mail.outbox[-1]
        self.assertEqual(message.to, [self.email])
        self.assertIn('почт' if language == 'ru' else 'email', message.subject.lower())
        codes = re.findall(r'^[ \t]*([0-9]{6})[ \t]*$', message.body, re.MULTILINE)
        self.assertEqual(len(codes), 1)
        links = re.findall(r'https://app\.example\.org/verify-email#(\S+)', message.body)
        self.assertEqual(len(links), 1)
        params = parse_qs(links[0])
        self.assertEqual(params['challenge'], [challenge])
        token = params['token'][0]
        self.assertTrue(token)
        return challenge, codes[0], token

    def test_registration_code_then_password_login(self):
        response = self.register()
        challenge, code, token = self.read_challenge(response)
        self.assertEqual(len(mail.outbox), 1)
        self.assertFalse(User.objects.filter(username=self.login['username']).exists())
        self.assertTrue(
            any(
                c['secure'] and c['httponly'] and c['samesite'].lower() == 'strict'
                for c in response.cookies.values()
            )
        )
        pending = EmailVerification.objects.get(challenge=challenge)
        self.assertTrue(pending.code_hash != code and pending.token_hash != token)
        self.assertTrue(pending.password_hash != self.login['password'])
        result = self.post('email/verify', challenge=challenge, code=code)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.data, {'verified': True})
        self.assertTrue(User.objects.get(email=self.email).profile.email_verified)
        self.assertEqual(self.post('email/verify', challenge=challenge, token=token).status_code, 400)
        login = self.post('token', **self.login)
        self.assertEqual(login.status_code, 200)
        self.assertEqual(set(login.data), {'access', 'refresh'})
        self.assertEqual(len(mail.outbox), 1)

    def test_other_browser_cannot_verify_or_resend(self):
        challenge, code, token = self.read_challenge(self.register())
        other = APIClient()
        for path, data in [('verify', {'code': code}), ('verify', {'token': token}), ('resend', {})]:
            response = other.post(
                f'/api/auth/email/{path}/', {'challenge': challenge, **data}, format='json', secure=True
            )
            self.assertEqual(response.status_code, 400)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(self.post('email/verify', challenge=challenge, token=token).status_code, 200)
        self.assertTrue(User.objects.get(email=self.email).profile.email_verified)

    def test_resend_rotates_challenge_and_enforces_cooldown(self):
        old, code, token = self.read_challenge(self.register())
        self.assertEqual(self.post('email/resend', challenge=old).status_code, 429)
        self.assertEqual(self.register().status_code, 429)
        self.assertEqual(len(mail.outbox), 1)
        with patch('django.utils.timezone.now', return_value=timezone.now() + timedelta(seconds=61)):
            response = self.post('email/resend', challenge=old, language='en')
            new, _, new_token = self.read_challenge(response, 'en')
            self.assertNotEqual(old, new)
            self.assertEqual(len(mail.outbox), 2)
            self.assertEqual(self.post('email/verify', challenge=old, code=code).status_code, 400)
            self.assertEqual(self.post('email/verify', challenge=new, token=token).status_code, 400)
            self.assertEqual(self.post('email/verify', challenge=new, token=new_token).status_code, 200)

    def test_hourly_send_limit_survives_challenge_rotation(self):
        challenge, _, _ = self.read_challenge(self.register())
        start = timezone.now()
        for attempt in range(1, 6):
            with patch(
                'django.utils.timezone.now', return_value=start + timedelta(seconds=61 * attempt)
            ):
                response = self.post('email/resend', challenge=challenge, language='ru')
                if attempt < 5:
                    challenge, _, _ = self.read_challenge(response)
                else:
                    self.assertEqual(response.status_code, 429)
        self.assertEqual(len(mail.outbox), 5)

    def test_expired_challenge_rejects_both_methods(self):
        challenge, code, token = self.read_challenge(self.register())
        pending = EmailVerification.objects.get(challenge=challenge)
        self.assertAlmostEqual((pending.expires_at - pending.sent_at).total_seconds(), 600, delta=1)
        with patch('django.utils.timezone.now', return_value=pending.expires_at + timedelta(seconds=1)):
            self.assertEqual(self.post('email/verify', challenge=challenge, code=code).status_code, 400)
            self.assertEqual(
                self.post('email/verify', challenge=challenge, token=token).status_code, 400
            )
        self.assertFalse(User.objects.filter(email=self.email).exists())

    def test_five_wrong_codes_lock_challenge(self):
        challenge, code, token = self.read_challenge(self.register())
        wrong = f'{(int(code) + 1) % 1000000:06d}'
        for expected in [400, 400, 400, 400, 429]:
            self.assertEqual(
                self.post('email/verify', challenge=challenge, code=wrong).status_code, expected
            )
        self.assertIn(
            self.post('email/verify', challenge=challenge, token=token).status_code, (400, 429)
        )
        self.assertFalse(User.objects.filter(email=self.email).exists())

    @patch('django.core.mail.message.EmailMessage.send', side_effect=OSError('delivery failed'))
    def test_mail_failure_does_not_create_account(self, send):
        response = self.register()
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('delivery failed', str(response.data))
        self.assertFalse(User.objects.filter(email=self.email).exists())

    @patch('api.security.otp_time', return_value=1800000001)
    def test_existing_user_must_pass_totp_before_email_and_again_at_login(self, clock):
        user = User.objects.create_user(**self.login, email=self.email)
        otp = pyotp.TOTP(pyotp.random_base32())
        user.profile.otp_secret = otp.secret
        user.profile.save(update_fields=['otp_secret'])
        refresh = str(RefreshToken.for_user(user))
        self.assertEqual(self.post('token/refresh', refresh=refresh).status_code, 401)
        self.assertEqual(self.post('token', **self.login).status_code, 401)
        self.assertEqual(len(mail.outbox), 0)
        first = otp.at(clock.return_value)
        response = self.post('token', **self.login, otp=first, language='en')
        challenge, _, token = self.read_challenge(response, 'en')
        verified = self.post('email/verify', challenge=challenge, token=token)
        self.assertEqual(verified.data, {'verified': True})
        self.assertEqual(self.post('token', **self.login, otp=first).status_code, 401)
        clock.return_value += 30
        result = self.post('token', **self.login, otp=otp.at(clock.return_value))
        self.assertEqual(set(result.data), {'access', 'refresh'})
        self.assertEqual(len(mail.outbox), 1)

    def test_hosted_profile_cannot_change_verified_email(self):
        user = User.objects.create_user(**self.login, email=self.email)
        user.profile.email_verified = True
        user.profile.save(update_fields=['email_verified'])
        self.client.force_authenticate(user=user)
        response = self.client.patch('/api/auth/profile/', {'email': 'new@example.org'}, format='json')
        self.assertEqual(response.status_code, 400)
        user.refresh_from_db()
        self.assertEqual(user.email, self.email)
        self.assertTrue(user.profile.email_verified)

    @override_settings(LOCAL_MODE=True)
    def test_local_registration_skips_email(self):
        self.assertEqual(self.register().status_code, 201)
        self.assertEqual(set(self.post('token', **self.login).data), {'access', 'refresh'})
        self.assertEqual(len(mail.outbox), 0)
