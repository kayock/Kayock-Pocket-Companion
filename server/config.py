"""Load and merge companion configuration."""

from __future__ import annotations

import copy
import os
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = Path(os.environ.get("KPC_DATA_DIR", ROOT / "data"))
CERT_DIR = Path(os.environ.get("KPC_CERT_DIR", ROOT / "certs"))
WEB_DIR = ROOT / "web"
EXAMPLE_CONFIG = ROOT / "config.example.yaml"
RUNTIME_CONFIG = DATA_DIR / "config.yaml"

DEFAULTS: dict[str, Any] = {
    "host": "0.0.0.0",
    "port": 7474,
    "tls_port": 7475,
    "public_name": "Kayock Pocket Companion",
    "lan_http": "http://127.0.0.1:7474",
    "lan_https": "https://127.0.0.1:7475",
    "auth": {
        "admin_token": "",
        "require_token_for_chat": False,
    },
    "providers": {
        "ollama": {
            "base_url": "http://127.0.0.1:11434",
            "default_model": "qwen2.5:3b",
            "skip_models": ["als-bryce-q4km:latest"],
            "keep_alive": "60m",
            "num_ctx": 2048,
            "max_history_messages": 6,
            "keepalive_interval_sec": 240,
        },
        "llama_cpp": {
            # Station socat forward to kayock-model (inactive until llama-server is up)
            "base_url": "http://127.0.0.1:11436",
        },
        "als": {"base_url": "", "enabled": False, "token": ""},
        "kayock_voice": {
            # Prefer Voice SDK 3.0 (:8776); falls back to production :8766
            "base_url": "http://127.0.0.1:8776",
            "fallback_base_url": "http://127.0.0.1:8766",
            "speak_path": "/speak",
            "health_path": "/api/health",
            "fallback_health_path": "/health",
            "default_voice": "am_onyx",
            "default_speed": 1.0,
            "app_id": "pocket-companion",
        },
        "speech_adapter": {
            # Retired on Station: :8768 is Kayock Writer, not a speech adapter
            "base_url": "",
            "enabled": False,
        },
        "stt": {
            "base_url": "http://127.0.0.1:8776",
            "transcribe_path": "/api/v1/stt",
            "timeout_sec": 120,
        },
        "samwise_mcp": {
            "base_url": "",
            "enabled": False,
            "bearer_token": "",
            "allow_memory_writes": False,
        },
        "samwise_memory": {"base_url": "", "enabled": False},
        "qdrant": {
            "base_url": "http://127.0.0.1:6333",
            "enabled": False,
            "collection": "pocket_companion_memory",
            "inject_on_chat": True,
            "vector_size": 768,
        },
    },
    "intelligence": {
        "profile": "smart",
        "profiles": {},
    },
    "vision": {
        # Portable is the lab baseline. Calls go over the existing SSH key
        # (stdin/stdout); no new network port is opened on Station or Portable.
        "enabled": True,
        "transport": "portable_ssh",
        "ssh_host": "kayock@10.0.0.45",
        "worker_path": "~/pocket-vision-worker.py",
        "max_concurrent": 1,
        "queue_timeout_sec": 45,
        "timeout_sec": 165,
        "max_image_bytes": 8388608,
    },
    "tools": {
        # Internet lookup is opt-in: browser toggle sends allow_internet=true.
        "internet_enabled": False,
        "weather_location": "",
    },
    "companion": {
        "name": "Pocket",
        "personality": "warm, curious, concise, playful without being childish",
        "device_sync": True,
        "morning_briefing_hour": 7,
        "spontaneous_greetings": True,
        "spontaneous_minutes": 8,
        "quiet_hours_start": 22,
        "quiet_hours_end": 7,
        "wake_phrase": "Hey Samwise",
        "location": "",
        "presence_greetings": True,
        "show_subtitles_default": True,
    },
    "animation": {
        "default_quality": "high",
        "default_brightness": 0.85,
        "burn_in_shift_px": 6,
        "burn_in_interval_sec": 120,
    },
    "privacy": {
        "camera_local_only": True,
        "face_recognition_default": False,
        "continuous_listen_default": False,
    },
}


