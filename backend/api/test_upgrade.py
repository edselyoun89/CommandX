"""Exercise the data migration on a fresh isolated database."""

from django.db import connections
from django.db.backends.sqlite3.base import DatabaseWrapper
from django.db.migrations.executor import MigrationExecutor
from django.test import SimpleTestCase


class UpgradeTest(SimpleTestCase):
    def test_legacy_record(self):
        config = {**connections['default'].settings_dict, 'NAME': ':memory:'}
        db = DatabaseWrapper(config, alias='upgrade')
        connections['upgrade'] = db
        try:
            executor = MigrationExecutor(db)
            old = [('api', '0006_servermetric')]
            state = executor.migrate(old)
            model = state.apps.get_model('api', 'Server')
            model.objects.using('upgrade').create(
                password='legacy', private_key='test-key', passphrase='phrase', name='old'
            )
            executor = MigrationExecutor(db)
            state = executor.migrate([('api', '0008_alter_userprofile_avatar')])
            updated = state.apps.get_model('api', 'Server').objects.using('upgrade').get()
            self.assertEqual(
                (updated.password, updated.private_key, updated.passphrase),
                ('legacy', 'test-key', 'phrase'),
            )
            with db.cursor() as cursor:
                cursor.execute('SELECT password FROM api_server')
                self.assertNotEqual(cursor.fetchone()[0], 'legacy')
        finally:
            db.close()
            del connections['upgrade']
