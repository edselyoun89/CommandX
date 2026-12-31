"""Opt-in Linux readings. Only the fixed metrics command is scheduled."""

import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from threading import Event

from django.conf import settings
from django.db import close_old_connections, transaction
from django.utils import timezone
from rest_framework import serializers

from .models import Server, ServerMetric, ServerWatch, WatchEvent
from .plans import HOST_LIMITS, active_plan
from .ssh_utils import SSHConnectionError, get_detailed_stats

log = logging.getLogger(__name__)
FIELDS = ('cpu', 'memory', 'disk')
STOP = {'auth', 'credential', 'untrusted', 'host_key', 'mismatch', 'restricted', 'metrics'}
RETENTION = timedelta(days=7)


class WatchOptions(serializers.Serializer):
    interval = serializers.ChoiceField(choices=[1, 5, 15])
    cpu = serializers.IntegerField(min_value=1, max_value=100)
    memory = serializers.IntegerField(min_value=1, max_value=100)
    disk = serializers.IntegerField(min_value=1, max_value=100)


def describe(server):
    watch = ServerWatch.objects.filter(server=server).first()
    return {
        'config': WatchOptions(watch).data if watch else None,
        'status': watch.status if watch else '',
        'last': watch.sampled_at if watch else None,
        'next': watch.next_run if watch else None,
        'alerts': watch.alerts if watch else [],
        'events': list(
            WatchEvent.objects.filter(server=server, created_at__gte=timezone.now() - RETENTION).values(
                'id', 'kind', 'value', 'created_at'
            )[:30]
        ),
    }


def save_sample(server, stats):
    now = timezone.now()
    if not ServerMetric.objects.filter(
        server=server, created_at__gte=now - timedelta(seconds=30)
    ).exists():
        ServerMetric.objects.create(server=server, **stats)
        ServerMetric.objects.filter(server=server, created_at__lt=now - RETENTION).delete()


def allowed(server):
    if not server.is_active or not server.created_by_id or not server.created_by.is_active:
        return False
    if settings.LOCAL_MODE:
        return True
    limit = HOST_LIMITS[active_plan(server.created_by.profile)]
    return Server.objects.filter(created_by_id=server.created_by_id, pk__lt=server.pk).count() < limit


def collect(pk):
    now = timezone.now()
    # Claim only if due, without holding a transaction while waiting for the host.
    lease = now + timedelta(seconds=90)
    if not ServerWatch.objects.filter(pk=pk, next_run__lte=now).update(next_run=lease):
        return
    watch = (
        ServerWatch.objects.select_related('server__created_by').filter(pk=pk, next_run=lease).first()
    )
    if not watch:
        return
    server = watch.server
    if not allowed(server):
        ServerWatch.objects.filter(pk=pk, next_run=lease).update(
            next_run=now + timedelta(minutes=5), status='locked'
        )
        return
    stats = {}
    try:
        stats = get_detailed_stats(server)
        status = 'ok'
    except SSHConnectionError as exc:
        status = exc.code
    except Exception:
        log.error("Metrics collection failed for watch %s", pk)
        status = 'transport'
    with transaction.atomic():
        current = (
            Server.objects.select_for_update()
            .filter(pk=server.pk, is_active=True, updated_at=server.updated_at)
            .first()
        )
        if not current:
            return
        watch = ServerWatch.objects.select_for_update().filter(pk=pk, next_run=lease).first()
        if not watch:
            return
        now = timezone.now()

        def event(kind, value=None):
            WatchEvent.objects.create(server=current, kind=kind, value=value)

        if status == 'ok':
            save_sample(current, stats)
            if watch.status not in ('', 'ok', 'locked'):
                event('restored')
            alerts = set(watch.alerts)
            for name in FIELDS:
                value = stats.get(name + '_percent')
                if value is None:
                    continue
                if value >= getattr(watch, name) and name not in alerts:
                    event(name, value)
                    alerts.add(name)
                elif value < getattr(watch, name) and name in alerts:
                    event(name + '_normal', value)
                    alerts.remove(name)
            watch.alerts = sorted(alerts)
        elif status != watch.status:
            event('halted' if status in STOP else 'unavailable')
        if status in STOP and status != 'metrics':
            Server.objects.filter(pk=current.pk).update(checked_at=now, check_code=status, check_ms=None)
        watch.status = status
        watch.sampled_at = now
        watch.next_run = None if status in STOP else now + timedelta(minutes=watch.interval)
        watch.save()


def job(pk):
    close_old_connections()
    try:
        collect(pk)
    except Exception:
        log.error("Could not complete watch %s", pk)
    finally:
        close_old_connections()


def run(stop=None, heartbeat=None):
    stop = stop or Event()
    cleaned = None
    with ThreadPoolExecutor(max_workers=4, thread_name_prefix='metrics') as pool:
        while not stop.is_set():
            ids = []
            close_old_connections()
            try:
                now = timezone.now()
                if cleaned is None or now - cleaned >= timedelta(hours=1):
                    WatchEvent.objects.filter(created_at__lt=now - RETENTION).delete()
                    ServerMetric.objects.filter(
                        server__isnull=False, created_at__lt=now - RETENTION
                    ).delete()
                    cleaned = now
                ids = list(
                    ServerWatch.objects.filter(next_run__lte=now)
                    .order_by('next_run')
                    .values_list('pk', flat=True)[:8]
                )
                list(pool.map(job, ids))
                if heartbeat:
                    Path(heartbeat).touch()
            except Exception:
                log.error("Monitoring worker could not finish its cycle")
            finally:
                close_old_connections()
            stop.wait(1 if len(ids) == 8 else 10)
