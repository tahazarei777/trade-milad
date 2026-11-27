
from datetime import datetime, timezone

from django.db import models


def default_sync_cursor() -> datetime:
    return datetime(1970, 1, 1, tzinfo=timezone.utc)


class MarketSyncState(models.Model):

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        BACKFILLING = "backfilling", "Backfilling"
        READY = "ready", "Ready"
        FAILED = "failed", "Failed"

    id = models.BigAutoField(
        primary_key=True,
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

    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
    )

    # Next timestamp to request from LBank.
    next_cursor = models.DateTimeField(
        default=default_sync_cursor,
    )

    # Latest candle successfully persisted.
    last_candle_time = models.DateTimeField(
        null=True,
        blank=True,
    )

    backfill_completed_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    last_synced_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    last_error = models.TextField(
        blank=True,
        default="",
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "market_sync_states"

        ordering = [
            "exchange",
            "symbol",
            "timeframe",
        ]

        constraints = [
            models.UniqueConstraint(
                fields=[
                    "exchange",
                    "symbol",
                    "timeframe",
                ],
                name="uq_market_sync_identity",
            ),
        ]

    def __str__(self) -> str:
        return (
            f"{self.exchange} | "
            f"{self.symbol} | "
            f"{self.timeframe} | "
            f"{self.status}"
        )
