from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("trade_persistence", "0002_drawing_tool_setting"),
    ]

    operations = [
        migrations.CreateModel(
            name="ChartSetting",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("setting_key", models.CharField(max_length=128, unique=True)),
                ("schema_version", models.PositiveIntegerField(default=1)),
                ("settings", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "db_table": "chart_settings",
                "ordering": ["setting_key"],
            },
        ),
    ]
