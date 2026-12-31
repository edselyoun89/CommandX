from django.core.management.base import BaseCommand

from api.monitoring import run


class Command(BaseCommand):
    help = 'Collect metrics for verified servers with monitoring enabled.'

    def handle(self, *args, **kwargs):
        run(heartbeat='/tmp/watch-ok')
