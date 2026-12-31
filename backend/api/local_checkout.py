"""Local-only checkout. No credentials, merchant calls, provisioning or hosted account updates."""

from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

from django.conf import settings
from django.db import IntegrityError
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import LocalPurchase
from .plans import HOST_LIMITS, PLAN_DAYS, PLAN_PRICES

MAX_BALANCE = Decimal('99999999.99')


class PurchaseInput(serializers.Serializer):
    id = serializers.UUIDField()
    revision = serializers.IntegerField(min_value=0)
    plan = serializers.ChoiceField(choices=[*PLAN_PRICES, 'deposit'])
    source = serializers.ChoiceField(choices=['local', 'balance'])
    expected_amount = serializers.DecimalField(
        max_digits=10, decimal_places=2, min_value=Decimal('1'), max_value=MAX_BALANCE
    )


def receipt(row):
    return {
        'id': str(row.request_id),
        'plan': row.plan,
        'source': row.source,
        'amount': str(row.amount),
        'balance_after': str(row.balance),
        'created': row.created,
        'expires': row.expires,
        'state': 'completed',
        'name': '',
        'sku': '',
        'machine': '',
        'address': None,
        'test': False,
    }


def current(row):
    if row and row.expires and row.expires > timezone.now():
        return row.active_plan, row.expires
    return 'free', None


def catalog(user):
    history = list(LocalPurchase.objects.filter(user=user)[:10])
    last = history[0] if history else None
    plan, expires = current(last)
    return {
        'mode': 'local',
        'plan': plan,
        'local_expires': expires,
        'balance': str(last.balance) if last else '0.00',
        'revision': last.revision if last else 0,
        'limits': HOST_LIMITS,
        'days': PLAN_DAYS,
        'prices': {k: str(v) for k, v in PLAN_PRICES.items()},
        'next_id': str(uuid4()),
        'connections': user.servers.count(),
        'offers': [],
        'approved': False,
        'wallet_hold': False,
        'pending': None,
        'rentals': [],
        'recent': [receipt(row) for row in history],
    }


def local_transactions(user):
    for row in LocalPurchase.objects.filter(user=user):
        deposit = row.plan == 'deposit'
        yield {
            'id': f'local-{row.pk}',
            'local': True,
            'source': row.source,
            'type': 'deposit' if deposit else 'subscription_' + row.plan,
            'type_display': 'Пополнение' if deposit else row.plan.upper(),
            'amount': float(row.amount),
            'description': '',
            'created_at': row.created.isoformat(),
        }


class LocalCheckout(APIView):
    throttle_scope = 'checkout'

    def post(self, request):
        if not settings.LOCAL_MODE:
            raise NotFound()
        data = PurchaseInput(data=request.data)
        data.is_valid(raise_exception=True)
        values = data.validated_data
        plan, source, amount = values['plan'], values['source'], values['expected_amount']
        history = LocalPurchase.objects.filter(user=request.user)
        last = history.first()
        revision = last.revision if last else 0
        # A unique revision is the compare-and-swap guard even on SQLite.
        if values['revision'] != revision:
            prior = history.filter(request_id=values['id']).first()
            if prior and (prior.plan, prior.amount, prior.source, prior.revision) == (
                plan,
                amount,
                source,
                values['revision'] + 1,
            ):
                return Response(receipt(prior))
            return self.conflict()
        balance = last.balance if last else Decimal('0.00')
        active, expires = current(last)
        if plan == 'deposit':
            if source != 'local':
                raise ValidationError('Недоступный способ оплаты')
            balance += amount
            if balance > MAX_BALANCE:
                raise ValidationError('Превышен лимит баланса')
        else:
            if PLAN_PRICES[plan] != amount:
                raise ValidationError('Цена изменилась. Обновите страницу.')
            if active not in ('free', plan):
                raise ValidationError('Дождитесь окончания действующего тарифа')
            if source == 'balance':
                if balance < amount:
                    raise ValidationError('Недостаточно средств на балансе')
                balance -= amount
            active = plan
            expires = (expires or timezone.now()) + timedelta(days=PLAN_DAYS)
        try:
            row = history.create(
                user=request.user,
                request_id=values['id'],
                revision=revision + 1,
                plan=plan,
                source=source,
                amount=amount,
                balance=balance,
                active_plan=active,
                expires=expires,
            )
        except IntegrityError:
            return self.conflict()
        return Response(receipt(row), status=201)

    @staticmethod
    def conflict():
        return Response({'error': 'Данные заказа изменились. Откройте заказ заново.'}, status=409)
