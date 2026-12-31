"""Password and optional second-factor authentication for the dashboard."""

import time
from datetime import timedelta

import pyotp
import segno
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import connection, transaction
from django.db.models import F
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.serializers import TokenObtainSerializer, TokenRefreshSerializer
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

from .account_activity import (
    HISTORY_LIMIT,
    consume_recovery_code,
    issue_recovery_codes,
    login_history,
    record_login,
)
from .models import RecoveryCode, UserProfile

User = get_user_model()


def locked_user(user_id):
    """Serialize login and security changes before reading the current factors."""
    users = User.objects.filter(pk=user_id, is_active=True)
    if connection.vendor == 'sqlite':
        # SQLite ignores FOR UPDATE. Acquire its writer lock before the first read.
        users.update(last_login=F('last_login'))
    user = users.select_for_update().first()
    if user is None:
        raise AuthenticationFailed('Войдите снова.')
    return user


def otp_time():
    return int(time.time())


def matching_step(secret, code):
    """Allow a three-second delivery delay, recording the step actually used."""
    if (
        not secret
        or not isinstance(code, str)
        or len(code) != 6
        or not code.isascii()
        or not code.isdigit()
    ):
        return None
    now = otp_time()
    token = pyotp.TOTP(secret)
    if token.verify(code, for_time=now):
        return now // 30
    if now % 30 < 3 and token.verify(code, for_time=now - 30):
        return now // 30 - 1
    return None


def consume_code(profile, code):
    step = matching_step(profile.otp_secret, code)
    if step is None:
        return False
    return bool(
        UserProfile.objects.filter(pk=profile.pk, otp_last_step__lt=step).update(otp_last_step=step)
    )


class LoginSerializer(TokenObtainSerializer):
    otp = serializers.CharField(required=False, allow_blank=True, max_length=6, write_only=True)
    recovery_code = serializers.CharField(required=False, allow_blank=True, write_only=True)

    def validate(self, attrs):
        super().validate(attrs)
        return self.issue_tokens(attrs)

    @transaction.atomic
    def issue_tokens(self, attrs):
        user = locked_user(self.user.pk)
        if user.password != self.user.password:
            raise AuthenticationFailed('Войдите снова.')
        profile = UserProfile.objects.select_for_update().get(user=user)
        otp = attrs.get('otp')
        recovery = attrs.get('recovery_code')
        method = 'password'
        if recovery and profile.otp_secret and not otp and consume_recovery_code(user, recovery):
            method = 'recovery'
        elif not recovery and profile.otp_secret and consume_code(profile, otp):
            method = 'totp'
        elif profile.otp_secret or recovery:
            raise AuthenticationFailed(
                {'detail': 'Введите новый код из приложения или резервный код.', 'otp_required': 'yes'}
            )
        if not settings.LOCAL_MODE and not profile.email_verified:
            return {'verification_required': True}
        refresh = RefreshToken.for_user(user)
        record_login(user, self.context.get('request'), method)
        return {'access': str(refresh.access_token), 'refresh': str(refresh)}


class RefreshSerializer(TokenRefreshSerializer):
    def validate(self, attrs):
        # Also apply the password revocation rule to long-lived credentials.
        user = JWTAuthentication().get_user(RefreshToken(attrs['refresh']))
        if not settings.LOCAL_MODE and not user.profile.email_verified:
            raise AuthenticationFailed('Подтвердите почту и войдите снова.')
        return super().validate(attrs)


class SecurityView(APIView):
    throttle_scope = 'login'

    def get(self, request):
        user = request.user
        recent = login_history(user)[:HISTORY_LIMIT]
        return Response(
            {
                'enabled': bool(UserProfile.objects.get(user=user).otp_secret),
                'recovery_remaining': RecoveryCode.objects.filter(user=user).count(),
                'recent_logins': [
                    {
                        'created_at': event.created_at.isoformat(),
                        'device': event.device,
                        'method': event.method,
                    }
                    for event in recent
                ],
            }
        )

    @transaction.atomic
    def post(self, request):
        password = request.data.get('password')
        action = request.data.get('action')
        code = request.data.get('otp')
        recovery = request.data.get('recovery_code')
        user = locked_user(request.user.pk)
        if request.auth and user.password != request.user.password:
            raise AuthenticationFailed('Войдите снова.')
        profile = UserProfile.objects.select_for_update().get(user=user)
        if not isinstance(password, str) or not user.check_password(password):
            return Response({'error': 'Проверьте текущий пароль'}, status=400)
        if recovery and (action != 'disable' or code):
            return Response({'error': 'Резервный код здесь недоступен'}, status=400)
        if action == 'begin' and not profile.otp_secret:
            secret = pyotp.random_base32()
            profile.otp_pending = secret
            profile.otp_expires_at = timezone.now() + timedelta(minutes=5)
            profile.save(update_fields=['otp_pending', 'otp_expires_at'])
            uri = pyotp.TOTP(secret).provisioning_uri(name=user.username, issuer_name='CommandX')
            return Response({'secret': secret, 'qr': segno.make_qr(uri).png_data_uri(scale=5)})
        if action == 'enable' and not profile.otp_secret:
            if (
                not profile.otp_pending
                or not profile.otp_expires_at
                or profile.otp_expires_at <= timezone.now()
            ):
                return Response({'error': 'Срок настройки истёк. Запросите новый QR-код.'}, status=400)
            step = matching_step(profile.otp_pending, code)
            if step is None:
                return Response({'error': 'Проверьте код и время устройства'}, status=400)
            profile.otp_secret = profile.otp_pending
            profile.otp_last_step = step
        elif action in ('disable', 'regenerate', 'password', 'revoke'):
            if action in ('disable', 'regenerate') and not profile.otp_secret:
                return Response({'error': 'Действие недоступно'}, status=400)
            if profile.otp_secret:
                if recovery:
                    if not consume_recovery_code(user, recovery):
                        return Response({'error': 'Проверьте резервный код'}, status=400)
                elif not consume_code(profile, code):
                    return Response({'error': 'Нужен новый код из приложения'}, status=400)
            if action == 'disable':
                profile.otp_secret = ''
                profile.otp_last_step = -1
                RecoveryCode.objects.filter(user=user).delete()
            if action == 'password':
                new = request.data.get('new_password')
                if not isinstance(new, str) or new == password or len(new) > 256:
                    return Response(
                        {'error': 'Введите другой пароль длиной до 256 символов'}, status=400
                    )
                try:
                    validate_password(new, user)
                except ValidationError as error:
                    return Response({'error': ' '.join(error.messages)}, status=400)
                password = new
        else:
            return Response({'error': 'Действие недоступно'}, status=400)
        profile.otp_pending = ''
        profile.otp_expires_at = None
        fields = ['otp_secret', 'otp_pending', 'otp_expires_at']
        if action in ('disable', 'enable'):
            fields.append('otp_last_step')
        profile.save(update_fields=fields)
        # Rehashing the verified password invalidates the password claim on existing access tokens.
        user.set_password(password)
        user.save(update_fields=['password'])
        for token in OutstandingToken.objects.filter(
            user=user, expires_at__gt=timezone.now(), blacklistedtoken__isnull=True
        ):
            BlacklistedToken.objects.get_or_create(token=token)
        result = {'success': True}
        if action in ('enable', 'regenerate'):
            result['recovery_codes'] = issue_recovery_codes(user)
        return Response(result)
