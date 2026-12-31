"""One private snapshot for the overview, latest samples and in-app notices. No outbound calls."""

import os
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Max
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .models import CheckoutOrder, Server, ServerMetric, UserProfile, WatchEvent
from .plans import HOST_LIMITS, active_plan


def snapshot(profile):
    user_id = profile.user_id
    now = timezone.now()
    rows = list(
        Server.objects.filter(created_by_id=user_id)
        .order_by('pk')
        .values('pk', 'name', 'checked_at', 'check_code', 'is_active')
    )
    limit = len(rows) if settings.LOCAL_MODE else HOST_LIMITS[active_plan(profile)]
    allowed = [s['pk'] for s in rows[:limit] if s['is_active']]
    events = []
    samples = {}

    def event(key, kind, title, when, path, severity='info'):
        events.append(
            dict(
                id=key,
                kind=kind,
                title=title,
                when=when,
                path=path,
                severity=severity,
                seen=key in profile.seen_notices,
            )
        )

    def expiry(key, title, ends, path):
        if ends and now - timedelta(days=7) < ends <= now + timedelta(days=7):
            kind = 'expired' if ends <= now else 'expiring'
            event(f'{key}-{kind}-{ends.isoformat()}', kind, title, ends, path, 'warn')

    for server in rows[:limit]:
        stamp = server['checked_at']
        if (
            server['is_active']
            and stamp
            and stamp > now - timedelta(days=7)
            and server['check_code'] != 'ok'
        ):
            event(
                f"check-{server['pk']}-{stamp.isoformat()}",
                'ssh',
                server['name'],
                stamp,
                f"/servers/{server['pk']}?tab=diagnostics",
                'warn',
            )

    names = {s['pk']: s['name'] for s in rows}
    for item in WatchEvent.objects.filter(
        server_id__in=allowed, created_at__gte=now - timedelta(days=7)
    )[:48]:
        title = names[item.server_id]
        if item.value is not None:
            title += f' · {item.value:g}%'
        event(
            f'watch-{item.pk}',
            'watch_' + item.kind,
            title,
            item.created_at,
            f'/servers/{item.server_id}?tab=monitoring',
            'info' if item.kind.endswith('_normal') or item.kind == 'restored' else 'warn',
        )
    latest = (
        ServerMetric.objects.filter(server_id__in=allowed, created_at__gte=now - timedelta(minutes=30))
        .order_by()
        .values('server_id')
        .annotate(last=Max('pk'))
        .values('last')
    )
    for metric in ServerMetric.objects.filter(pk__in=latest):
        samples[metric.server_id] = dict(
            timestamp=metric.created_at,
            cpu_percent=metric.cpu_percent,
            memory_percent=metric.memory_percent,
            disk_percent=metric.disk_percent,
        )
    if not settings.LOCAL_MODE:
        if profile.subscription_type != 'none':
            expiry(
                'plan',
                profile.subscription_type.upper(),
                profile.subscription_expires_at,
                '/subscriptions',
            )
        orders = CheckoutOrder.objects.filter(user_id=user_id, sandbox=False)
        for o in orders.filter(plan='vps', state='paid', expires_at__isnull=False):
            expiry(f'vps-{o.pk}', o.spec.get('name', 'VPS'), o.expires_at, '/cloud')
        for o in orders.filter(updated_at__gte=now - timedelta(days=30)).order_by('-updated_at')[:24]:
            kind = 'review' if o.refund_review or o.machine == 'review' else o.state
            path = f'/payments?order={o.pk}'
            title = (
                (o.spec.get('name', o.plan.upper()) + ' · ' if o.plan != 'deposit' else '')
                + str(o.amount)
                + ' ₽'
            )
            event(
                f'order-{o.pk}-{kind}',
                kind,
                title,
                o.created_at,
                path,
                'warn' if kind in ('review', 'pending') else 'info',
            )
    events.sort(
        key=lambda e: (e['seen'], e['severity'] != 'warn', abs((now - e['when']).total_seconds()))
    )
    return {
        'assistant': bool(os.getenv('OPENAI_API_KEY') and os.getenv('OPENAI_MODEL')),
        'events': events,
        'samples': samples,
        'locked': [s['pk'] for s in rows[limit:]],
    }


@api_view(['GET', 'POST'])
def workspace(request):
    if request.method == 'GET':
        return Response(snapshot(request.user.profile))
    with transaction.atomic():
        profile = UserProfile.objects.select_for_update().get(user=request.user)
        result = snapshot(profile)
        supplied = request.data.get('ids')
        if not isinstance(supplied, list) or not all(isinstance(item, str) for item in supplied):
            return Response({'error': 'Invalid notice list'}, status=400)
        ids = set(supplied)
        for item in result['events']:
            item['seen'] = item['seen'] or item['id'] in ids
        profile.seen_notices = [e['id'] for e in result['events'] if e['seen']]
        profile.save(update_fields=['seen_notices'])
        return Response(result)
