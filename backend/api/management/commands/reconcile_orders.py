"""Run once per minute on the hosted installation."""

from django.core.management.base import BaseCommand, CommandError

from api import rentals
from api.checkout import refresh
from api.models import CheckoutOrder


class Command(BaseCommand):
    help = 'Reconcile pending payments, provision paid rentals and suspend expired VPS'

    def handle(self, *args, **kwargs):
        issues = []
        for order in CheckoutOrder.objects.filter(state='pending').iterator():
            try:
                refresh(order)
            except Exception:
                issues.append(str(order.pk))
        for order in CheckoutOrder.objects.filter(
            state='paid', plan='vps', sandbox=False, slot__isnull=False
        ).iterator():
            try:
                rentals.sync(order)
                if order.machine in ('creating', 'queued', 'booting', 'stopping'):
                    order.refresh_from_db()
                    if order.machine == 'queued':
                        issues.append(str(order.pk))
            except Exception:
                # Provider responses may contain credentials. Report only the local order ID.
                issues.append(str(order.pk))
        for filters in [
            {'state': 'review'},
            {'machine': 'review'},
            {'machine': 'expired', 'slot__isnull': False},
            {'refund_review': True},
        ]:
            issues.extend(
                str(pk) for pk in CheckoutOrder.objects.filter(**filters).values_list('pk', flat=True)
            )
        if issues:
            raise CommandError('Check orders: ' + ', '.join(issues))
