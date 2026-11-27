import asyncio
import json

import pytest

from app.infrastructure.exchanges.lbank.websocket_adapter import (
    LBankWebSocketAdapter,
    LBankWebSocketError,
)


class FakeConnection:
    def __init__(self, *messages):
        self.messages = asyncio.Queue()
        self.sent = []
        for message in messages:
            self.messages.put_nowait(message)

    async def recv(self):
        return await self.messages.get()

    async def send(self, message):
        self.sent.append(json.loads(message))


def test_server_ping_is_answered_with_same_token():
    async def scenario():
        connection = FakeConnection(json.dumps({"action": "ping", "ping": "server-token"}))
        adapter = LBankWebSocketAdapter(receive_timeout=0.05, pong_timeout=0.05)

        result = await adapter._receive(connection)

        assert result is None
        assert connection.sent == [{"action": "pong", "pong": "server-token"}]

    asyncio.run(scenario())


def test_client_ping_accepts_matching_pong():
    async def scenario():
        connection = FakeConnection()
        adapter = LBankWebSocketAdapter(receive_timeout=0.01, pong_timeout=0.2)

        async def reply_to_ping():
            while not connection.sent:
                await asyncio.sleep(0)
            token = connection.sent[0]["ping"]
            await connection.messages.put(json.dumps({"action": "pong", "pong": token}))

        reply_task = asyncio.create_task(reply_to_ping())
        result = await adapter._receive(connection)
        await reply_task

        assert result is None
        assert connection.sent[0]["action"] == "ping"
        assert isinstance(connection.sent[0]["ping"], str)

    asyncio.run(scenario())


def test_market_data_during_heartbeat_is_not_dropped():
    async def scenario():
        connection = FakeConnection()
        adapter = LBankWebSocketAdapter(receive_timeout=0.01, pong_timeout=0.2)

        async def send_market_data():
            while not connection.sent:
                await asyncio.sleep(0)
            await connection.messages.put(json.dumps({
                "type": "tick",
                "pair": "btc_usdt",
                "tick": {"latest": "68000"},
                "TS": "2026-11-28T01:00:00.000",
            }))

        sender = asyncio.create_task(send_market_data())
        result = await adapter._receive(connection)
        await sender

        assert isinstance(result, str)
        assert json.loads(result)["type"] == "tick"

    asyncio.run(scenario())


def test_missing_pong_raises_clear_heartbeat_error():
    async def scenario():
        connection = FakeConnection()
        adapter = LBankWebSocketAdapter(receive_timeout=0.01, pong_timeout=0.02)

        with pytest.raises(LBankWebSocketError, match="No matching pong"):
            await adapter._receive(connection)

    asyncio.run(scenario())