def _deep_merge(base: dict[str, Any], overlay: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(base)
    for key, value in (overlay or {}).items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = _deep_merge(out[key], value)
        else:
            out[key] = value
    return out


def ensure_runtime_config() -> Path:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not RUNTIME_CONFIG.exists():
        src = EXAMPLE_CONFIG if EXAMPLE_CONFIG.exists() else None
        if src:
            RUNTIME_CONFIG.write_text(src.read_text(encoding="utf-8"), encoding="utf-8")
        else:
            RUNTIME_CONFIG.write_text(
                yaml.safe_dump(DEFAULTS, sort_keys=False), encoding="utf-8"
            )
    return RUNTIME_CONFIG


def load_config() -> dict[str, Any]:
    ensure_runtime_config()
    raw: dict[str, Any] = {}
    try:
        raw = yaml.safe_load(RUNTIME_CONFIG.read_text(encoding="utf-8")) or {}
    except Exception:
        raw = {}
    cfg = _deep_merge(DEFAULTS, raw)
    # Environment overrides for deployment
    if os.environ.get("KPC_HOST"):
        cfg["host"] = os.environ["KPC_HOST"]
    if os.environ.get("KPC_PORT"):
        cfg["port"] = int(os.environ["KPC_PORT"])
    if os.environ.get("KPC_TLS_PORT"):
        cfg["tls_port"] = int(os.environ["KPC_TLS_PORT"])
    if os.environ.get("KPC_ADMIN_TOKEN") is not None:
        cfg["auth"]["admin_token"] = os.environ["KPC_ADMIN_TOKEN"]
    if os.environ.get("KPC_OLLAMA_URL"):
        cfg["providers"]["ollama"]["base_url"] = os.environ["KPC_OLLAMA_URL"]
    if os.environ.get("KPC_VOICE_URL"):
        cfg["providers"]["kayock_voice"]["base_url"] = os.environ["KPC_VOICE_URL"]
    return cfg


def save_config(cfg: dict[str, Any]) -> None:
    ensure_runtime_config()
    RUNTIME_CONFIG.write_text(yaml.safe_dump(cfg, sort_keys=False), encoding="utf-8")


def public_config(cfg: dict[str, Any]) -> dict[str, Any]:
    """Safe subset for the browser (no secrets)."""
    auth = cfg.get("auth") or {}
    return {
        "public_name": cfg.get("public_name"),
        "lan_http": cfg.get("lan_http"),
        "lan_https": cfg.get("lan_https"),
        "companion": cfg.get("companion"),
        "animation": cfg.get("animation"),
        "privacy": cfg.get("privacy"),
        "providers": {
            "ollama": {
                "default_model": cfg["providers"]["ollama"].get("default_model"),
                "reachable_probe": "/api/providers/status",
            },
            "kayock_voice": {
                "default_voice": cfg["providers"]["kayock_voice"].get("default_voice"),
            },
            "als": {"enabled": bool(cfg["providers"]["als"].get("enabled"))},
            "samwise_mcp": {
                "enabled": bool(cfg["providers"]["samwise_mcp"].get("enabled"))
            },
            "samwise_memory": {
                "enabled": bool(cfg["providers"]["samwise_memory"].get("enabled"))
            },
        },
        "vision": {
            "enabled": bool((cfg.get("vision") or {}).get("enabled", True)),
            "max_concurrent": int((cfg.get("vision") or {}).get("max_concurrent") or 1),
        },
        "tools": {
            "internet_enabled": bool((cfg.get("tools") or {}).get("internet_enabled")),
            "weather_location": (cfg.get("tools") or {}).get("weather_location") or "",
        },
        "auth": {
            "admin_required": bool(auth.get("admin_token")),
            "chat_requires_token": bool(auth.get("require_token_for_chat")),
        },
        "version": "1.1.4",
        "edition": "Responsiveness",
    }
