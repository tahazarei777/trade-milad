"""Start the existing FastAPI app inside the Android process."""

import os
import socket
from hmac import compare_digest
from pathlib import Path


class LocalSession:
    def __init__(self, app, token):
        self.app = app
        self.cookie = b"trade_session=" + token.encode("ascii")

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket"):
            authorized = any(
                compare_digest(cookie.strip(), self.cookie)
                for name, value in scope["headers"]
                if name == b"cookie"
                for cookie in value.split(b";")
            )
            if not authorized:
                if scope["type"] == "websocket":
                    await send({"type": "websocket.close", "code": 1008})
                else:
                    await send({"type": "http.response.start", "status": 403, "headers": []})
                    await send({"type": "http.response.body", "body": b"Forbidden"})
                return
        await self.app(scope, receive, send)


def run(data_dir, port, token, application):
    import certifi
    import trade_web
    import uvicorn

    os.environ["TRADE_DATA_DIR"] = data_dir
    os.environ["TRADE_FRONTEND_DIST"] = str(Path(trade_web.__file__).parent)
    os.environ["SSL_CERT_FILE"] = certifi.where()

    from app.main import app

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        listener.bind(("127.0.0.1", port))
        bound_port = listener.getsockname()[1]

        class AndroidServer(uvicorn.Server):
            async def startup(self, sockets=None):
                await super().startup(sockets=sockets)
                if self.started:
                    application.onBackendStarted(bound_port)

        config = uvicorn.Config(
            LocalSession(app, token),
            host="127.0.0.1",
            port=bound_port,
            lifespan="on",
            proxy_headers=False,
            access_log=False,
        )
        AndroidServer(config).run(sockets=[listener])
