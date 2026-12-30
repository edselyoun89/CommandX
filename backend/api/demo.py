"""Local-only rental simulator. No cloud credentials, real payments or OS shell."""

from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import APIException, NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .allocated_server_utils import normalize_path
from .models import AllocatedServer, DemoAccount, DemoEntry

PLANS = {
    'free': dict(price=0, limit=1, discount=0),
    'pro': dict(price=200, limit=3, discount=10),
    'plus': dict(price=1000, limit=5, discount=25),
}
SIZES = {
    'start': dict(cpu=1, ram=1, disk=20, price=250),
    'app': dict(cpu=2, ram=4, disk=60, price=600),
    'scale': dict(cpu=4, ram=8, disk=120, price=1200),
}
IMAGES = ('Ubuntu 24.04 LTS', 'Debian 12', 'AlmaLinux 9')
REGIONS = ('msk', 'spb', 'ams')
PERIOD = timedelta(days=30)


def create_example(server, english):
    # This optional sample must never replace a file supplied by the user.
    try:
        path = normalize_path(server, '~/hello.txt')
        with path.open('x', encoding='utf-8') as stream:
            stream.write(f'CommandX · {server.name}\n')
            stream.write(
                'Open hello.txt in Files, change this line and run cat hello.txt again.\n'
                if english
                else 'Откройте hello.txt в разделе «Файлы», измените эту строку и снова выполните cat hello.txt.\n'
            )
    except FileExistsError:
        pass


class Conflict(APIException):
    status_code = 409


class Order(serializers.Serializer):
    expected_cost = serializers.IntegerField(min_value=-1000, max_value=10000)
    version = serializers.IntegerField(min_value=0, max_value=2147483646)
    action = serializers.ChoiceField(
        choices=('rent', 'renew', 'start', 'stop', 'archive', 'plan', 'credit')
    )
    server = serializers.IntegerField(required=False, min_value=1, max_value=2147483647)
    size = serializers.ChoiceField(choices=SIZES, required=False)
    region = serializers.ChoiceField(choices=REGIONS, required=False)
    image = serializers.ChoiceField(choices=IMAGES, required=False)
    name = serializers.RegexField(
        r'^[a-zA-Z0-9][a-zA-Z0-9-]{0,46}[a-zA-Z0-9]$', required=False, max_length=48
    )
    plan = serializers.ChoiceField(choices=('pro', 'plus'), required=False)

    def validate(self, attrs):
        required = {'rent': {'name', 'size', 'image', 'region'}, 'plan': {'plan'}, 'credit': set()}.get(
            attrs['action'], {'server'}
        )
        if set(self.initial_data) != required | {'version', 'action', 'expected_cost'}:
            raise serializers.ValidationError('Invalid order')
        return attrs


def rentals(user):
    return AllocatedServer.objects.filter(user=user).exclude(demo_image='')


def current(account, now):
    return account.plan if account.until and account.until > now else 'free'


def quotes(plan):
    return {
        key: {**s, 'cost': (s['price'] * (100 - PLANS[plan]['discount']) + 99) // 100}
        for key, s in SIZES.items()
    }


def size_key(server):
    return next(key for key, s in SIZES.items() if s['cpu'] == server.cpu_cores)


def state(account):
    now = timezone.now()
    plan = current(account, now)
    rows = [
        dict(
            id=s.pk,
            name=s.name,
            region=s.demo_region,
            image=s.demo_image,
            size=size_key(s),
            expires=s.expires_at,
            status='expired' if s.expires_at <= now else 'running' if s.is_active else 'stopped',
        )
        for s in rentals(account.user).order_by('-pk')
    ]
    return dict(
        plan=plan,
        until=account.until if plan != 'free' else None,
        balance=account.credits,
        version=account.version,
        plans=PLANS,
        sizes=quotes(plan),
        images=IMAGES,
        regions=REGIONS,
        servers=rows,
        entries=list(
            account.entries.order_by('-pk').values(
                'id', 'action', 'target', 'delta', 'balance', 'created_at'
            )[:100]
        ),
    )


class Demo(APIView):
    permission_classes = [IsAuthenticated]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if not settings.LOCAL_MODE:
            raise NotFound()

    @transaction.atomic
    def get(self, request):
        account, created = DemoAccount.objects.get_or_create(user=request.user)
        if created:
            DemoEntry.objects.create(
                account=account, action='welcome', delta=account.credits, balance=account.credits
            )
        return Response(state(account))

    @transaction.atomic
    def post(self, request):
        order = Order(data=request.data)
        order.is_valid(raise_exception=True)
        data = order.validated_data
        # First write is a compare-and-swap. A replay or stale tab cannot charge twice.
        if not DemoAccount.objects.filter(user=request.user, version=data['version']).update(
            version=F('version') + 1
        ):
            raise Conflict('stale')
        account = DemoAccount.objects.get(user=request.user)
        now = timezone.now()
        plan = current(account, now)
        action = data['action']
        servers = rentals(request.user)
        delta = 0
        target = ''
        focus = None
        if action == 'credit':
            if account.credits > 9000:
                raise Conflict('cap')
            delta = 1000
        elif action == 'plan':
            target = data['plan']
            if plan not in ('free', target):
                raise Conflict('active_plan')
            account.plan = target
            account.until = (now if plan == 'free' else account.until) + PERIOD
            delta = -PLANS[target]['price']
        elif action == 'rent':
            target = data['name'].lower()
            if servers.count() >= PLANS[plan]['limit']:
                raise Conflict('limit')
            if servers.filter(name__iexact=target).exists():
                raise Conflict('duplicate')
            size = quotes(plan)[data['size']]
            delta = -size['cost']
            created = servers.create(
                user=request.user,
                name=target,
                host='demo.invalid',
                port=0,
                username='demo',
                cpu_cores=size['cpu'],
                memory_gb=size['ram'],
                disk_gb=size['disk'],
                demo_region=data['region'],
                demo_image=data['image'],
                expires_at=now + PERIOD,
            )
            focus = created.pk
            english = request.headers.get('Accept-Language', '').lower().startswith('en')
            transaction.on_commit(lambda: create_example(created, english), robust=True)
        else:
            server = servers.filter(pk=data['server']).first()
            if not server:
                raise NotFound()
            target = server.name
            if action == 'renew':
                if (
                    servers.filter(expires_at__gt=now).exclude(pk=server.pk).count()
                    >= PLANS[plan]['limit']
                ):
                    raise Conflict('limit')
                delta = -quotes(plan)[size_key(server)]['cost']
                server.expires_at = max(server.expires_at, now) + PERIOD
            elif action == 'archive':
                if AllocatedServer.objects.filter(user=request.user, demo_image='').count() >= 5:
                    raise Conflict('full')
                server.demo_image = server.demo_region = ''
                server.expires_at = None
                server.host = 'localhost'
                server.is_active = True
            else:
                if server.expires_at <= now or server.is_active == (action == 'start'):
                    raise Conflict('state')
                server.is_active = action == 'start'
            server.save()
        if data['expected_cost'] != -delta:
            raise Conflict('stale')
        if account.credits + delta < 0:
            raise Conflict('funds')
        account.credits += delta
        account.save(update_fields=['credits', 'plan', 'until'])
        DemoEntry.objects.create(
            account=account, action=action, target=target, delta=delta, balance=account.credits
        )
        return Response({**state(account), 'focus': focus})
