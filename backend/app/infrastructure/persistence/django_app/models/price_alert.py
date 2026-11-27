import uuid

from django.db import models


class PriceAlert(models.Model):
    class Direction(models.TextChoices):
        ABOVE = "above", "Crosses above"
        BELOW = "below", "Crosses below"

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        TRIGGERED = "triggered", "Triggered"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    exchange = models.CharField(max_length=32, default="lbank")
    symbol = models.CharField(max_length=64)
    timeframe = models.CharField(max_length=16, default="1m")
    price = models.DecimalField(max_digits=30, decimal_places=12)
    direction = models.CharField(
        max_length=8,
        choices=Direction.choices,
    )
    status = models.CharField(
        max_length=12,
        choices=Status.choices,
        default=Status.ACTIVE,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    triggered_at = models.DateTimeField(blank=True, null=True)

    class Meta:
        db_table = "price_alerts"
        ordering = ["-created_at"]
        indexes = [
            models.Index(
                fields=["exchange", "symbol", "status"],
                name="idx_alert_market_status",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.exchange} {self.symbol} {self.direction} {self.price}"
