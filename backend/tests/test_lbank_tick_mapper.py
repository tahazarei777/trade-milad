from datetime import datetime, timezone
from decimal import Decimal

import pytest

from app.domain.entities.market_price import MarketPrice
from app.infrastructure.exchanges.lbank.mappers import LBankMappingError
from app.infrastructure.exchanges.lbank.tick_mapper import websocket_message_to_market_price


def test_maps_lbank_tick_latest_and_beijing_timestamp():
    message = {
        "type": "tick",
        "pair": "btc_usdt",
        "tick": {"latest": "68234.56", "dir": "buy"},
        "TS": "2026-11-27T12:30:15.250",
    }

    result = websocket_message_to_market_price(message, "BTC/USDT")

    assert isinstance(result, MarketPrice)
    assert result.exchange == "lbank"
    assert result.symbol == "BTC/USDT"
    assert result.price == Decimal("68234.56")
    assert result.timestamp == datetime(2026, 11, 27, 4, 30, 15, 250000, tzinfo=timezone.utc)


def test_tick_rejects_wrong_pair():
    message = {
        "type": "tick",
        "pair": "eth_usdt",
        "tick": {"latest": "2000"},
        "TS": "2026-11-27T12:30:15.250",
    }
    with pytest.raises(LBankMappingError):
        websocket_message_to_market_price(message, "BTC/USDT")


def test_tick_rejects_non_positive_latest():
    message = {
        "type": "tick",
        "pair": "btc_usdt",
        "tick": {"latest": "0"},
        "TS": "2026-11-27T12:30:15.250",
    }
    with pytest.raises(LBankMappingError):
        websocket_message_to_market_price(message, "BTC/USDT")
