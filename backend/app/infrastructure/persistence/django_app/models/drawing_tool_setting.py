from django.db import models


class DrawingToolSetting(models.Model):
    """Server-persisted default settings for each drawing tool."""

    tool_id = models.CharField(
        max_length=64,
        unique=True,
    )

    settings = models.JSONField(
        default=dict,
        blank=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "drawing_tool_settings"
        ordering = ["tool_id"]

    def __str__(self) -> str:
        return self.tool_id
