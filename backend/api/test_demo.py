from datetime import timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

from django.contrib.auth import get_user_model
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import AllocatedServer, DemoAccount


@override_settings(LOCAL_MODE=True)
class RentalTests(APITestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        conf = override_settings(ALLOCATED_SERVERS_ROOT=Path(folder.name))
        conf.enable()
        self.addCleanup(conf.disable)
        self.user = get_user_model().objects.create_user(username='renter')
        self.client.force_authenticate(self.user)
        self.url = '/api/demo/'
        self.data = self.client.get(self.url).data
        self.order = dict(action='rent', name='bot-01', size='start', image='Debian 12', region='msk')

    def request(self, status=200, **body):
        expected = {
            'plan': self.data['plans'][body.get('plan', 'free')]['price'],
            'credit': -1000,
            'rent': self.data['sizes'][body.get('size', 'start')]['cost'],
            'renew': 250,
        }.get(body['action'], 0)
        response = self.client.post(
            self.url, {'version': self.data['version'], 'expected_cost': expected, **body}, format='json'
        )
        self.assertEqual(response.status_code, status, response.data)
        if status == 200:
            self.data = response.data
        return response

    def test_sample_respects_checkout_and_user_edits(self):
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            self.request(409, expected_cost=0, **self.order)
        self.assertEqual(len(callbacks), 0)
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            self.request(**self.order)
        base = f"/api/servers/allocated/{self.data['focus']}/"

        def cat():
            return self.client.post(base + 'exec/', {'command': 'cat hello.txt'}, format='json').data[
                'stdout'
            ]

        self.assertIn('bot-01', cat())
        self.client.post(
            base + 'write_file/', {'file_path': '~/hello.txt', 'content': 'project/data'}, format='json'
        )
        callbacks[0]()
        self.assertEqual(cat(), 'project/data')

    def test_isolation_and_replay(self):
        self.request(**self.order)
        self.assertEqual(self.data['balance'], 1250)
        self.request(409, version=0, **self.order)
        self.request(409, **self.order)
        self.request(400, price=0, **self.order)
        self.assertEqual(self.client.get('/api/servers/allocated/').data, [])
        key = self.data['focus']
        self.assertEqual(
            self.client.post(f'/api/servers/allocated/{key}/toggle_status/').status_code, 404
        )
        self.assertEqual(self.client.delete(f'/api/servers/allocated/{key}/').status_code, 404)
        self.client.force_authenticate(get_user_model().objects.create_user(username='other'))
        self.data = self.client.get(self.url).data
        self.request(404, action='stop', server=key)
        self.assertEqual(self.client.get(f'/api/servers/allocated/{key}/ls/').status_code, 404)
        self.assertEqual(self.data['servers'], [])
        self.assertEqual(DemoAccount.objects.get(user=self.user).credits, 1250)

    def test_expired_stop_renew_archive(self):
        self.request(**self.order)
        key = self.data['focus']
        url = f'/api/servers/allocated/{key}/ls/'
        self.assertEqual(self.client.get(url).status_code, 200)
        self.request(action='stop', server=key)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.request(action='start', server=key)
        AllocatedServer.objects.update(expires_at=timezone.now() - timedelta(days=1))
        self.assertEqual(self.client.get(url).status_code, 404)
        self.request(action='renew', server=key)
        self.assertEqual(self.client.get(url).status_code, 200)
        self.request(action='archive', server=key)
        self.assertEqual(self.data['servers'], [])
        self.assertEqual(self.client.get('/api/servers/allocated/').data[0]['id'], key)

    def test_wallet_and_subscription(self):
        self.request(action='plan', plan='pro')
        self.request(action='plan', plan='pro')
        self.assertGreater(self.data['until'], timezone.now() + timedelta(days=59))
        self.request(409, action='plan', plan='plus')
        self.request(**self.order)
        self.assertEqual(self.data['balance'], 875)
        self.request(409, **{**self.order, 'name': 'web-02', 'size': 'scale'})
        self.assertEqual(AllocatedServer.objects.count(), 1)
        self.request(action='credit')
        self.assertEqual(self.data['balance'], 1875)
        self.assertEqual(sum(r['delta'] for r in self.data['entries']), 1875)
        self.user.refresh_from_db()
        self.assertEqual(self.user.profile.balance, 0)
        self.assertFalse(self.user.profile.has_active_subscription)

    def test_discount_expiring_at_checkout(self):
        self.request(action='plan', plan='plus')
        self.assertEqual(self.data['sizes']['start']['cost'], 188)
        DemoAccount.objects.update(until=timezone.now() - timedelta(seconds=1))
        self.request(409, **self.order)
        self.assertEqual(DemoAccount.objects.get().credits, 500)
        self.assertFalse(AllocatedServer.objects.exists())

    def test_disabled_outside_local(self):
        self.request(**self.order)
        with override_settings(LOCAL_MODE=False):
            self.assertEqual(self.client.get(self.url).status_code, 404)
            self.request(404, action='credit')
            self.assertEqual(
                self.client.get(f"/api/servers/allocated/{self.data['focus']}/ls/").status_code, 403
            )
