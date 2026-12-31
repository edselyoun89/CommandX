import os
import shutil
import subprocess
import threading
from pathlib import Path
from socket import socket
from unittest.mock import patch

import paramiko
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import Server, ServerMetric, ServerWatch, WatchEvent
from .monitoring import collect
from .ssh_utils import METRICS_COMMAND, SSHConnectionError, _connection_pool, parse_metrics
from .test_ssh import Fixture


class MonitoringTests(APITestCase):
    def setUp(self):
        self.owner = get_user_model().objects.create_user(username='owner')
        self.client.force_authenticate(self.owner)
        self.server = Server.objects.create(
            name='api',
            created_by=self.owner,
            host='127.0.0.1',
            port=22,
            username='tester',
            password='test-only',
            check_code='ok',
            checked_at=timezone.now(),
        )
        self.base = f'/api/servers/{self.server.pk}/'
        self.url = self.base + 'watch/'
        self.opts = dict(interval=5, cpu=60, memory=80, disk=90)

    def enable(self):
        result = self.client.post(self.url, self.opts, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['config'], self.opts)
        return ServerWatch.objects.get(server=self.server)

    def test_only_verified_owner_and_valid_thresholds(self):
        self.assertIsNone(self.client.get(self.url).data['config'])
        for bad in [dict(cpu=0), dict(interval=3), dict(disk=101)]:
            self.assertEqual(
                self.client.post(self.url, {**self.opts, **bad}, format='json').status_code, 400
            )
        Server.objects.filter(pk=self.server.pk).update(checked_at=None, check_code='')
        self.assertEqual(self.client.post(self.url, self.opts, format='json').status_code, 409)
        other = get_user_model().objects.create_user(username='other')
        self.client.force_authenticate(other)
        self.assertEqual(self.client.post(self.url, self.opts, format='json').status_code, 404)
        self.assertFalse(ServerWatch.objects.exists())

    def test_failed_manual_login_suspends_auto_checks(self):
        self.enable()
        with patch('api.views.test_connection', return_value=('auth', 'rejected')):
            self.client.post(self.base + 'test_connection/')
        self.assertIsNone(self.client.get(self.url).data['next'])
        with patch('api.views.test_connection', return_value=('ok', 'ok')):
            self.client.post(self.base + 'test_connection/')
        self.assertIsNone(self.client.get(self.url).data['next'])
        self.assertIsNotNone(self.enable().next_run)

    def test_banner_error_is_not_an_auth_error(self):
        key = paramiko.RSAKey.generate(2048)
        self.server.host_key = 'ssh-rsa ' + key.get_base64()
        self.server.save()
        with patch(
            'paramiko.SSHClient.connect',
            side_effect=paramiko.SSHException('Error reading SSH protocol banner'),
        ):
            self.assertEqual(self.client.post(self.base + 'test_connection/').data['code'], 'banner')

    def test_parse_deltas_and_partial_measurements(self):
        result = parse_metrics('TICKS 400 150\nMEM 8192 2048\nDISK 1024 256 25%\nTICKS 500 170')
        self.assertEqual(result['cpu_percent'], 80)
        self.assertEqual(result['memory_percent'], 75)
        self.assertEqual(result['disk_percent'], 25)
        self.assertIsNone(parse_metrics('MEM 10 5\nDISK -2 1 800%')['disk_percent'])
        with self.assertRaises(SSHConnectionError):
            parse_metrics('TICKS 10 5\nTICKS 10 5\nMEM nan -5\nDISK 0 0 20%')

    @patch('api.monitoring.get_detailed_stats')
    def test_alerts_are_transitions_not_repeats(self, stats):
        watch = self.enable()
        stats.return_value = {'cpu_percent': 70}
        collect(watch.pk)
        collect(watch.pk)
        self.assertEqual(stats.call_count, 1)
        self.assertEqual(ServerMetric.objects.count(), 1)
        for value in [71, 29]:
            stats.return_value = {'cpu_percent': value}
            ServerWatch.objects.update(next_run=timezone.now())
            collect(watch.pk)
        self.assertEqual(list(WatchEvent.objects.values_list('kind', flat=True)), ['cpu_normal', 'cpu'])
        events = self.client.get('/api/workspace/').json()['events']
        self.assertEqual({e['kind'] for e in events}, {'watch_cpu', 'watch_cpu_normal'})
        self.assertTrue(all(e['path'].endswith('?tab=monitoring') for e in events))
        self.client.force_authenticate(get_user_model().objects.create_user(username='other'))
        self.assertEqual(self.client.get('/api/workspace/').json()['events'], [])

    @patch('api.monitoring.get_detailed_stats')
    def test_transient_recovery_and_stop_on_auth_error(self, stats):
        watch = self.enable()
        stats.side_effect = [
            SSHConnectionError('offline', 'timeout'),
            {'cpu_percent': 0},
            SSHConnectionError('rejected', 'auth'),
        ]
        for _ in range(3):
            ServerWatch.objects.update(next_run=timezone.now())
            collect(watch.pk)
        collect(watch.pk)
        self.assertEqual(stats.call_count, 3)
        self.assertIsNone(self.client.get(self.url).data['next'])
        self.assertEqual(self.client.post(self.url, self.opts, format='json').status_code, 409)
        self.assertEqual(
            list(WatchEvent.objects.values_list('kind', flat=True)),
            ['halted', 'restored', 'unavailable'],
        )

    @patch('api.monitoring.get_detailed_stats')
    def test_no_background_calls_after_changes_or_over_limit(self, stats):
        watch = self.enable()
        with self.settings(LOCAL_MODE=False), patch.dict('api.monitoring.HOST_LIMITS', free=0):
            collect(watch.pk)
        self.assertFalse(stats.called)
        self.assertEqual(
            self.client.patch(self.base, {'password': 'new'}, format='json').status_code, 200
        )
        self.assertFalse(ServerWatch.objects.exists())

    @patch('api.monitoring.get_detailed_stats')
    def test_disabling_mid_read_drops_inflight_result(self, stats):
        watch = self.enable()

        def stop(server):
            self.assertEqual(self.client.delete(self.url).status_code, 200)
            return {'cpu_percent': 96}

        stats.side_effect = stop
        collect(watch.pk)
        self.assertFalse(ServerWatch.objects.exists())
        self.assertFalse(ServerMetric.objects.exists())
        self.assertFalse(WatchEvent.objects.exists())

    def test_live_sample_over_loopback(self):
        # Execute only our fixed read-only command before starting the SSH peer.
        shell = Path('C:/Program Files/Git/bin/bash.exe') if os.name == 'nt' else shutil.which('sh')
        if (
            not shell
            or not Path(shell).exists()
            or (os.name != 'nt' and not Path('/proc/stat').exists())
        ):
            self.skipTest('Needs Linux /proc or Git Bash')
        data = subprocess.check_output([shell, '-c', METRICS_COMMAND], timeout=12)

        class Peer(Fixture):
            def check_channel_exec_request(self, channel, command):
                if command != METRICS_COMMAND.encode():
                    return False
                self.ready.set()
                return True

        key = paramiko.RSAKey.generate(2048)
        done = threading.Event()
        with socket() as listener:
            listener.bind(('127.0.0.1', 0))
            listener.listen(1)
            listener.settimeout(8)
            self.server.port = listener.getsockname()[1]
            self.server.host_key = 'ssh-rsa ' + key.get_base64()
            self.server.save()

            def respond():
                peer = Peer()
                conn, _ = listener.accept()
                with paramiko.Transport(conn) as tr:
                    tr.add_server_key(key)
                    tr.start_server(server=peer)
                    channel = tr.accept(5)
                    if channel and peer.ready.wait(5):
                        channel.sendall(data)
                        channel.send_exit_status(0)
                        channel.shutdown_write()
                        done.wait(8)

            worker = threading.Thread(target=respond, daemon=True)
            worker.start()
            try:
                collect(self.enable().pk)
                self.assertEqual(self.client.get(self.url).data['status'], 'ok')
                result = self.client.get(self.base + 'metrics_history/').json()
                self.assertEqual(len(result), 1)
                for k in ('cpu_percent', 'memory_percent', 'disk_percent'):
                    self.assertTrue(0 <= result[0][k] <= 100)
            finally:
                done.set()
                _connection_pool.close_connection(self.server)
                worker.join(8)
