"""Direct orders. A webhook is only a wake-up call; the merchant API is authoritative."""

from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from . import local_checkout, rentals, yookassa
from .models import CheckoutOrder as Order
from .models import Transaction, UserProfile
from .plans import HOST_LIMITS, PLAN_DAYS, PLAN_PRICES, activate, active_plan, can_extend


def order_info(order):
    return {
        'id': str(order.pk),
        'plan': order.plan,
        'source': order.source,
        'amount': str(order.amount),
        'state': 'review' if order.refund_review else order.state,
        'test': order.sandbox,
        'name': order.spec.get('name', ''),
        'sku': order.spec.get('sku', ''),
        'machine': order.machine,
        'address': order.address if order.machine == 'ready' else None,
        'expires': order.expires_at,
        'created': order.created_at,
    }


def approved(user):
    return str(user.pk) in settings.VPS_APPROVED_USERS


def mode(user):
    if not yookassa.enabled() or (settings.YOOKASSA_MODE == 'test' and not user.is_staff):
        return 'off'
    return settings.YOOKASSA_MODE


@api_view(['GET'])
@permission_classes([AllowAny])
def public_plans(request):
    return Response(
        {
            'local': settings.LOCAL_MODE,
            'limits': HOST_LIMITS,
            'days': PLAN_DAYS,
            'prices': {k: str(v) for k, v in PLAN_PRICES.items()},
        }
    )


@api_view(['GET'])
def catalog(request):
    user = request.user
    if settings.LOCAL_MODE:
        return Response(local_checkout.catalog(user))
    profile = UserProfile.objects.get(user=user)
    plan = active_plan(profile)
    busy = set(Order.objects.filter(slot__isnull=False).values_list('slot', flat=True))
    offers = (
        [
            {
                'sku': k,
                'name': v['name'],
                'amount': f"{v['rub']}.00",
                'available': any(ip not in busy for ip in v['ips']),
            }
            for k, v in rentals.catalog().items()
        ]
        if mode(user) != 'off'
        else []
    )
    history = Order.objects.filter(user=user).order_by('-created_at')
    pending = history.filter(state__in=('pending', 'review')).first()
    return Response(
        {
            'mode': mode(user),
            'balance': format(profile.balance, '.2f'),
            'wallet_hold': history.filter(plan='deposit', refund_review=True).exists(),
            'plan': plan,
            'limits': HOST_LIMITS,
            'days': PLAN_DAYS,
            'prices': {k: str(v) for k, v in PLAN_PRICES.items()},
            'offers': offers,
            'approved': approved(user),
            'next_id': str(uuid4()),
            'connections': user.servers.count(),
            'pending': order_info(pending) if pending else None,
            'rentals': [order_info(o) for o in history.filter(plan='vps', state='paid', sandbox=False)],
            'recent': [order_info(o) for o in history[:10]],
        }
    )


@transaction.atomic
def reserve(user, data):
    if mode(user) == 'off':
        raise yookassa.Unavailable()
    profile = UserProfile.objects.select_for_update().get(user=user)
    plan = serializers.ChoiceField(choices=[*PLAN_PRICES, 'vps', 'renew', 'deposit']).run_validation(
        data.get('plan')
    )
    key = serializers.UUIDField().run_validation(data.get('id'))
    if key.version != 4:
        raise ValidationError('Некорректный номер заказа')
    source = serializers.ChoiceField(choices=['gateway', 'balance']).run_validation(
        data.get('source', 'gateway')
    )
    if source == 'balance' and (plan == 'deposit' or mode(user) != 'live'):
        raise ValidationError('Недоступный способ оплаты')
    values = {
        'source': source,
        'user': user,
        'merchant': settings.YOOKASSA_SHOP_ID,
        'sandbox': settings.YOOKASSA_MODE == 'test',
        'plan': plan,
    }
    previous = Order.objects.filter(user=user, pk=key).first()
    if previous:
        if (
            previous.source != source
            or previous.plan != plan
            or str(previous.amount) != data.get('expected_amount')
            or (plan in ('vps', 'renew') and previous.spec['sku'] != data.get('sku'))
            or (plan == 'vps' and previous.spec['key'] != rentals.public_key(data.get('public_key')))
            or (plan == 'renew' and str(previous.renewal_of_id) != data.get('renewal_of'))
        ):
            raise ValidationError('Номер заказа уже использован')
        return previous
    if Order.objects.filter(user=user, state__in=('pending', 'review')).exists():
        raise ValidationError('Сначала завершите предыдущий заказ')
    if plan == 'deposit':
        amount = serializers.DecimalField(
            max_digits=10, decimal_places=2, min_value=Decimal('1.00'), max_value=Decimal('99999999.99')
        ).run_validation(data.get('expected_amount'))
        if profile.balance + amount > Decimal('99999999.99'):
            raise ValidationError('Превышен лимит баланса')
        values['amount'] = amount
    elif plan in PLAN_PRICES:
        if not can_extend(profile, plan):
            raise ValidationError('Дождитесь окончания действующего тарифа')
        values['amount'] = PLAN_PRICES[plan]
    else:
        if not approved(user) or (plan == 'vps' and active_plan(profile) == 'free'):
            raise PermissionDenied('Для новой аренды нужны подписка и проверка аккаунта')
        if plan == 'renew':
            data = {**data, 'renewal_of': serializers.UUIDField().run_validation(data.get('renewal_of'))}
        values.update(rentals.quote(user, data, plan))
    if str(values['amount']) != data.get('expected_amount'):
        raise ValidationError('Цена изменилась. Обновите страницу.')
    order = Order.objects.create(pk=key, **values)
    if source == 'balance':
        if Order.objects.filter(user=user, plan='deposit', refund_review=True).exists():
            raise ValidationError('Операции с балансом приостановлены до проверки возврата')
        if profile.balance < order.amount:
            raise ValidationError('Недостаточно средств на балансе')
        order.state = 'paid'
        fulfill(order)
        if order.state != 'paid':
            raise ValidationError('Услуга сейчас недоступна')
        profile.balance -= order.amount
        profile.save(update_fields=['balance'])
        order.save()
    return order


