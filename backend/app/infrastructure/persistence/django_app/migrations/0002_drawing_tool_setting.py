from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("trade_persistence", "0001_initial"),
    ]

    operations = [
        migrations.CreateModel(
            name="DrawingToolSetting",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("tool_id", models.CharField(max_length=64, unique=True)),
                ("settings", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "db_table": "drawing_tool_settings",
                "ordering": ["tool_id"],
            },
        ),
    ]
