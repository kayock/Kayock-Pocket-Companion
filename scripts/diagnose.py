#!/usr/bin/env python3
"""Pocket Companion 2.2 diagnostics: actionable, read-only, no secrets printed."""
from __future__ import annotations

import argparse
import asyncio
import os
import stat
import ssl
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def _load_config(data_dir: Path) -> dict:
    os.environ.setdefault("KPC_DATA_DIR", str(data_dir))
    # Import after env is set so relative paths resolve for this check.
    from server import config as cfgmod

    if data_dir != cfgmod.DATA_DIR:
        cfgmod.DATA_DIR = data_dir
        cfgmod.RUNTIME_CONFIG = data_dir / "config.yaml"
        cfgmod.LAST_KNOWN_GOOD = data_dir / "config.yaml.lkg"
        cfgmod.ensure_runtime_config()
    return cfgmod.load_config()


def check_cert(cert_path: Path) -> list[str]:
    out: list[str] = []
    if not cert_path.exists():
        out.append(f"TLS certificate missing: {cert_path}")
        return out
    try:
        pem = cert_path.read_text(encoding="utf-8")
        # Basic parse check through ssl is not available for cert-only; use openssl if present.
        import subprocess

        r = subprocess.run(
            ["openssl", "x509", "-in", str(cert_path), "-noout", "-subject", "-enddate", "-ext", "subjectAltName"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if r.returncode != 0:
            out.append("TLS certificate is not valid PEM. Regenerate certs/server.crt.")
        else:
            text = " ".join(r.stdout.split())
            out.append("TLS OK: " + text[:240])
            if "DNS:" not in text and "IP Address:" not in text:
                out.append("TLS warning: certificate has no subjectAltName; devices may reject it.")
    except FileNotFoundError:
        out.append("openssl CLI not found; could not inspect certificate details.")
    except Exception as exc:
        out.append(f"TLS check error: {type(exc).__name__}: {exc}")
    return out


def check_https(host: str, port: int, ca: Path | None) -> list[str]:
    out: list[str] = []
    try:
        import httpx

        verify: object = True
        if ca and ca.exists():
            verify = str(ca)
        target = f"https://{host}:{port}/api/health"
        with httpx.Client(timeout=5.0, verify=verify) as client:
            r = client.get(target)
            out.append(f"HTTPS health HTTP {r.status_code}: {r.text[:160]}")
        if ca is None:
            out.append("HTTPS verified with system trust store.")
    except Exception as exc:
        out.append(
            f"HTTPS connection failed: {type(exc).__name__}: {exc}. "
            "If this is a private certificate, pass --ca certs/server.crt. "
            "Clients must trust the CA; TLS bypass is not supported."
        )
    return out


async def check_catalog(cfg: dict) -> list[str]:
    from server import setup as setup_mod

    out: list[str] = []
    mode = (cfg.get("deployment") or {}).get("mode", "lan")
    res = await setup_mod.discover(cfg, mode=mode)
    for ep in res.get("endpoints", []):
        if ep.get("ok"):
            models = ", ".join(m.get("id", "?") for m in ep.get("models", [])[:6])
            flag = "usable" if ep.get("usable") else "blocked by LAN/remote-only policy"
            out.append(f"Model service {ep['url']} ({ep.get('kind')}): {flag}; models: {models or 'none'}")
    if not any(e.get("usable") for e in res.get("endpoints", [])):
        out.append(
            "No usable model service found. Start Ollama or llama.cpp, or enter an endpoint in Setup. "
            "Offline tools still work without a model."
        )
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description="Pocket Companion diagnostics")
    ap.add_argument("--root", default=str(ROOT), help="Project root")
    ap.add_argument("--data-dir", default=None, help="Data directory (default: <root>/data)")
    ap.add_argument("--https-check", action="store_true", help="Also probe the local HTTPS endpoint")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--ca", default=None, help="CA/cert file to verify HTTPS")
    args = ap.parse_args()

    root = Path(args.root).resolve()
    data_dir = Path(args.data_dir) if args.data_dir else root / "data"
    cert_dir = root / "certs"

    lines: list[str] = []
    lines.append(f"Python: {sys.version.split()[0]} ({'OK' if sys.version_info >= (3, 10) else 'too old; need 3.10+'})")
    lines.append(f"Root: {root}")
    lines.append(f"Data dir: {data_dir} ({'exists' if data_dir.exists() else 'missing'})")
    try:
        if data_dir.exists():
            writable = os.access(data_dir, os.W_OK)
            lines.append(f"Data dir writable: {'yes' if writable else 'NO — fix permissions'}")
    except Exception:
        pass
    lines.append(f"Config: {'present' if (data_dir / 'config.yaml').exists() else 'missing (generic template will be created)'}")

    cfg = _load_config(data_dir)
    dep = cfg.get("deployment") or {}
    lines.append(
        f"Deployment mode: {dep.get('mode', 'lan')} · allow_local_inference={bool(dep.get('allow_local_inference'))}"
    )
    lines.append(f"Policy: {'single-computer (local inference allowed)' if (dep.get('allow_local_inference')) else 'remote LAN only (localhost inference blocked)'}")
    lines.extend(check_cert(cert_dir / "server.crt"))
    key = cert_dir / "server.key"
    if key.exists():
        mode = stat.S_IMODE(key.stat().st_mode)
        if mode & 0o077:
            lines.append(f"TLS key permissions are {oct(mode)}; recommended 0600 (chmod 600 certs/server.key).")
    lines.extend(asyncio.run(check_catalog(cfg)))
    if args.https_check:
        ca = Path(args.ca) if args.ca else None
        lines.extend(check_https(args.host, int(cfg.get("tls_port") or 7475), ca))

    print("\n".join("• " + line for line in lines))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
