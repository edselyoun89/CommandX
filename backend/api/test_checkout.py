import json
import os
from datetime import timedelta
from io import StringIO
from unittest.mock import patch
from uuid import uuid4

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import CommandError, call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from . import rentals, yookassa
from .models import CheckoutOrder as Order
from .models import Server, Transaction

OFFER = dict(
    sku='base', name='Ubuntu / 2 GB', preset_id=101, os_id=200, project_id=40, ips=['8.8.8.8'], rub=390
)


@override_settings(
    LOCAL_MODE=False,
    YOOKASSA_MODE='live',
    YOOKASSA_SHOP_ID='123',
    YOOKASSA_SECRET='live_fixture',
    CHECKOUT_ORIGIN='https://panel.example.org',
    TIMEWEB_TOKEN='fixture',
    VPS_SALES=True,
    VPS_CATALOG=json.dumps([OFFER]),
)
class CheckoutTests(APITestCase):
    def setUp(self):
        cache.clear()
        consent = patch.dict(os.environ, {'LIVE_CHECKOUT_CONFIRMED': 'true'})
        consent.start()
        self.addCleanup(consent.stop)
        self.user = get_user_model().objects.create_user(username='owner')
        self.client.force_authenticate(user=self.user)
        self.status = 'pending'
        self.override = {}
        self.options = override_settings(VPS_APPROVED_USERS=[str(self.user.pk)])
        self.options.enable()
        self.addCleanup(self.options.disable)
        mock = patch('api.yookassa.request', side_effect=self.response)
        self.request = mock.start()
        self.addCleanup(mock.stop)
        self.key = (
            Ed25519PrivateKey.generate()
            .public_key()
            .public_bytes(serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH)
            .decode()
        )

    def response(self, order):
        result = {
            'id': order.payment_id or str(uuid4()),
            'status': self.status,
            'paid': self.status == 'succeeded',
            'recipient': {'account_id': '123'},
            'test': order.sandbox,
            'amount': {'value': str(order.amount), 'currency': 'RUB'},
            'metadata': {'order_id': str(order.pk)},
            'confirmation': {'confirmation_url': 'https://yoomoney.ru/checkout'},
        }
        return {**result, **self.override}

    def submit(self, **params):
        return self.client.post(
            '/api/billing/orders/',
            {'id': str(uuid4()), 'plan': 'pro', 'expected_amount': '200.00', **params},
            format='json',
        )

    def notice(self, order):
        return self.client.post(
            '/api/billing/notice/',
            {'event': 'payment.succeeded', 'object': {'id': order.payment_id, 'paid': True}},
            format='json',
        )

    def subscribe(self):
        self.status = 'succeeded'
        self.assertEqual(self.submit().data['state'], 'paid')

    def rent(self, **kwargs):
        return self.submit(
            plan='vps', sku='base', expected_amount='390.00', public_key=self.key, **kwargs
        )

    def test_confirm_from_gateway_once(self):
        uid = str(uuid4())
        self.assertEqual(self.submit(id=uid).data['redirect'], 'https://yoomoney.ru/checkout')
        order = Order.objects.get()
        self.client.force_authenticate(user=None)
        self.assertEqual(self.notice(order).status_code, 200)
        self.assertFalse(Transaction.objects.exists())
        self.status = 'succeeded'
        self.notice(order)
        self.notice(order)
        self.client.force_authenticate(user=self.user)
        self.assertEqual(self.submit(id=uid).data['state'], 'paid')
        self.assertEqual(Transaction.objects.count(), 1)
        self.user.profile.refresh_from_db()
        self.assertEqual(self.user.profile.subscription_type, 'pro')
        self.assertEqual(self.user.profile.balance, 0)
        self.assertEqual(self.submit(plan='plus', expected_amount='1000.00').status_code, 400)

    def test_reject_wrong_amount_and_merchant(self):
        self.assertEqual(self.submit(expected_amount='1.00').status_code, 400)
        self.assertFalse(Order.objects.exists())
        self.override = {'recipient': {'account_id': '999'}}
        self.status = 'succeeded'
        self.assertEqual(self.submit().data['state'], 'review')
        self.assertFalse(Transaction.objects.exists())

    def test_mismatch_and_untrusted_redirect(self):
        self.override = {'confirmation': {'confirmation_url': 'https://yoomoney.ru.evil.org'}}
        self.assertIsNone(self.submit().data['redirect'])
        self.override = {'amount': {'value': '2.00', 'currency': 'RUB'}}
        self.status = 'succeeded'
        self.notice(Order.objects.get())
        self.assertEqual(Order.objects.get().state, 'review')
        self.assertFalse(Transaction.objects.exists())

    def test_isolation_and_cancel(self):
        order = self.submit().data
        self.assertEqual(self.submit().status_code, 400)
        self.client.force_authenticate(user=get_user_model().objects.create_user(username='other'))
        self.assertEqual(self.client.post('/api/billing/orders/' + order['id'] + '/').status_code, 404)
        self.status = 'canceled'
        self.notice(Order.objects.get())
        self.assertEqual(Order.objects.get().state, 'canceled')
        self.assertFalse(Transaction.objects.exists())

    @override_settings(YOOKASSA_MODE='test', YOOKASSA_SECRET='test_fixture')
    def test_sandbox_never_grants_access(self):
        self.assertEqual(self.submit().status_code, 503)
        self.user.is_staff = True
        self.user.save()
        self.subscribe()
        self.assertFalse(Transaction.objects.exists())
        self.assertEqual(self.client.get('/api/billing/').data['plan'], 'free')
        self.assertEqual(self.rent().status_code, 403)

    @override_settings(LOCAL_MODE=True)
    def test_no_local_charge(self):
        self.assertEqual(self.submit().status_code, 503)
        self.request.assert_not_called()

    def test_top_up_and_balance_purchase_are_idempotent(self):
        uid = str(uuid4())
        self.submit(id=uid, plan='deposit', expected_amount='600.50')
        self.assertEqual(self.client.get('/api/billing/').data['balance'], '0.00')
        self.status = 'succeeded'
        order = Order.objects.get(pk=uid)
        self.notice(order)
        self.notice(order)
        self.assertEqual(self.client.get('/api/billing/').data['balance'], '600.50')
        self.request.reset_mock()
        sub = str(uuid4())
        for _ in range(2):
            self.assertEqual(self.submit(id=sub, source='balance').data['state'], 'paid')
        self.assertEqual(self.submit(id=sub, source='gateway').status_code, 400)
        self.assertEqual(self.client.get('/api/billing/').data['balance'], '400.50')
        self.assertEqual(self.rent(source='balance').data['machine'], 'queued')
        self.assertEqual(self.client.get('/api/billing/').data['balance'], '10.50')
        self.assertEqual(Transaction.objects.count(), 3)
        self.request.assert_not_called()

    def test_bad_topups_and_insufficient_funds_do_not_create_orders(self):
        for amount in ['-1.00', '0.00', '1.001', 'NaN', '999999999.00']:
            self.assertEqual(self.submit(plan='deposit', expected_amount=amount).status_code, 400)
        self.assertEqual(self.submit(plan='deposit', source='balance').status_code, 400)
        self.assertEqual(self.submit(source='balance').status_code, 400)
        self.assertFalse(Order.objects.exists())
        self.request.assert_not_called()

    def test_refund_freezes_wallet(self):
        self.status = 'succeeded'
        self.submit(plan='deposit')
        self.override = {'refunded_amount': {'currency': 'RUB', 'value': '200.00'}}
        self.client.post(
            '/api/billing/notice/',
            {'event': 'refund.succeeded', 'object': {'payment_id': Order.objects.get().payment_id}},
            format='json',
        )
        self.assertTrue(self.client.get('/api/billing/').data['wallet_hold'])
        self.assertEqual(self.submit(source='balance').status_code, 400)
        self.assertEqual(Order.objects.count(), 1)

    @override_settings(LOCAL_MODE=True)
    def test_offline_order_does_not_mutate_balance(self):
        for plan in ['pro', 'deposit', 'vps']:
            self.assertEqual(self.submit(plan=plan).status_code, 503)
        self.assertEqual(self.client.get('/api/billing/').data['balance'], '0.00')
        self.assertFalse(Order.objects.exists())
        self.assertFalse(Transaction.objects.exists())
        self.request.assert_not_called()

    @override_settings(YOOKASSA_MODE='test', YOOKASSA_SECRET='test_fixture')
    def test_test_shop_does_not_credit_wallet(self):
        self.user.is_staff = True
        self.user.save()
        self.status = 'succeeded'
        result = self.submit(plan='deposit', expected_amount='15.70')
        self.assertTrue(result.data['test'])
        self.assertEqual(result.data['state'], 'paid')
        self.assertFalse(Transaction.objects.exists())
        self.assertEqual(self.client.get('/api/billing/').data['balance'], '0.00')
        self.assertEqual(self.submit(source='balance').status_code, 400)

    def test_paid_rental(self):
        self.assertEqual(self.rent().status_code, 403)
        self.subscribe()
        with override_settings(VPS_APPROVED_USERS=[]):
            self.assertEqual(self.rent().status_code, 403)
        self.assertEqual(self.submit(plan='vps', sku='base', public_key='not-a-key').status_code, 400)
        self.assertEqual(self.rent().data['machine'], 'queued')
        self.assertEqual(self.rent().status_code, 400)
        order = Order.objects.get(plan='vps')
        server = {
            'id': 911,
            'name': 'cx-' + order.pk.hex,
            'status': 'on',
            'networks': [{'type': 'public', 'ips': [{'ip': '8.8.8.8'}]}],
        }
        with patch('api.rentals.provider', return_value=server) as api:
            rentals.sync(order)
            rentals.sync(order)
            api.assert_called_once()
            self.assertIn(self.key, api.call_args.kwargs['payload']['cloud_init'])
            call_command('reconcile_orders')
            order.refresh_from_db()
            self.assertEqual(order.machine, 'ready')
            initial = order.expires_at
            self.assertEqual(
                self.submit(
                    plan='renew', sku='base', renewal_of=str(order.pk), expected_amount='390.00'
                ).data['state'],
                'paid',
            )
            order.refresh_from_db()
            self.assertEqual(order.expires_at, initial + timedelta(days=30))
            Order.objects.filter(pk=order.pk).update(expires_at=timezone.now() - timedelta(minutes=1))
            call_command('reconcile_orders')
            api.assert_called_with('/911/shutdown', {})
            server['status'] = 'off'
            order.refresh_from_db()
            rentals.sync(order)
            order.refresh_from_db()
            self.assertEqual(order.machine, 'expired')
            report = StringIO()
            call_command('billing_status', stdout=report)
            self.assertIn(str(order.pk), report.getvalue())
            self.assertNotIn(self.key, report.getvalue())
            with self.assertRaises(CommandError):
                call_command('release_vps_slot', str(order.pk), '--removed-server-id', '912')
            call_command('release_vps_slot', str(order.pk), '--removed-server-id', '911', stdout=report)
            order.refresh_from_db()
            self.assertIsNone(order.slot)

    def test_unknown_create_not_retried(self):
        self.subscribe()
        self.rent()
        with patch('api.rentals.provider', side_effect=TimeoutError) as api:
            for _ in range(2):
                rentals.sync(Order.objects.get(plan='vps'))
            api.assert_called_once()
            self.assertEqual(Order.objects.get(plan='vps').machine, 'review')

    def test_refund_notice_checked_before_hold(self):
        self.subscribe()
        self.rent()
        order = Order.objects.get(plan='vps')
        payload = {'event': 'refund.succeeded', 'object': {'payment_id': order.payment_id}}
        self.client.force_authenticate(user=None)
        for actual in [False, True]:
            if actual:
                self.override = {'refunded_amount': {'value': '390.00', 'currency': 'RUB'}}
            self.client.post('/api/billing/notice/', payload, format='json')
            order.refresh_from_db()
            self.assertEqual(order.refund_review, actual)
        with patch('api.rentals.provider') as api:
            rentals.sync(order)
            api.assert_not_called()

    def test_public_prices_only(self):
        self.client.force_authenticate(user=None)
        data = self.client.get('/api/billing/plans/').data
        self.assertEqual(set(data), {'limits', 'prices', 'days', 'local'})
        self.assertEqual(data['limits']['free'], 2)
        self.assertEqual(self.client.get('/api/billing/').status_code, 401)

    def test_gateway_request(self):
        self.submit()
        order = Order.objects.get()
        order.payment_id = None
        with (
            patch('api.yookassa.HTTPSConnection') as conn,
            patch('api.yookassa.request', new=original_request),
        ):
            response = conn.return_value.getresponse.return_value
            response.status = 200
            response.read.return_value = b'{}'
            yookassa.request(order)
            sent = conn.return_value.request.call_args
            self.assertEqual(sent.kwargs['headers']['Idempotence-Key'], str(order.pk))
            self.assertEqual(json.loads(sent.kwargs['body'])['amount']['value'], '200.00')
            order.plan = 'deposit'
            yookassa.request(order)
            topup = json.loads(conn.return_value.request.call_args.kwargs['body'])
            self.assertEqual(
                topup['confirmation']['return_url'],
                f'https://panel.example.org/payments?order={order.pk}',
            )
            self.assertIn('Пополнение баланса', topup['description'])
            order.payment_id = 'abc'
            yookassa.request(order)
            self.assertEqual(conn.return_value.request.call_args.args, ('GET', '/v3/payments/abc'))

    def test_downgrade(self):
        self.subscribe()
        for i in range(6):
            resp = self.client.post(
                '/api/servers/',
                dict(
                    name=f'Node {i}',
                    host='node.example.org',
                    username='deploy',
                    password='Test',
                    host_key=self.key,
                ),
                format='json',
            )
            self.assertEqual(resp.status_code, 201 if i < 5 else 403)
        profile = self.user.profile
        profile.subscription_expires_at = timezone.now() - timedelta(seconds=5)
        profile.save(update_fields=['subscription_expires_at'])
        last = Server.objects.latest('id')
        self.assertEqual(
            self.client.patch(f'/api/servers/{last.id}/', {'name': 'locked'}, format='json').status_code,
            403,
        )
        self.assertEqual(self.client.delete(f'/api/servers/{last.id}/').status_code, 204)
        self.assertEqual(Server.objects.count(), 4)


original_request = yookassa.request
