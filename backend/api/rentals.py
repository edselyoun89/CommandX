"""Timeweb Cloud provisioning. Only validated catalog IDs and a public key reach the provider."""

import ipaddress
import json
import re
from datetime import timedelta
from decimal import Decimal
from http.client import HTTPException, HTTPSConnection

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from django.conf import settings
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import CheckoutOrder as Order
from .plans import PLAN_DAYS


def catalog():
    """Each reserved floating IP is one slot. Fail closed on missing or ambiguous configuration."""
    if not settings.VPS_SALES or not settings.TIMEWEB_TOKEN:
        return {}
    try:
        items = json.loads(settings.VPS_CATALOG)
        result = {}
        used = set()
        for item in items:
            sku = item['sku']
            slots = item['ips']
            if (
                not re.fullmatch('[a-z0-9-]{1,30}', sku)
                or sku in result
                or not re.fullmatch(r'[\w .,/()+-]{1,80}', item['name'])
                or any(
                    type(item[k]) is not int or item[k] < 1
                    for k in ('preset_id', 'project_id', 'os_id', 'rub')
                )
                or item['rub'] > 999999
                or not isinstance(slots, list)
                or not slots
            ):
                return {}
            for slot in slots:
                if (
                    not isinstance(slot, str)
                    or not ipaddress.IPv4Address(slot).is_global
                    or ipaddress.IPv4Address(slot).is_multicast
                    or slot in used
                ):
                    return {}
                used.add(slot)
            result[sku] = {
                k: item[k] for k in ('sku', 'name', 'preset_id', 'project_id', 'os_id', 'rub', 'ips')
            }
        return result
    except (ValueError, TypeError, KeyError):
        return {}


def public_key(value):
    try:
        kind, data, *_ = value.strip().split()
        if kind != 'ssh-ed25519' or len(value) > 1024:
            raise ValueError()
        key = serialization.load_ssh_public_key(f'{kind} {data}'.encode())
        if not isinstance(key, Ed25519PublicKey):
            raise ValueError()
        return key.public_bytes(
            serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH
        ).decode()
    except (AttributeError, TypeError, ValueError) as exc:
        raise ValidationError('Нужен открытый ключ SSH Ed25519 из файла .pub') from exc


def quote(user, data, plan):
    offers = catalog()
    sku = data.get('sku')
    item = offers.get(sku) if isinstance(sku, str) else None
    if not item:
        raise ValidationError('Конфигурация недоступна')
    spec = {k: v for k, v in item.items() if k != 'ips'}
    values = dict(amount=Decimal(item['rub']).quantize(Decimal('0.01')), spec=spec)
    if plan == 'renew':
        origin = (
            Order.objects.select_for_update()
            .filter(
                pk=data.get('renewal_of'),
                user=user,
                plan='vps',
                state='paid',
                machine='ready',
                expires_at__gt=timezone.now(),
                spec__sku=sku,
            )
            .first()
        )
        if not origin or any(spec[k] != origin.spec[k] for k in ('preset_id', 'os_id', 'project_id')):
            raise ValidationError('Продление недоступно')
        return dict(**values, renewal_of=origin)
    spec['key'] = public_key(data.get('public_key'))
    busy = set(Order.objects.filter(slot__isnull=False).values_list('slot', flat=True))
    slot = next((addr for addr in item['ips'] if addr not in busy), None)
    if not slot:
        raise ValidationError('Нет свободных серверов')
    return dict(**values, slot=slot)


def provider(path='', payload=None):
    if not settings.TIMEWEB_TOKEN or settings.LOCAL_MODE or settings.YOOKASSA_MODE != 'live':
        raise ValueError('Provider disabled')
    conn = HTTPSConnection('api.timeweb.cloud', timeout=12)
    try:
        conn.request(
            'POST' if payload is not None else 'GET',
            '/api/v1/servers' + path,
            body=json.dumps(payload).encode() if payload is not None else None,
            headers={
                'Authorization': 'Bearer ' + settings.TIMEWEB_TOKEN,
                'Content-Type': 'application/json',
            },
        )
        response = conn.getresponse()
        if response.status not in (200, 201, 202, 204):
            raise ValueError('Provider rejected operation')
        if path.endswith('/shutdown'):
            return None
        server = json.loads(response.read(524288))['server']
        if not isinstance(server, dict) or type(server.get('id')) is not int or server['id'] <= 0:
            raise ValueError('Unknown server')
        return server
    finally:
        conn.close()


