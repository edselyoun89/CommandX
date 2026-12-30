"""Release a database reservation after manual removal in the provider console."""

from uuid import UUID

from django.core.management.base import BaseCommand, CommandError

from api.models import CheckoutOrder


class Command(BaseCommand):
    help = (
        'Free a slot only after deleting the expired server and checking the IP in the provider console'
    )

    def add_arguments(self, parser):
        parser.add_argument('order', type=UUID)
        parser.add_argument('--removed-server-id', type=int, required=True)

    def handle(self, *args, **options):
        count = CheckoutOrder.objects.filter(
            pk=options['order'],
            plan='vps',
            machine='expired',
            server_id=options['removed_server_id'],
            slot__isnull=False,
            state='paid',
            refund_review=False,
        ).update(slot=None)
        if count != 1:
            raise CommandError('No matching expired rental with a reserved slot')
        self.stdout.write('Reservation released. No provider resources modified.')
