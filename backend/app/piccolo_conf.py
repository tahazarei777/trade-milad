"""Piccolo configuration for Trade Milad."""
from piccolo.conf.apps import AppRegistry

from app.infrastructure.persistence.database import DB

APP_REGISTRY = AppRegistry(
    apps=["app.infrastructure.persistence.piccolo_app"]
)
