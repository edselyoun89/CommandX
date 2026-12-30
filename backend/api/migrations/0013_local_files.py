"""Keep existing data directories and IDs accessible as local file workspaces."""

from django.db import migrations


def preserve_storage(apps, schema_editor):
    spaces = apps.get_model('api', 'AllocatedServer').objects.using(schema_editor.connection.alias)
    spaces.exclude(demo_image='').update(demo_image='', demo_region='', expires_at=None, is_active=True)


class Migration(migrations.Migration):
    dependencies = [('api', '0012_workspace')]
    operations = [migrations.RunPython(preserve_storage, migrations.RunPython.noop)]
