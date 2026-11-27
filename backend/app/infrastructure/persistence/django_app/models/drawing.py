import uuid

from django.db import models


class Drawing(models.Model):

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    exchange = models.CharField(
        max_length=32,
    )

    symbol = models.CharField(
        max_length=64,
    )

    timeframe = models.CharField(
        max_length=16,
    )

    # No Django choices: extensions can introduce new tools
    # without requiring a database migration.
    tool_id = models.CharField(
        max_length=64,
    )

    geometry = models.JSONField(
        default=dict,
    )

    style = models.JSONField(
        default=dict,
        blank=True,
    )

    is_locked = models.BooleanField(
        default=False,
    )

    is_visible = models.BooleanField(
        default=True,
    )

    z_index = models.IntegerField(
        default=0,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "drawings"

        ordering = [
            "exchange",
            "symbol",
            "timeframe",
            "z_index",
            "created_at",
        ]

        indexes = [
            models.Index(
                fields=[
                    "exchange",
                    "symbol",
                    "timeframe",
                    "z_index",
                ],
                name="idx_drawing_market_z",
            ),
        ]

    def __str__(self) -> str:
        return (
            f"{self.tool_id} | "
            f"{self.exchange} | "
            f"{self.symbol} | "
            f"{self.timeframe}"
        )