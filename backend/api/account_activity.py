"""Account recovery and history. Call mutations inside the account lock."""

import re
import secrets

from django.utils.crypto import salted_hmac

from .models import LoginEvent, RecoveryCode

HISTORY_LIMIT = 15
RECOVERY_COUNT = 10
BROWSERS = (
    ('edg/', 'Edge'),
    ('edga/', 'Edge'),
    ('edgios/', 'Edge'),
    ('opr/', 'Opera'),
    ('firefox/', 'Firefox'),
    ('fxios/', 'Firefox'),
    ('chrome/', 'Chrome'),
    ('crios/', 'Chrome'),
    ('safari/', 'Safari'),
)
SYSTEMS = (
    ('android', 'Android'),
    ('iphone', 'iOS'),
    ('ipad', 'iPadOS'),
    ('windows', 'Windows'),
    ('macintosh', 'macOS'),
    ('linux', 'Linux'),
)


def recovery_digest(user, code):
    return salted_hmac('commandx.recovery', f'{user.pk}:{code}', algorithm='sha256').hexdigest()


def issue_recovery_codes(user):
    codes = set()
    while len(codes) < RECOVERY_COUNT:
        codes.add(secrets.token_hex(8).upper())
    RecoveryCode.objects.filter(user=user).delete()
    RecoveryCode.objects.bulk_create(
        [RecoveryCode(user=user, digest=recovery_digest(user, code)) for code in codes]
    )
    return ['-'.join(code[i : i + 4] for i in range(0, 16, 4)) for code in codes]


def consume_recovery_code(user, code):
    if not isinstance(code, str) or not re.fullmatch(
        r'(?:[0-9a-fA-F]{16}|[0-9a-fA-F]{4}(?:-[0-9a-fA-F]{4}){3})', code
    ):
        return False
    digest = recovery_digest(user, code.replace('-', '').upper())
    # Only the request that deleted a matching row can use this code.
    deleted, _ = RecoveryCode.objects.filter(user=user, digest=digest).delete()
    return deleted == 1


def device_label(user_agent):
    # Keep only allowlisted labels. A client can supply arbitrary header text.
    agent = user_agent[:1024].lower()
    browser = next((name for marker, name in BROWSERS if marker in agent), '')
    system = next((name for marker, name in SYSTEMS if marker in agent), '')
    return ' · '.join(filter(None, (browser, system))) or 'Unknown'


def login_history(user):
    return LoginEvent.objects.filter(user=user).order_by('-created_at', '-pk')


def record_login(user, request, method):
    agent = request.headers.get('User-Agent', '') if request else ''
    LoginEvent.objects.create(user=user, device=device_label(agent), method=method)
    expired = list(login_history(user).values_list('pk', flat=True)[HISTORY_LIMIT:])
    if expired:
        LoginEvent.objects.filter(user=user, pk__in=expired).delete()
