from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import CheckoutOrder, LocalPurchase, Transaction


@override_settings(LOCAL_MODE=True)
class LocalCheckoutTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.user = get_user_model().objects.create_user(username='owner')
        self.client.force_authenticate(user=self.user)

    def pay(self, **params):
        payload = {
            'id': str(uuid4()),
            'plan': 'deposit',
            'source': 'local',
            'revision': 0,
            'expected_amount': '550.99',
            **params,
        }
        return self.client.post('/api/billing/local/', payload, format='json')

    def test_idempotent_and_isolated(self):
        key = str(uuid4())
        self.assertEqual(self.pay(id=key).status_code, 201)
        self.assertEqual(self.pay(id=key).status_code, 200)
        self.assertEqual(self.pay(id=key, expected_amount='15.00').status_code, 409)
        self.assertEqual(self.pay().status_code, 409)
        first = self.pay(plan='pro', expected_amount='200.00', revision=1, source='balance')
        self.assertEqual(first.data['balance_after'], '350.99')
        second = self.pay(plan='pro', expected_amount='200.00', revision=2)
        self.assertGreater(second.data['expires'], first.data['expires'])
        data = self.client.get('/api/billing/').data
        self.assertEqual((data['balance'], data['plan']), ('350.99', 'pro'))
        self.assertEqual(len(self.client.get('/api/payment/transactions/').data), 3)
        self.user.profile.refresh_from_db()
        self.assertEqual(self.user.profile.balance, 0)
        self.assertFalse(self.user.profile.has_active_subscription)
        self.assertFalse(CheckoutOrder.objects.exists() or Transaction.objects.exists())
        with override_settings(LOCAL_MODE=False):
            self.assertEqual(self.pay().status_code, 404)
            self.assertFalse(self.client.get('/api/payment/transactions/').data)
            self.assertEqual(self.client.get('/api/billing/').data['plan'], 'free')
        self.client.force_authenticate(user=get_user_model().objects.create_user(username='other'))
        self.assertFalse(self.client.get('/api/billing/').data['recent'])

    def test_reject_invalid_checkout(self):
        for params in [
            dict(expected_amount='0'),
            dict(expected_amount='12.001'),
            dict(plan='vps'),
            dict(source='balance'),
            dict(plan='plus'),
            dict(plan='pro', source='balance', expected_amount='200.00'),
        ]:
            self.assertEqual(self.pay(**params).status_code, 400)
        self.assertFalse(LocalPurchase.objects.exists())
