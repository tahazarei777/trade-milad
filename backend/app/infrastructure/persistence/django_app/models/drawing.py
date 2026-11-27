
import uuid

from django.db import models


class Drawing(models.Model):

    class DrawingType(models.TextChoices):
        HORIZONTAL_LINE = "horizontal_line", "Horizontal Line"
        TREND_LINE = "trend_line", "Trend Line"
        RECTANGLE = "rectangle", "Rectangle"
        FIBONACCI = "fibonacci", "Fibonacci"
        TEXT = "text", "Text"
        ARROW = "arrow", "Arrow"
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    chart = models.ForeignKey(
        "trade_persistence.Chart",
        on_delete=models.CASCADE,
        related_name="drawings",
    )

    tool_type = models.CharField(
        max_length=32,
        choices=DrawingType.choices,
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

        ordering = ["z_index", "created_at"]

        indexes = [
            models.Index(
                fields=["chart", "z_index"],
                name="idx_drawing_chart_z",
            ),
        ]

    def __str__(self) -> str:
        return (
            f"{self.tool_type} | "
            f"Chart: {self.chart_id}"
        )

    def update_geometry(self, geometry: dict) -> None:
        if self.is_locked:
            raise ValueError(
                "Cannot update a locked drawing."
            )

        self.geometry = geometry
        self.save(
            update_fields=["geometry", "updated_at"]
        )

    def update_style(self, style: dict) -> None:
        if self.is_locked:
            raise ValueError(
                "Cannot update a locked drawing."
            )

        self.style = style
        self.save(
            update_fields=["style", "updated_at"]
        )
