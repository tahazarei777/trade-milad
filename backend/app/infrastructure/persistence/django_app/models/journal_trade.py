from django.db import models


class JournalImportBatch(models.Model):
    """One uploaded workbook and its preserved workbook-level metadata."""

    file_sha256 = models.CharField(max_length=64, unique=True)
    file_name = models.CharField(max_length=255)
    sheet_name = models.CharField(max_length=64, default="ژورنال")
    total_rows = models.PositiveIntegerField(default=0)
    imported_rows = models.PositiveIntegerField(default=0)
    rejected_rows = models.PositiveIntegerField(default=0)
    initial_capital_usd = models.DecimalField(
        max_digits=36, decimal_places=18, null=True, blank=True
    )
    screenshot_directory = models.TextField(blank=True, default="")
    screenshot_extension = models.CharField(max_length=12, blank=True, default="png")
    summary_data = models.JSONField(default=list, blank=True)
    guide_data = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "journal_import_batches"
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return self.file_name


class JournalTrade(models.Model):
    """A trade row imported from the user's Excel journal."""

    import_batch = models.ForeignKey(
        JournalImportBatch,
        on_delete=models.SET_NULL,
        related_name="trades",
        null=True,
        blank=True,
    )
    source_row_number = models.PositiveIntegerField(null=True, blank=True)

    trade_number = models.PositiveIntegerField(null=True, blank=True)
    entry_at = models.CharField(max_length=100, blank=True, default="")
    symbol = models.CharField(max_length=64, blank=True, default="")
    position_type = models.CharField(max_length=24, blank=True, default="")
    timeframe = models.CharField(max_length=32, blank=True, default="")
    entry_setup = models.TextField(blank=True, default="")

    entry_price = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)
    quantity_coin = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)
    leverage = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)
    stop_loss = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)
    take_profit = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)
    risk_reward = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)

    exit_at = models.CharField(max_length=100, blank=True, default="")
    exit_price = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)
    total_fee_usd = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)
    pnl_usd = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)
    capital_usd = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)
    pnl_percent = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)
    result_r = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)

    mistake_note = models.TextField(blank=True, default="")
    cumulative_pnl_usd = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)
    drawdown_usd = models.DecimalField(max_digits=36, decimal_places=18, null=True, blank=True)

    # The workbook uses HYPERLINK formulas pointing to a local Windows folder.
    # Keep both the displayed label and the original formula; image binaries are
    # not embedded in the supplied workbook.
    entry_image_label = models.CharField(max_length=255, blank=True, default="")
    exit_image_label = models.CharField(max_length=255, blank=True, default="")
    entry_image_formula = models.TextField(blank=True, default="")
    exit_image_formula = models.TextField(blank=True, default="")

    market_condition = models.CharField(max_length=32, blank=True, default="")

    # Preserve the source cells and formulas so no Excel-specific information
    # is discarded during import.
    raw_data = models.JSONField(default=dict, blank=True)
    raw_formulas = models.JSONField(default=dict, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "journal_trades"
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(
                fields=["import_batch", "source_row_number"],
                name="uq_journal_batch_source_row",
            ),
        ]
        indexes = [
            models.Index(fields=["symbol"], name="idx_journal_symbol"),
            models.Index(fields=["market_condition"], name="idx_journal_market"),
        ]

    def __str__(self) -> str:
        return f"{self.symbol or 'Unknown'} #{self.trade_number or self.pk}"
