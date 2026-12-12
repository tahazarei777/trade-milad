"""Piccolo app registration for Trade Milad persistence."""
from pathlib import Path

from piccolo.conf.apps import AppConfig

from .models import TABLES

APP_CONFIG = AppConfig(
    app_name="trade_persistence",
    migrations_folder_path=Path(__file__).resolve().with_name("piccolo_migrations"),
    table_classes=list(TABLES),
)
