from django.db import migrations


def copy_drawing_defaults(apps, schema_editor):
    alias = schema_editor.connection.alias
    drawings = apps.get_model("trade_persistence", "DrawingToolSetting").objects.using(alias)
    settings = apps.get_model("trade_persistence", "ChartSetting").objects.using(alias)
    for tool in drawings.iterator():
        key = f"drawing-tools:{tool.tool_id}"
        row, created = settings.get_or_create(setting_key=key, defaults={"settings": tool.settings})
        if created or row.updated_at < tool.updated_at:
            settings.filter(pk=row.pk).update(settings=tool.settings, updated_at=tool.updated_at)


class Migration(migrations.Migration):
    dependencies = [("trade_persistence", "0003_chart_setting")]
    operations = [migrations.RunPython(copy_drawing_defaults, migrations.RunPython.noop)]
