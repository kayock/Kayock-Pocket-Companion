#!/usr/bin/env python3
"""Run Kayock Pocket Companion over HTTPS for Safari mic/camera."""
import ssl
from pathlib import Path

import uvicorn

from server.config import CERT_DIR, load_config

if __name__ == "__main__":
    cfg = load_config()
    host = cfg.get("host") or "0.0.0.0"
    port = int(cfg.get("tls_port") or 7475)
    cert = CERT_DIR / "server.crt"
    key = CERT_DIR / "server.key"
    if not cert.exists() or not key.exists():
        raise SystemExit(f"Missing TLS files in {CERT_DIR}")
    print(f"HTTPS listening on https://{host}:{port}")
    uvicorn.run(
        "server.main:app",
        host=host,
        port=port,
        ssl_certfile=str(cert),
        ssl_keyfile=str(key),
        log_level="info",
    )
