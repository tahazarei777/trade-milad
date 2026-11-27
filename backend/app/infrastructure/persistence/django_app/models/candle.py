
from django.db import models
from django.db.models import Q


class Candle(models.Model):
    exchange = models.CharField(
        max_length=32,
    )

    symbol = models.CharField(
        max_length=64,
    )

    timeframe = models.CharField(
        max_length=16,
    )

    open_time = models.DateTimeField()

    open = models.DecimalField(
        max_digits=30,
        decimal_places=12,
    )

    high = models.DecimalField(
        max_digits=30,
        decimal_places=12,
    )

    low = models.DecimalField(
        max_digits=30,
        decimal_places=12,
    )

    close = models.DecimalField(
        max_digits=30,
        decimal_places=12,
    )

    volume = models.DecimalField(
        max_digits=30,
        decimal_places=12,
        default=0,
    )

    turnover = models.DecimalField(
        max_digits=36,
        decimal_places=12,
        null=True,
        blank=True,
    )

    trade_count = models.PositiveBigIntegerField(
        default=0,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )
    is_closed = models.BooleanField(
        default=False,
    )
    class Meta:
        db_table = "candles"

        ordering = ["open_time"]

        constraints = [
            models.UniqueConstraint(
                fields=[
                    "exchange",
                    "symbol",
                    "timeframe",
                    "open_time",
                ],
                name="uq_candle_market_time",
            ),

            models.CheckConstraint(
                condition=Q(high__gte=models.F("low")),
                name="ck_candle_high_gte_low",
            ),

            models.CheckConstraint(
                condition=Q(
                    high__gte=models.F("open"),
                ) & Q(
                    high__gte=models.F("close"),
                ),
                name="ck_candle_high_gte_prices",
            ),

            models.CheckConstraint(
                condition=Q(
                    low__lte=models.F("open"),
                ) & Q(
                    low__lte=models.F("close"),
                ),
                name="ck_candle_low_lte_prices",
            ),
        ]

        indexes = [
            models.Index(
                fields=[
                    "exchange",
                    "symbol",
                    "timeframe",
                    "-open_time",
                ],
                name="idx_candle_market_time",
            ),
        ]

    def __str__(self) -> str:
        return (
            f"{self.exchange} | "
            f"{self.symbol} | "
            f"{self.timeframe} | "
            f"{self.open_time}"
        )
