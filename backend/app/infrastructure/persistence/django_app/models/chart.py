
import uuid

from django.db import models


class Chart(models.Model):

    class ChartType(models.TextChoices):
        CANDLESTICK = "candlestick", "Candlestick"
        BAR = "bar", "Bar"
        LINE = "line", "Line"
        AREA = "area", "Area"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    name = models.CharField(
        max_length=100,
    )

    exchange = models.CharField(
        max_length=32,
        default="lbank",
    )

    symbol = models.CharField(
        max_length=64,
    )

    timeframe = models.CharField(
        max_length=16,
    )

    chart_type = models.CharField(
        max_length=20,
        choices=ChartType.choices,
        default=ChartType.CANDLESTICK,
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
        db_table = "charts"

        ordering = ["-updated_at"]

        indexes = [
            models.Index(
                fields=["exchange", "symbol", "timeframe"],
                name="idx_chart_market",
            ),
        ]

    def __str__(self) -> str:
        return (
            f"{self.name} | "
            f"{self.exchange} | "
            f"{self.symbol} | "
            f"{self.timeframe}"
        )
