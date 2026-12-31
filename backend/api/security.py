"""Password and optional TOTP authentication for the dashboard."""

import time
from datetime import timedelta

import pyotp
import segno
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.serializers import TokenObtainSerializer, TokenRefreshSerializer
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

from .models import UserProfile

User = get_user_model()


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

    def validate(self, attrs):
        super().validate(attrs)
        profile = self.user.profile
        if profile.otp_secret and not consume_code(profile, attrs.get('otp')):
            raise AuthenticationFailed(
                {'detail': 'Введите новый шестизначный код из приложения.', 'otp_required': 'yes'}
            )
        if not settings.LOCAL_MODE and not profile.email_verified:
            return {'verification_required': True}
        refresh = RefreshToken.for_user(self.user)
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
        return Response({'enabled': bool(request.user.profile.otp_secret)})

    @transaction.atomic
    def post(self, request):
        user = User.objects.select_for_update().get(pk=request.user.pk)
        profile = UserProfile.objects.select_for_update().get(user=user)
        password = request.data.get('password')
        action = request.data.get('action')
        code = request.data.get('otp')
        if not isinstance(password, str) or not user.check_password(password):
            return Response({'error': 'Проверьте текущий пароль'}, status=400)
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
        elif action in ('disable', 'password', 'revoke'):
            if profile.otp_secret and not consume_code(profile, code):
                return Response({'error': 'Нужен новый код из приложения'}, status=400)
            if action == 'disable':
                profile.otp_secret = ''
                profile.otp_last_step = -1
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
        return Response({'success': True})
