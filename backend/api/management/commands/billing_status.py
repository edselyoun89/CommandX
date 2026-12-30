"""Local operator report. Print no customer keys, addresses or credentials."""

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import connection
from django.db.models import Q

from api import rentals, yookassa
from api.models import CheckoutOrder


class Command(BaseCommand):
    help = 'Read-only checkout configuration and manual follow-up report'

    def handle(self, *args, **kwargs):
        available = yookassa.enabled()
        self.stdout.write(f"Panel: {'local' if settings.LOCAL_MODE else 'hosted'}")
        self.stdout.write(f"Database: {connection.vendor}")
        self.stdout.write(f"Checkout: {settings.YOOKASSA_MODE if available else 'disabled'}")
        offers = rentals.catalog()
        self.stdout.write(
            f"VPS catalog: {len(offers)} offers, {sum(len(x['ips']) for x in offers.values())} slots"
        )
        approved = sum(user.isdigit() for user in settings.VPS_APPROVED_USERS)
        self.stdout.write(f"VPS approvals configured: {approved}")
        review = (
            Q(state='review')
            | Q(refund_review=True)
            | Q(machine='review')
            | Q(machine='expired', slot__isnull=False)
        )
        issues = CheckoutOrder.objects.filter(review).order_by('created_at')
        self.stdout.write(f"Orders requiring review: {issues.count()}")
        for order in issues:
            self.stdout.write(
                f"{order.pk} {order.plan} {order.state} {order.machine} server={order.server_id} refund={order.refund_review}"
            )
        self.stdout.write(
            "No provider requests made. Confirm merchant, deployment and provider settings separately."
        )