def fulfill(order):
    profile = UserProfile.objects.select_for_update().get(user_id=order.user_id)
    if order.sandbox:
        order.slot = None
        return
    if order.plan == 'deposit':
        if profile.balance + order.amount > Decimal('99999999.99'):
            order.state = 'review'
            return
        profile.balance += order.amount
        profile.save(update_fields=['balance'])
        order.entry = Transaction.objects.create(
            user_id=order.user_id,
            transaction_type='deposit',
            amount=order.amount,
            description='Пополнение баланса через ЮKassa',
        )
        return
    if order.plan in PLAN_PRICES:
        if not can_extend(profile, order.plan):
            order.state = 'review'
            return
        order.entry = activate(profile, order.plan, order.amount)
        return
    if order.plan == 'renew':
        origin = Order.objects.select_for_update().get(pk=order.renewal_of_id, user_id=order.user_id)
        if origin.machine != 'ready' or origin.expires_at <= timezone.now():
            order.state = 'review'
            return
        origin.expires_at += timedelta(days=PLAN_DAYS)
        origin.save(update_fields=['expires_at', 'updated_at'])
    else:
        order.machine = 'queued'
    order.entry = Transaction.objects.create(
        user_id=order.user_id,
        transaction_type='vps',
        amount=order.amount,
        description=f"VPS {order.spec['name']} / {PLAN_DAYS} дней",
    )


def refresh(order):
    if order.state != 'pending':
        return order, None
    if not order.payment_id and order.created_at < timezone.now() - timedelta(hours=23):
        Order.objects.filter(pk=order.pk, payment_id=None, state='pending').update(state='review')
        order.refresh_from_db()
        return order, None
    data = yookassa.request(order)
    with transaction.atomic():
        current = Order.objects.select_for_update().get(pk=order.pk)
        if current.state != 'pending':
            return current, None
        if not yookassa.matches(current, data):
            current.state = 'review'
        else:
            current.payment_id = data['id']
            if data.get('status') == 'succeeded' and data.get('paid') is True:
                refunded = data.get('refunded_amount') or {}
                if refunded.get('value', '0.00') != '0.00':
                    current.state = 'review'
                else:
                    current.state = 'paid'
                    fulfill(current)
            elif data.get('status') == 'canceled':
                current.state = 'canceled'
                current.slot = None
        current.save()
    return current, yookassa.redirect_url(data) if current.state == 'pending' else None


class Checkout(APIView):
    throttle_scope = 'checkout'

    def post(self, request, pk=None):
        if mode(request.user) == 'off':
            raise yookassa.Unavailable()
        if pk:
            order = Order.objects.filter(user=request.user, pk=pk).first()
            if not order:
                return Response(status=404)
        else:
            try:
                order = reserve(request.user, request.data)
            except IntegrityError:
                return Response(
                    {'error': 'Заказ или конфигурация уже заняты. Обновите страницу.'}, status=409
                )
        result, url = refresh(order)
        return Response({**order_info(result), 'redirect': url})


class Notice(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_scope = 'notice'

    def post(self, request):
        event = request.data.get('event')
        obj = request.data.get('object')
        if not isinstance(obj, dict):
            return Response(status=200)
        if event == 'refund.succeeded':
            reference = obj.get('payment_id')
            if isinstance(reference, str) and 0 < len(reference) <= 100:
                order = Order.objects.filter(
                    payment_id=reference, state='paid', refund_review=False
                ).first()
                if order:
                    payment = yookassa.request(order)
                    refunded = payment.get('refunded_amount') or {}
                    if (
                        yookassa.matches(order, payment)
                        and refunded.get('currency') == order.currency
                        and refunded.get('value', '0.00') != '0.00'
                    ):
                        with transaction.atomic():
                            UserProfile.objects.select_for_update().get(user_id=order.user_id)
                            Order.objects.filter(pk=order.pk).update(refund_review=True)
                        Order.objects.filter(pk=order.pk, machine='queued').update(machine='review')
            return Response(status=200)
        if event not in ('payment.succeeded', 'payment.canceled'):
            return Response(status=200)
        reference = obj.get('id')
        if isinstance(reference, str) and 0 < len(reference) <= 100:
            order = Order.objects.filter(payment_id=reference, state='pending').first()
            if order:
                refresh(order)
        return Response(status=200)
