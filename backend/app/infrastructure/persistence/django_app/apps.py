from importlib import import_module

from django.apps import AppConfig


class PersistenceConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "app.infrastructure.persistence.django_app"
    label = "trade_persistence"
    verbose_name = "Trade Persistence"

    def import_models(self) -> None:
        """Load model modules explicitly while keeping __init__.py files empty."""
        super().import_models()

        model_modules = (
            "candle",
            "chart",
            "drawing",
            "drawing_tool_setting",
            "chart_setting",
            "market_sync_state",
            "price_alert",
            "journal_trade",
        )

        for module_name in model_modules:
            import_module(f"{self.name}.models.{module_name}")
