from django.db import migrations


APP_LABEL = "trade_persistence"
MODEL_NAME = "PriceAlert"


def create_price_alert_table_if_missing(apps, schema_editor) -> None:
    """Repair databases where 0001 was recorded before PriceAlert was added."""
    PriceAlert = apps.get_model(APP_LABEL, MODEL_NAME)
    table_name = PriceAlert._meta.db_table
    connection = schema_editor.connection

    existing_tables = set(connection.introspection.table_names())
    if table_name in existing_tables:
        return

    schema_editor.create_model(PriceAlert)


def drop_price_alert_table_if_present(apps, schema_editor) -> None:
    """Reverse the repair migration; only removes this migration's table."""
    PriceAlert = apps.get_model(APP_LABEL, MODEL_NAME)
    table_name = PriceAlert._meta.db_table
    connection = schema_editor.connection

    existing_tables = set(connection.introspection.table_names())
    if table_name not in existing_tables:
        return

    schema_editor.delete_model(PriceAlert)


class Migration(migrations.Migration):
    dependencies = [
        (APP_LABEL, "0001_initial"),
    ]

    operations = [
        migrations.RunPython(
            create_price_alert_table_if_missing,
            reverse_code=drop_price_alert_table_if_present,
        ),
    ]
