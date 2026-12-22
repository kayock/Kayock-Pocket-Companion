#!/usr/bin/env python3
"""HTTPS reverse proxy for Kayock Pocket Companion (Safari mic/camera).

The single authoritative app process stays on HTTP (`run.py`, port 7474).
This process terminates TLS on tls_port (7475) and forwards raw TCP to the
HTTP app on localhost, so HTTP and HTTPS share one process, one database,
one session/chat/queue state, and one Bridge state. Existing URLs are
unchanged. No second uvicorn app is started.
"""
from __future__ import annotations

import asyncio
import os
import ssl

from server.config import CERT_DIR, load_config


async def _pipe(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    try:
        while True:
            data = await reader.read(65536)
            if not data:
                break
            writer.write(data)
            await writer.drain()
    except (ConnectionError, asyncio.CancelledError, OSError):
        pass
    finally:
        try:
            writer.close()
        except Exception:
            pass


async def handle(client_reader: asyncio.StreamReader, client_writer: asyncio.StreamWriter) -> None:
    backend_host = os.environ.get("KPC_PROXY_BACKEND_HOST", "127.0.0.1")
    backend_port = int(os.environ.get("KPC_PROXY_BACKEND_PORT", "0") or 0)
    if backend_port <= 0:
        cfg = load_config()
        backend_port = int(cfg.get("port") or 7474)
    try:
        up_reader, up_writer = await asyncio.open_connection(backend_host, backend_port)
    except OSError:
        try:
            client_writer.write(b"HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n")
            await client_writer.drain()
        except Exception:
            pass
        try:
            client_writer.close()
        except Exception:
            pass
        return
    t1 = asyncio.create_task(_pipe(client_reader, up_writer))
    t2 = asyncio.create_task(_pipe(up_reader, client_writer))
    try:
        await asyncio.gather(t1, t2)
    finally:
        for t in (t1, t2):
            if not t.done():
                t.cancel()


async def serve() -> None:
    cfg = load_config()
    host = cfg.get("host") or "0.0.0.0"
    port = int(cfg.get("tls_port") or 7475)
    cert = CERT_DIR / "server.crt"
    key = CERT_DIR / "server.key"
    if not cert.exists() or not key.exists():
        raise SystemExit(f"Missing TLS files in {CERT_DIR}")
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(certfile=str(cert), keyfile=str(key))
    server = await asyncio.start_server(handle, host=host, port=port, ssl=ctx)
    print(f"HTTPS proxy listening on https://{host}:{port} -> http://127.0.0.1:{int(cfg.get('port') or 7474)} (single app state)")
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    try:
        asyncio.run(serve())
    except KeyboardInterrupt:
        pass
