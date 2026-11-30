from django.db import models


class ChartSetting(models.Model):
    """Versioned settings document for a chart, indicator, drawing tool, or workspace."""

    setting_key = models.CharField(max_length=128, unique=True)
    schema_version = models.PositiveIntegerField(default=1)
    settings = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "chart_settings"
        ordering = ["setting_key"]

    def __str__(self) -> str:
        return self.setting_key
