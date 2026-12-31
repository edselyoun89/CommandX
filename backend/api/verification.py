"""Hosted email confirmation. Neither a link nor a code establishes a JWT session."""

import re
import secrets
from datetime import timedelta
from math import ceil
from uuid import UUID, uuid4

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import EmailVerification, UserProfile
from .parsers import ObjectParser

User = get_user_model()
COOKIE = '__Host-commandx-verification'
LIFETIME = timedelta(minutes=10)
COOLDOWN = timedelta(seconds=60)
WINDOW = timedelta(hours=1)
MAX_SENDS = 5
MAX_ATTEMPTS = 5


def digest(challenge, purpose, value):
    return salted_hmac(
        f'commandx.email.{purpose}', f'{challenge}:{value}', algorithm='sha256'
    ).hexdigest()


def invalid():
    return Response({'error': 'Подтверждение недействительно или истекло.'}, status=400)


def limited(delay):
    retry = max(1, ceil(delay.total_seconds()))
    return Response(
        {'error': 'Повторите попытку позже.', 'retry_after': retry},
        status=429,
        headers={'Retry-After': str(retry)},
    )


def unavailable():
    return Response({'error': 'Не удалось отправить письмо. Повторите позже.'}, status=503)


def deliver(email, challenge, code, token, language, destination):
    url = f'{settings.CHECKOUT_ORIGIN}/verify-email#challenge={challenge}&token={token}'
    # Only public route names belong in mail, never IDs or query parameters.
    if isinstance(destination, str) and destination in (
        '/billing',
        '/billing/vps',
        '/subscriptions',
        '/payments',
        '/deposit',
        '/cloud',
        '/profile',
        '/security',
        '/servers',
        '/spaces',
        '/monitoring',
        '/activity',
        '/transactions',
    ):
        url += f'&next={destination}'
    if language == 'en':
        subject = 'CommandX — Verify your email'
        text = (
            f'Enter this code in CommandX within 10 minutes:\n\n{code}\n\n'
            f'Or open this link in the same browser where you requested the code:\n{url}\n\n'
            'Do not share the code or link. If you did not request this, ignore this email.'
        )
    else:
        subject = 'CommandX — Подтвердите почту'
        text = (
            f'Введите этот код в CommandX в течение 10 минут:\n\n{code}\n\n'
            f'Или откройте ссылку в том же браузере, в котором запросили код:\n{url}\n\n'
            'Никому не сообщайте код и ссылку. Если вы не запрашивали письмо, проигнорируйте его.'
        )
    return send_mail(subject, text, settings.DEFAULT_FROM_EMAIL, [email])


def prune_expired(now):
    # Keep only the rate-limit record until its window ends. No background job
    # is required for expiry enforcement, which also happens in the write query.
    EmailVerification.objects.filter(sent_at__lte=now - WINDOW).delete()
    EmailVerification.objects.filter(expires_at__lte=now).exclude(browser_hash='').update(
        username='', password_hash='', code_hash='', token_hash='', browser_hash=''
    )


def next_send(row, now):
    when = row.sent_at + COOLDOWN
    if row.send_count >= MAX_SENDS:
        when = max(when, row.window_start + WINDOW)
    return when - now