def sync(order):
    """Single worker iteration. Never re-send create on timeout, lost response or worker crash."""
    if (
        settings.LOCAL_MODE
        or settings.YOOKASSA_MODE != 'live'
        or order.sandbox
        or order.state != 'paid'
        or order.plan != 'vps'
        or order.merchant != settings.YOOKASSA_SHOP_ID
    ):
        return
    row = Order.objects.filter(pk=order.pk, state='paid', machine=order.machine)
    name = 'cx-' + order.id.hex
    now = timezone.now()
    try:
        if order.machine == 'queued':
            spec = order.spec
            item = catalog().get(spec['sku'])
            if (
                not item
                or order.slot not in item['ips']
                or any(item[k] != spec[k] for k in ('preset_id', 'os_id', 'project_id'))
            ):
                row.update(machine='review', updated_at=now)
                return
            body = {k: spec[k] for k in ('preset_id', 'os_id', 'project_id')}
            init = {
                'users': [
                    {
                        'name': 'commandx',
                        'shell': '/bin/bash',
                        'lock_passwd': True,
                        'sudo': 'ALL=(ALL) NOPASSWD:ALL',
                        'ssh_authorized_keys': [public_key(spec['key'])],
                    }
                ],
                'ssh_pwauth': False,
                'disable_root': True,
            }
            body.update(
                name=name,
                network={'floating_ip': order.slot},
                cloud_init='#cloud-config\n' + json.dumps(init),
            )
            if str(order.user_id) not in settings.VPS_APPROVED_USERS or not order.user.is_active:
                row.update(machine='review', updated_at=now)
                return
            if not row.filter(refund_review=False).update(machine='creating', updated_at=now):
                return
            server = provider(payload=body)
            if server.get('name') != name:
                raise ValueError('Server mismatch')
            Order.objects.filter(pk=order.pk, machine='creating').update(
                server_id=server['id'], machine='booting', updated_at=timezone.now()
            )
            return
        if order.machine == 'creating' and order.updated_at < now - timedelta(minutes=5):
            row.filter(updated_at=order.updated_at).update(machine='review', updated_at=now)
            return
        if order.machine == 'ready' and order.expires_at > now:
            return
        if order.machine not in ('booting', 'ready', 'stopping'):
            return
        server = provider('/' + str(order.server_id))
        if server['id'] != order.server_id or server.get('name') != name:
            raise ValueError('Server mismatch')
        if order.machine == 'booting':
            for net in server.get('networks', []):
                if net.get('type') != 'public':
                    continue
                for addr in net.get('ips', []):
                    ip = ipaddress.ip_address(addr['ip'])
                    if (
                        ip.version == 4
                        and ip.is_global
                        and str(ip) == order.slot
                        and server.get('status') == 'on'
                    ):
                        row.update(
                            machine='ready',
                            address=str(ip),
                            expires_at=now + timedelta(days=PLAN_DAYS),
                            updated_at=now,
                        )
                        return
            if order.updated_at < now - timedelta(minutes=30):
                row.update(machine='review', updated_at=now)
        elif server.get('status') == 'off':
            row.filter(expires_at__lte=now).update(machine='expired', updated_at=now)
        elif order.machine == 'ready' and row.filter(expires_at__lte=now).update(
            machine='stopping', updated_at=now
        ):
            provider(f'/{order.server_id}/shutdown', {})
        elif order.machine == 'stopping' and order.updated_at < now - timedelta(minutes=5):
            row.update(machine='review', updated_at=now)
    except (OSError, HTTPException, ValueError, KeyError, AttributeError, TypeError):
        if order.machine == 'queued':
            Order.objects.filter(pk=order.pk, machine='creating').update(
                machine='review', updated_at=now
            )
        else:
            raise
