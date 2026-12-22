#!/usr/bin/env python3
"""Prepare an approved LOOI Ultra production config/env transition (dry-run by default).

Reads an existing Pocket config, preserves its host/ports/public name, admin
token and all unrelated settings, and updates only the documented Ultra
remote-LAN provider fields, Bridge env reference, vision and public LAN URLs.
Optionally stages a CA-signed TLS cert/key pair into a target cert directory
with backups, and writes a mode-600 env file with the required tokens.

No secret values are ever printed. Live files are not touched unless --write
is passed on copies/roots chosen by the operator.
"""

from __future__ import annotations

import argparse
import os
import shutil
import time
from pathlib import Path

import yaml


def read_env_file(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.is_file():
        return out
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[7:].strip()
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def build_config(cfg: dict, lan: str) -> dict:
    cfg = dict(cfg or {})
    cfg["lan_http"] = f"http://{lan}:7474"
    cfg["lan_https"] = f"https://{lan}:7475"
    providers = dict(cfg.get("providers") or {})
    ollama = dict(providers.get("ollama") or {})
    ollama.update(
        {
            "base_url": "http://10.0.0.45:11434",
            "default_model": "qwen3.5:4b",
            "require_remote": True,
            "num_gpu": 0,
            "num_thread": 6,
            "num_ctx": 2048,
            "max_history_messages": 6,
            "max_context_chars": 6000,
            "keep_alive": "5m",
            "keepalive_interval_sec": 240,
            "max_concurrent": 1,
            "max_queue": 2,
            "queue_timeout_sec": 20,
            "total_timeout_sec": 120,
        }
    )
    providers["ollama"] = ollama
    # Default conversation model: Portable Bryce ALS Q4_K_M via existing
    # llama.cpp service (:11435, OpenAI-compatible /v1/chat/completions).
    providers["llama_cpp"] = {
        "base_url": "http://10.0.0.45:11435",
        "default_model": "als-bryce-q4km",
        "display_name": "Bryce ALS Q4_K_M",
        "require_remote": True,
        "max_context_chars": 6000,
        "max_history_messages": 6,
        "max_tokens": 260,
        "temperature": 0.6,
        "connect_timeout_sec": 5,
        "first_token_timeout_sec": 45,
        "stream_inactivity_timeout_sec": 45,
        "total_timeout_sec": 120,
    }
    providers["kayock_voice"] = {
        "base_url": "https://10.0.0.45:8766",
        "fallback_base_url": "",
        "speak_path": "/speak",
        "health_path": "/v2/health",
        "fallback_health_path": "/health",
        "default_voice": "am_onyx",
        "default_speed": 1.0,
        "app_id": "pocket-companion",
        "voices_url": "http://10.0.0.45:8768/v1/voices",
        "portable_speak_url": "https://10.0.0.45:8766/speak",
        "verify_tls": False,
    }
    providers["stt"] = {
        "base_url": "http://10.0.0.45:8780",
        "transcribe_path": "/v1/audio/transcriptions",
        "health_path": "/health",
        "timeout_sec": 60,
        "token_env": "KPC_STT_WORKER_TOKEN",
    }
    cfg["providers"] = providers
    cfg["vision"] = {
        "enabled": True,
        "transport": "portable_ssh",
        "ssh_host": "kayock@10.0.0.45",
        "worker_path": "~/pocket-vision-worker.py",
        "max_concurrent": 1,
        "queue_timeout_sec": 45,
        "timeout_sec": 165,
        "max_image_bytes": 8388608,
    }
    bridge = dict(cfg.get("samwise_bridge") or {})
    bridge.update({"token_env": "KPC_SAMWISE_BRIDGE_TOKEN", "tab_ttl_seconds": 12.0})
    cfg["samwise_bridge"] = bridge
    return cfg


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root", required=True, help="Target tree containing data/ and certs/ (fixture or approved live)")
    ap.add_argument("--lan", default="10.0.0.202", help="Station LAN IP for lan_http/lan_https")
    ap.add_argument("--env-out", default="", help="Path for prepared mode-600 env file (default: <root>/data/kpc-ultra.env)")
    ap.add_argument("--from-env", action="append", default=[], help="Existing env file to read tokens from (repeatable)")
    ap.add_argument("--stt-token", default="", help="STT worker token (prefer --from-env; never logged)")
    ap.add_argument("--bridge-token", default="", help="Samwise Bridge token (prefer --bridge-token-file; never logged)")
    ap.add_argument("--bridge-token-file", default="", help="File containing the approved Bridge token")
    ap.add_argument("--bridge-url", default="https://10.0.0.202:7475", help="Bridge target Pocket URL to record")
    ap.add_argument("--ca-cert", default="", help="Optional CA-signed fullchain cert to stage")
    ap.add_argument("--key", default="", help="Optional private key to stage with --ca-cert")
    ap.add_argument("--ca-bundle", default="", help="Optional CA bundle to stage as certs/father-fox-lan-ca.crt")
    ap.add_argument("--write", action="store_true", help="Write changes (default: dry run)")
    args = ap.parse_args()

    root = Path(args.root).expanduser()
    data_dir = root / "data"
    cert_dir = root / "certs"
    cfg_path = data_dir / "config.yaml"
    if not cfg_path.is_file():
        raise SystemExit(f"config not found: {cfg_path}")
    cfg = yaml.safe_load(cfg_path.read_text(encoding="utf-8")) or {}
    new_cfg = build_config(cfg, args.lan)
    # Safety invariant: existing admin token and unrelated keys stay byte-identical.
    assert (cfg.get("auth") or {}).get("admin_token") == (new_cfg.get("auth") or {}).get("admin_token")
    assert cfg.get("host") == new_cfg.get("host") and cfg.get("tls_port") == new_cfg.get("tls_port")

    env: dict[str, str] = {}
    for ef in args.from_env:
        env.update(read_env_file(Path(ef).expanduser()))
    stt = args.stt_token or env.get("KPC_STT_WORKER_TOKEN", "")
    bridge = args.bridge_token or env.get("KPC_SAMWISE_BRIDGE_TOKEN", "")
    if args.bridge_token_file:
        p = Path(args.bridge_token_file).expanduser()
        if p.is_file():
            bridge = p.read_text(encoding="utf-8").strip()
    # systemd EnvironmentFile expects plain KEY=VALUE lines. Lines prefixed
    # with "export " are ignored by systemd, so do not write them here.
    lines = [f"KPC_DATA_DIR={data_dir}"]
    if stt:
        lines.append(f"KPC_STT_WORKER_TOKEN={stt}")
    if bridge:
        lines.append(f"KPC_SAMWISE_BRIDGE_TOKEN={bridge}")
    lines.append(f"KPC_BRIDGE_POCKET_URL={args.bridge_url}")
    env_text = "\n".join(lines) + "\n"
    env_out = Path(args.env_out).expanduser() if args.env_out else data_dir / "kpc-ultra.env"

    planned = [
        f"config: {cfg_path}",
        f"  lan_http={new_cfg['lan_http']} lan_https={new_cfg['lan_https']}",
        f"  ollama={new_cfg['providers']['ollama']['base_url']} override_model={new_cfg['providers']['ollama']['default_model']} require_remote={new_cfg['providers']['ollama']['require_remote']}",
        f"  default_chat={new_cfg['providers']['llama_cpp']['base_url']} model={new_cfg['providers']['llama_cpp']['default_model']}",
        f"  voice={new_cfg['providers']['kayock_voice']['base_url']} stt={new_cfg['providers']['stt']['base_url']}",
        f"  vision ssh={new_cfg['vision']['ssh_host']} worker={new_cfg['vision']['worker_path']}",
        f"  samwise_bridge token_env={new_cfg['samwise_bridge']['token_env']} bridge_url={args.bridge_url}",
        f"  admin_token preserved={bool((cfg.get('auth') or {}).get('admin_token'))}",
        f"env: {env_out} (mode 600; stt_token={'set' if stt else 'MISSING'}, bridge_token={'set' if bridge else 'MISSING'})",
    ]
    staged: list[tuple[Path, Path]] = []
    if args.ca_cert and args.key:
        staged.append((Path(args.ca_cert).expanduser(), cert_dir / "server.crt"))
        staged.append((Path(args.key).expanduser(), cert_dir / "server.key"))
        planned.append(f"tls: stage CA-signed cert/key into {cert_dir} (with backups)")
    if args.ca_bundle:
        staged.append((Path(args.ca_bundle).expanduser(), cert_dir / "father-fox-lan-ca.crt"))
        planned.append(f"tls: stage CA bundle into {cert_dir / 'father-fox-lan-ca.crt'}")
    for a, b in staged:
        if not a.is_file():
            raise SystemExit(f"missing staged file: {a}")

    print("\n".join(planned))
    if not args.write:
        print("Dry run. Add --write to apply to the chosen root.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    shutil.copy2(cfg_path, cfg_path.with_name(cfg_path.name + ".bak-" + stamp))
    tmp = cfg_path.with_name(cfg_path.name + ".tmp")
    tmp.write_text(yaml.safe_dump(new_cfg, sort_keys=False), encoding="utf-8")
    shutil.copystat(cfg_path, tmp)
    os.replace(tmp, cfg_path)

    env_out.parent.mkdir(parents=True, exist_ok=True)
    if env_out.is_file():
        shutil.copy2(env_out, env_out.with_name(env_out.name + ".bak-" + stamp))
    env_out.write_text(env_text, encoding="utf-8")
    os.chmod(env_out, 0o600)

    for src, dst in staged:
        dst.parent.mkdir(parents=True, exist_ok=True)
        if dst.exists():
            shutil.copy2(dst, dst.with_name(dst.name + ".bak-" + stamp))
        shutil.copy2(src, dst)
        if dst.suffix == ".key":
            os.chmod(dst, 0o600)
    print("Written.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