def begin_verification(request, *, user=None, email='', username='', password='', resend=None):
    # A cross-site HTML form must not start a registration in another browser.
    if request.content_type.partition(';')[0].lower() != 'application/json':
        return Response({'error': 'Ожидается JSON.'}, status=415)
    if (
        not re.fullmatch(r'https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?', settings.CHECKOUT_ORIGIN)
        or not settings.DEFAULT_FROM_EMAIL
        or (
            settings.EMAIL_BACKEND == 'django.core.mail.backends.smtp.EmailBackend'
            and not settings.EMAIL_HOST
        )
    ):
        return unavailable()
    if user:
        email = user.email.strip().lower()
        username = user.username
        try:
            validate_email(email)
        except ValidationError:
            return Response({'error': 'Проверьте адрес почты у администратора.'}, status=400)
    now = timezone.now()
    prune_expired(now)
    if resend:
        email = resend.email
        if resend.expires_at <= now:
            return invalid()
        if (
            resend.user_id
            and not User.objects.filter(
                pk=resend.user_id, email__iexact=email, is_active=True, profile__email_verified=False
            ).exists()
        ):
            return invalid()

    previous = resend or EmailVerification.objects.filter(email=email).first()
    window_start, send_count = now, 0
    if previous:
        delay = next_send(previous, now)
        if delay > timedelta():
            return limited(delay)
        if previous.window_start + WINDOW > now:
            window_start, send_count = previous.window_start, previous.send_count

    challenge = uuid4()
    browser = secrets.token_urlsafe(32)
    code = f'{secrets.randbelow(1_000_000):06d}'
    token = secrets.token_urlsafe(32)
    fields = dict(
        challenge=challenge,
        code_hash=digest(challenge, 'code', code),
        token_hash=digest(challenge, 'token', token),
        browser_hash=digest(challenge, 'browser', browser),
        sent_at=now,
        expires_at=now + LIFETIME,
        attempts=0,
        window_start=window_start,
        send_count=send_count + 1,
    )
    if not resend:
        fields.update(
            user_id=user.pk if user else None,
            username=username,
            password_hash='' if user else make_password(password),
        )

    # Reserve the send before SMTP. Conditional replacement prevents two concurrent
    # requests from both sending mail or resurrecting a consumed challenge.
    if previous:
        reserved = EmailVerification.objects.filter(
            challenge=previous.challenge, attempts=previous.attempts, sent_at=previous.sent_at
        ).update(**fields)
        if not reserved:
            return limited(COOLDOWN)
    else:
        try:
            with transaction.atomic():
                EmailVerification.objects.create(email=email, **fields)
        except IntegrityError:
            return limited(COOLDOWN)

    try:
        delivered = deliver(
            email, challenge, code, token, request.data.get('language'), request.data.get('next')
        )
    except Exception:
        # SMTP errors can contain credentials, recipient addresses or message contents.
        delivered = False
    if not delivered:
        current = EmailVerification.objects.filter(challenge=challenge)
        if previous and previous.expires_at > timezone.now():
            # Keep the previous browser and link usable, without refunding the send.
            current.update(
                **{
                    k: getattr(previous, k)
                    for k in fields
                    if k not in ('sent_at', 'window_start', 'send_count')
                }
            )
        else:
            current.update(
                expires_at=now,
                username='',
                password_hash='',
                code_hash='',
                token_hash='',
                browser_hash='',
            )
        return unavailable()

    response = Response(
        {
            'verification_required': True,
            'challenge': str(challenge),
            'email': email,
            'retry_after': int(COOLDOWN.total_seconds()),
        },
        status=201 if password else 200,
    )
    response.set_cookie(
        COOKIE,
        browser,
        max_age=int(LIFETIME.total_seconds()),
        secure=True,
        httponly=True,
        samesite='Strict',
    )
    return response


class EmailView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    parser_classes = [ObjectParser]

    def post(self, request):
        if settings.LOCAL_MODE:
            raise NotFound()
        raw = request.data.get('challenge')
        if not isinstance(raw, str) or len(raw) != 36:
            return invalid()
        try:
            challenge = UUID(raw)
        except ValueError:
            return invalid()
        now = timezone.now()
        row = EmailVerification.objects.filter(challenge=challenge, expires_at__gt=now).first()
        if not row:
            prune_expired(now)
            return invalid()
        browser = request.COOKIES.get(COOKIE, '')
        if not constant_time_compare(row.browser_hash, digest(challenge, 'browser', browser)):
            return Response(
                {'error': 'Введите код в исходном браузере.', 'code': 'same_browser_required'},
                status=400,
            )
        return self.handle(request, row)


class ResendEmailView(EmailView):
    throttle_scope = 'email_resend'

    def handle(self, request, row):
        return begin_verification(request, resend=row)


class VerifyEmailView(EmailView):
    throttle_scope = 'email_verify'

    def handle(self, request, row):
        if ('code' in request.data) == ('token' in request.data):
            return invalid()
        kind = 'code' if 'code' in request.data else 'token'
        value = request.data[kind]
        if not isinstance(value, str) or not value.isascii() or not 1 <= len(value) <= 64:
            return invalid()
        try:
            with transaction.atomic():
                return self.consume(row, kind, value)
        except IntegrityError:
            return Response({'error': 'Имя уже занято.'}, status=409)

    def consume(self, row, kind, value):
        # Claim one attempt before comparing secrets. The write serializes concurrent
        # attempts even on databases without SELECT FOR UPDATE.
        active = EmailVerification.objects.filter(challenge=row.challenge, expires_at__gt=timezone.now())
        if not active.filter(attempts__lt=MAX_ATTEMPTS).update(attempts=F('attempts') + 1):
            return limited(next_send(row, timezone.now())) if active.exists() else invalid()
        expected = row.code_hash if kind == 'code' else row.token_hash
        if not constant_time_compare(expected, digest(row.challenge, kind, value)):
            if active.filter(attempts__gte=MAX_ATTEMPTS).exists():
                return limited(next_send(row, timezone.now()))
            return invalid()
        if row.user_id:
            user = (
                User.objects.select_for_update()
                .filter(pk=row.user_id, email__iexact=row.email, is_active=True)
                .first()
            )
            if not user:
                return invalid()
        else:
            if User.objects.filter(email__iexact=row.email).exists():
                return invalid()
            user = User.objects.create(
                username=row.username, email=row.email, password=row.password_hash
            )
        UserProfile.objects.filter(user=user).update(email_verified=True)
        row.delete()
        response = Response({'verified': True})
        response.delete_cookie(COOKIE, samesite='Strict')
        return response
