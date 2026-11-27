
from django.apps import AppConfig


class PersistenceConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"

    name = "app.infrastructure.persistence.django_app"

    label = "trade_persistence"

    verbose_name = "Trade Persistence"
