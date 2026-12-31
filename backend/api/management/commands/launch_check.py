"""Fail a misconfigured hosted deployment before accepting orders. Never call providers."""

import os

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.db import connection

from api import rentals, yookassa


def problems():
    errors = []
    if settings.LOCAL_MODE or settings.DEBUG:
        errors.append('Hosted mode must disable LOCAL_MODE and DEBUG.')
    if connection.vendor != 'postgresql':
        errors.append('Hosted orders require PostgreSQL for row locks.')
    if (
        len(settings.ALLOWED_HOSTS) != 1
        or settings.ALLOWED_HOSTS[0] in ('localhost', '127.0.0.1', '*')
        or settings.CHECKOUT_ORIGIN != 'https://' + settings.ALLOWED_HOSTS[0]
    ):
        errors.append('Use one explicit domain matching CHECKOUT_ORIGIN.')
    if not all((settings.EMAIL_HOST, settings.EMAIL_HOST_USER, settings.EMAIL_HOST_PASSWORD)):
        errors.append('Configure authenticated SMTP for verification emails.')
    if settings.EMAIL_SECURITY not in ('starttls', 'ssl') or not 1 <= settings.EMAIL_PORT <= 65535:
        errors.append('Check EMAIL_PORT and EMAIL_SECURITY (starttls or ssl).')
    try:
        validate_email(settings.DEFAULT_FROM_EMAIL)
    except ValidationError:
        errors.append('Set DEFAULT_FROM_EMAIL to a verified sender address.')
    if len(settings.SECRET_KEY) < 50 or settings.SECRET_KEY.startswith('django-insecure-'):
        errors.append('Use a unique strong secret.')
    if not (
        settings.SESSION_COOKIE_SECURE and settings.CSRF_COOKIE_SECURE and settings.SECURE_SSL_REDIRECT
    ):
        errors.append('HTTPS and secure cookies must be enabled.')
    if settings.YOOKASSA_MODE != 'off' and not yookassa.enabled():
        errors.append('Checkout mode, merchant, key and origin must match.')
    if settings.YOOKASSA_MODE == 'live' and os.getenv('LIVE_CHECKOUT_CONFIRMED') != 'true':
        errors.append('Confirm receipts, terms, support and provider acceptance before live checkout.')
    if settings.VPS_SALES:
        if not rentals.catalog() or settings.YOOKASSA_MODE == 'off':
            errors.append(
                'VPS_SALES needs checkout, a provider token, unique public IPv4 slots and a valid catalog.'
            )
        if not settings.VPS_APPROVED_USERS or not all(
            x.isdigit() and int(x) > 0 for x in settings.VPS_APPROVED_USERS
        ):
            errors.append('Set VPS_APPROVED_USERS to a comma-separated list of verified account IDs.')
    return errors


class Command(BaseCommand):
    help = 'Validate hosted configuration. Does not verify external services or print secrets.'

    def handle(self, *args, **kwargs):
        issues = problems()
        if issues:
            raise CommandError('\n'.join(issues))
        self.stdout.write('Hosted settings OK. Provider connections have not been tested.')
