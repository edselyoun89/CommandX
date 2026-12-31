"""One-off payments. Only the server talks to the merchant API."""

import base64
import json
import os
import re
from http.client import HTTPException, HTTPSConnection
from urllib.parse import urlsplit

from django.conf import settings
from rest_framework.exceptions import APIException

from .plans import PLAN_DAYS


class Unavailable(APIException):
    status_code = 503
    default_detail = 'Платёж временно недоступен. Проверьте статус заказа позже.'


def enabled():
    mode = settings.YOOKASSA_MODE
    return bool(
        not settings.LOCAL_MODE
        and mode in ('test', 'live')
        and (mode == 'test' or os.getenv('LIVE_CHECKOUT_CONFIRMED') == 'true')
        and settings.YOOKASSA_SHOP_ID.isdigit()
        and settings.YOOKASSA_SECRET.startswith(mode + '_')
        and re.fullmatch(r'https://[a-zA-Z0-9.-]+', settings.CHECKOUT_ORIGIN)
    )


def request(order):
    if (
        order.source != 'gateway'
        or not enabled()
        or order.merchant != settings.YOOKASSA_SHOP_ID
        or order.sandbox != (settings.YOOKASSA_MODE == 'test')
    ):
        raise Unavailable()
    auth = f'{order.merchant}:{settings.YOOKASSA_SECRET}'.encode()
    headers = {'Authorization': 'Basic ' + base64.b64encode(auth).decode()}
    path = '/v3/payments'
    body = None
    if order.payment_id:
        path += '/' + order.payment_id
    else:
        headers.update({'Content-Type': 'application/json', 'Idempotence-Key': str(order.id)})
        page = 'payments'
        body = json.dumps(
            {
                'amount': {'value': str(order.amount), 'currency': order.currency},
                'capture': True,
                'confirmation': {
                    'type': 'redirect',
                    'return_url': f'{settings.CHECKOUT_ORIGIN}/{page}?order={order.id}',
                },
                'description': 'CommandX / Пополнение баланса'
                if order.plan == 'deposit'
                else f'CommandX {order.spec.get("name", order.plan.upper())} / {PLAN_DAYS} дней',
                'metadata': {'order_id': str(order.id)},
            }
        ).encode()
    conn = HTTPSConnection('api.yookassa.ru', timeout=8)
    try:
        conn.request('GET' if order.payment_id else 'POST', path, body=body, headers=headers)
        resp = conn.getresponse()
        if resp.status != 200:
            raise Unavailable()
        result = json.loads(resp.read(262144))
        if not isinstance(result, dict):
            raise Unavailable()
        return result
    except (HTTPException, OSError, ValueError) as exc:
        raise Unavailable() from exc
    finally:
        conn.close()


def matches(order, data):
    amount = data.get('amount')
    metadata = data.get('metadata')
    recipient = data.get('recipient')
    reference = data.get('id')
    return (
        isinstance(reference, str)
        and re.fullmatch('[a-zA-Z0-9-]{1,100}', reference)
        and (not order.payment_id or reference == order.payment_id)
        and data.get('test') is order.sandbox
        and isinstance(recipient, dict)
        and recipient.get('account_id') == order.merchant
        and isinstance(metadata, dict)
        and metadata.get('order_id') == str(order.id)
        and isinstance(amount, dict)
        and amount.get('currency') == order.currency
        and amount.get('value') == str(order.amount)
    )


def redirect_url(data):
    confirmation = data.get('confirmation')
    if not isinstance(confirmation, dict):
        return None
    url = confirmation.get('confirmation_url')
    if (
        isinstance(url, str)
        and url.startswith('https://')
        and urlsplit(url).netloc in ('yoomoney.ru', 'yookassa.ru')
    ):
        return url
    return None
