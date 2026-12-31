"""Generate an isolated Compose env, never reusing local data or overwriting an installation."""

import argparse
import os
import re
import secrets
from pathlib import Path

from cryptography.fernet import Fernet


def write_config(domain, destination):
    if len(domain) > 253 or not re.fullmatch(
        r'(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}', domain
    ):
        raise ValueError('Enter the domain only, without scheme, path or port')
    values = {
        'COMMANDX_DOMAIN': domain,
        'SECRET_KEY': secrets.token_urlsafe(64),
        'SSH_ENCRYPTION_KEY': Fernet.generate_key().decode(),
        'POSTGRES_PASSWORD': secrets.token_hex(32),
        'EMAIL_HOST': '',
        'EMAIL_PORT': '587',
        'EMAIL_SECURITY': 'starttls',
        'EMAIL_HOST_USER': '',
        'EMAIL_HOST_PASSWORD': '',
        'DEFAULT_FROM_EMAIL': '',
        'YOOKASSA_MODE': 'off',
        'LIVE_CHECKOUT_CONFIRMED': 'false',
        'YOOKASSA_SHOP_ID': '',
        'YOOKASSA_SECRET': '',
        'TIMEWEB_TOKEN': '',
        'VPS_SALES': 'false',
        'VPS_CATALOG': "'[]'",
        'VPS_APPROVED_USERS': '',
    }
    with os.fdopen(
        os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w', encoding='utf-8'
    ) as output:
        for key, value in values.items():
            output.write(f'{key}={value}\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('domain')
    path = Path(__file__).resolve().parents[1] / '.env.hosted'
    try:
        write_config(parser.parse_args().domain.lower(), path)
    except FileExistsError:
        parser.error('Existing .env.hosted preserved')
    except ValueError as exc:
        parser.error(str(exc))
    print('Created .env.hosted. Set SMTP credentials and sender, then back up the file privately.')
