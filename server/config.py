"""Load and merge companion configuration."""

from __future__ import annotations

import copy
import os
import shutil
import tempfile
import time
from pathlib import Path
from typing import Any

import yaml

from . import __version__

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = Path(os.environ.get("KPC_DATA_DIR", ROOT / "data"))
CERT_DIR = Path(os.environ.get("KPC_CERT_DIR", ROOT / "certs"))
WEB_DIR = ROOT / "web"
EXAMPLE_CONFIG = ROOT / "config.example.yaml"
PORTABLE_EXAMPLE_CONFIG = ROOT / "config.portable.example.yaml"
LAB_EXAMPLE_CONFIG = ROOT / "config.lab.example.yaml"
RUNTIME_CONFIG = DATA_DIR / "config.yaml"
LAST_KNOWN_GOOD = DATA_DIR / "config.yaml.lkg"

# Env override map: env var -> dotted config path. These values are applied at
# load time only and are never persisted by save_config().
_ENV_OVERRIDES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("KPC_HOST", ("host",)),
    ("KPC_PORT", ("port",)),
    ("KPC_TLS_PORT", ("tls_port",)),
    ("KPC_ADMIN_TOKEN", ("auth", "admin_token")),
    ("KPC_OLLAMA_URL", ("providers", "ollama", "base_url")),
    ("KPC_LLAMA_CPP_URL", ("providers", "llama_cpp", "base_url")),
    ("KPC_LLAMA_CPP_MODEL", ("providers", "llama_cpp", "default_model")),
    ("KPC_DEFAULT_MODEL", ("providers", "ollama", "default_model")),
    ("KPC_MODE", ("deployment", "mode")),
    ("KPC_ALLOW_LOCAL_INFERENCE", ("deployment", "allow_local_inference")),
    ("KPC_VOICE_URL", ("providers", "kayock_voice", "base_url")),
    ("KPC_STT_URL", ("providers", "stt", "base_url")),
    ("KPC_VISION_URL", ("vision", "base_url")),
)

_config_state: dict[str, Any] = {"recovered": False, "source": "ok", "error": ""}

DEFAULTS: dict[str, Any] = {
    "host": "0.0.0.0",
    "port": 7474,
    "tls_port": 7475,
    "public_name": "Kayock Pocket Companion",
    "lan_http": "http://127.0.0.1:7474",
    "lan_https": "https://127.0.0.1:7475",
    # Deployment policy. Missing keys default to the safe remote-only policy so
    # existing lab/Station configs keep their policy after an upgrade. Fresh
    # installs choose standalone (local inference allowed) or lan in Setup.
    "deployment": {
        "mode": "lan",
        "allow_local_inference": False,
        "profile": "legacy",
    },
    "setup": {
        "completed": False,
        "mode": "",
        "wizard_version": "2.2",
    },
    "auth": {
        "admin_token": "",
        "require_token_for_chat": False,
    },
    "samwise_bridge": {
        # Private Bridge -> Pocket control token. The env var overrides this value.
        "token": "",
        "token_env": "KPC_SAMWISE_BRIDGE_TOKEN",
        "tab_ttl_seconds": 12.0,
        "max_text_chars": 2000,
        "message_ttl_seconds": 120.0,
    },
    "providers": {
        # LOOI Ultra: Station runs UI/sessions/memory/reminders only. All inference
        # endpoints must be remote LAN model servers; localhost/Station is rejected.
        "ollama": {
            "base_url": "",
            "default_model": "",
            "skip_models": [],
            "keep_alive": "5m",
            "num_ctx": 2048,
            "max_history_messages": 6,
            "max_context_chars": 6000,
            "keepalive_interval_sec": 240,
            "think": False,
            "num_gpu": 0,
            "num_thread": 6,
            "max_concurrent": 1,
            "max_queue": 2,
            "queue_timeout_sec": 20,
            "connect_timeout_sec": 5,
            "first_token_timeout_sec": 45,
            "stream_inactivity_timeout_sec": 45,
            "total_timeout_sec": 120,
            "require_remote": False,
        },
        "llama_cpp": {
            # OpenAI-compatible llama.cpp server. Generic default is unconfigured.
            "base_url": "",
            "default_model": "",
            "display_name": "",
            "require_remote": False,
            "max_context_chars": 6000,
            "max_history_messages": 6,
            "max_tokens": 260,
            "temperature": 0.6,
            "connect_timeout_sec": 5,
            "first_token_timeout_sec": 45,
            "stream_inactivity_timeout_sec": 45,
            "total_timeout_sec": 120,
            "max_concurrent": 1,
            "max_queue": 2,
            "queue_timeout_sec": 20,
        },
        "als": {"base_url": "", "enabled": False, "token": ""},
        "kayock_voice": {
            # Optional TTS (Kayock Voice or compatible /speak service).
            "base_url": "",
            "fallback_base_url": "",
            "speak_path": "/speak",
            "health_path": "/v2/health",
            "fallback_health_path": "/health",
            "default_voice": "",
            "default_speed": 1.0,
            "app_id": "pocket-companion",
            "voices_url": "",
            "portable_speak_url": "",
            "verify_tls": True,
            "require_remote": False,
        },
        "speech_adapter": {
            # Disabled: no Station speech adapter.
            "base_url": "",
            "enabled": False,
        },
        "stt": {
            # Optional local or LAN speech-to-text endpoint (OpenAI-compatible).
            "base_url": "",
            "transcribe_path": "/v1/audio/transcriptions",
            "health_path": "/health",
            "timeout_sec": 60,
            "token_env": "KPC_STT_WORKER_TOKEN",
            "require_remote": False,
        },
        "samwise_mcp": {
            "base_url": "",
            "enabled": False,
            "bearer_token": "",
            "allow_memory_writes": False,
        },
        "samwise_memory": {"base_url": "", "enabled": False},
        "embeddings": {
            # Optional remote LAN embedding worker for semantic memory recall.
            # Disabled by default; localhost/Station URLs are rejected. Falls back
            # to FTS5 keyword recall when unreachable. No raw input is stored.
            "enabled": False,
            "base_url": "",
            "model": "nomic-embed-text:v1.5",
            "timeout_sec": 12.0,
            "max_docs": 5000,
            "batch_size": 32,
        },
        "qdrant": {
            "base_url": "",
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
    "lab": {
        # Read-only lab readiness. Uses configured Fleet Monitor hosts only.
        "enabled": True,
        "timeout_sec": 4.0,
        "stale_after_seconds": 30.0,
        "busy_cpu_percent": 85.0,
        "busy_gpu_percent": 85.0,
        "busy_memory_percent": 90.0,
        "check_vision_worker": True,
    },
    "vision": {
        # Optional vision/OCR worker. Generic default: disabled until configured.
        # transport: portable_ssh (SSH stdin/stdout worker) or http (optional).
        "enabled": False,
        "transport": "portable_ssh",
        "ssh_host": "",
        "worker_path": "~/pocket-vision-worker.py",
        "base_url": "",
        "max_concurrent": 1,
        "max_queue": 2,
        "queue_timeout_sec": 45,
        "timeout_sec": 165,
        "max_image_bytes": 8388608,
        "observation_ttl_sec": 1800,
    },
    "tools": {
        # Internet lookup is opt-in: browser toggle sends allow_internet=true.
        # Offline mode is intentional and is not a failure.
        "internet_enabled": False,
        "weather_location": "",
        # "imperial" (Fahrenheit, mph, inch) is the default for U.S. profiles.
        "weather_units": "imperial",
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
        "timezone": "",
        "presence_greetings": True,
        "show_subtitles_default": True,
    },
    "cors": {
        # Same-origin only by default. Add explicit origins only if a separate
        # browser app must call Pocket cross-origin; server-side clients such as
        # the Windows Samwise Bridge are not affected by CORS.
        "allow_origins": [],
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
        "save_mic_audio": False,
        "save_camera_frames": False,
        "save_screen_frames": False,
        "save_ocr_text": False,
        "retention_days": 30,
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
    """Create a generic config only when none exists. Never overwrite."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not RUNTIME_CONFIG.exists():
        src = None
        for candidate in (PORTABLE_EXAMPLE_CONFIG, EXAMPLE_CONFIG):
            if candidate.exists():
                src = candidate
                break
        if src:
            RUNTIME_CONFIG.write_text(src.read_text(encoding="utf-8"), encoding="utf-8")
            try:
                os.chmod(RUNTIME_CONFIG, 0o600)
            except OSError:
                pass
        else:
            RUNTIME_CONFIG.write_text(
                yaml.safe_dump(DEFAULTS, sort_keys=False), encoding="utf-8"
            )
    return RUNTIME_CONFIG


def backup_runtime_config(label: str = "backup") -> str:
    """Copy the current config to a timestamped backup before an explicit write."""
    if not RUNTIME_CONFIG.exists():
        return ""
    stamp = time.strftime("%Y%m%d-%H%M%S")
    target = RUNTIME_CONFIG.with_name(f"config.yaml.{label}-{stamp}")
    n = 1
    while target.exists():
        target = RUNTIME_CONFIG.with_name(f"config.yaml.{label}-{stamp}-{n}")
        n += 1
    shutil.copy2(RUNTIME_CONFIG, target)
    try:
        os.chmod(target, 0o600)
    except OSError:
        pass
    return str(target)


def local_inference_allowed(cfg: dict[str, Any] | None) -> bool:
    """Return True only when the operator chose single-machine inference."""
    dep = (cfg or {}).get("deployment") or {}
    val = dep.get("allow_local_inference", False)
    if isinstance(val, str):
        return val.strip().lower() in ("1", "true", "yes", "on")
    return bool(val)


def _parse_file(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if data is None:
        return {}
    if not isinstance(data, dict):
        raise ValueError("config root must be a mapping")
    return data


def _validate_config(cfg: dict[str, Any]) -> None:
    if not isinstance(cfg, dict):
        raise ValueError("config must be a mapping")
    for section in ("providers", "vision", "companion", "auth", "privacy", "lab", "tools"):
        val = cfg.get(section)
        if section in cfg and val is not None and not isinstance(val, dict):
            raise ValueError(f"config.{section} must be a mapping")
    for key in ("port", "tls_port"):
        try:
            port = int(cfg.get(key))
        except (TypeError, ValueError) as exc:
            raise ValueError(f"config.{key} must be an integer") from exc
        if not (1 <= port <= 65535):
            raise ValueError(f"config.{key} out of range")
    providers = cfg.get("providers") if isinstance(cfg.get("providers"), dict) else {}
    for pname in ("ollama", "llama_cpp", "kayock_voice", "stt", "samwise_mcp"):
        p = providers.get(pname)
        if p is not None and not isinstance(p, dict):
            raise ValueError(f"config.providers.{pname} must be a mapping")
    origins = (cfg.get("cors") or {}).get("allow_origins") if isinstance(cfg.get("cors"), dict) else None
    if origins is not None and not isinstance(origins, list):
        raise ValueError("config.cors.allow_origins must be a list")


def config_status() -> dict[str, Any]:
    return dict(_config_state)


def _write_atomic(path: Path, text: str, mode: int | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=str(path.parent))
    tmp = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        if mode is not None:
            os.chmod(tmp, mode)
        os.replace(tmp, path)
        try:
            dir_fd = os.open(str(path.parent), os.O_DIRECTORY)
            try:
                os.fsync(dir_fd)
            finally:
                os.close(dir_fd)
        except OSError:
            pass
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass


def load_file_config() -> dict[str, Any]:
    """Load merged defaults + config file WITHOUT environment overrides.

    Corrupt/invalid files recover from the last-known-good snapshot (or the
    example config) and record a visible notice instead of silently falling
    back to defaults.
    """
    ensure_runtime_config()
    _config_state.update({"recovered": False, "source": "file", "error": ""})
    raw: dict[str, Any] | None = None
    error = ""
    try:
        raw = _parse_file(RUNTIME_CONFIG)
        candidate = _deep_merge(DEFAULTS, raw)
        _validate_config(candidate)
    except Exception as exc:
        error = f"{type(exc).__name__}: {exc}"
        raw = None
    if raw is None:
        # Recover last-known-good snapshot, then example config, then defaults.
        for fallback_path, label in ((LAST_KNOWN_GOOD, "last-known-good"), (EXAMPLE_CONFIG, "example")):
            try:
                if fallback_path.exists():
                    fb = _parse_file(fallback_path)
                    candidate = _deep_merge(DEFAULTS, fb)
                    _validate_config(candidate)
                    raw = fb
                    _config_state.update({"recovered": True, "source": label, "error": error})
                    break
            except Exception:
                continue
        if raw is None:
            raw = {}
            _config_state.update({"recovered": True, "source": "defaults", "error": error})
    cfg = _deep_merge(DEFAULTS, raw)
    if _config_state["source"] == "file" and not LAST_KNOWN_GOOD.exists():
        try:
            _write_atomic(LAST_KNOWN_GOOD, yaml.safe_dump(raw, sort_keys=False), 0o600)
        except OSError:
            pass
    return cfg


def _coerce_env_value(env_name: str, val: str) -> Any:
    if env_name in ("KPC_PORT", "KPC_TLS_PORT"):
        return int(val)
    if env_name == "KPC_ALLOW_LOCAL_INFERENCE":
        return val.strip().lower() in ("1", "true", "yes", "on")
    return val


def load_config() -> dict[str, Any]:
    cfg = load_file_config()
    # Environment overrides for deployment (never persisted by save_config).
    for env_name, keys in _ENV_OVERRIDES:
        val = os.environ.get(env_name)
        if val is None:
            continue
        if env_name == "KPC_ADMIN_TOKEN" and val == "":
            continue
        if not val and env_name != "KPC_ADMIN_TOKEN":
            continue
        target = cfg
        for k in keys[:-1]:
            if not isinstance(target.get(k), dict):
                target[k] = {}
            target = target[k]
        try:
            target[keys[-1]] = _coerce_env_value(env_name, val)
        except ValueError:
            pass
    return cfg


def save_config(cfg: dict[str, Any], *, backup_label: str = "save") -> str:
    """Validate and atomically write config, never persisting env-only values.

    A timestamped backup of the previous config is written first. Returns the
    backup path (empty when there was no previous file).
    """
    ensure_runtime_config()
    backup_path = backup_runtime_config(backup_label)
    to_save = copy.deepcopy(cfg)
    # Strip values that came only from the environment; the config file must
    # not capture environment-only secrets or deployment overrides.
    for env_name, keys in _ENV_OVERRIDES:
        val = os.environ.get(env_name)
        if val is None:
            continue
        try:
            current = load_file_config()
            for k in keys[:-1]:
                current = current.get(k, {}) if isinstance(current, dict) else {}
            file_val = current.get(keys[-1]) if isinstance(current, dict) else None
            target = to_save
            for k in keys[:-1]:
                target = target.get(k, {}) if isinstance(target, dict) else {}
            if isinstance(target, dict):
                if file_val is None:
                    target.pop(keys[-1], None)
                else:
                    target[keys[-1]] = file_val
        except Exception:
            pass
    _validate_config(to_save)
    mode = None
    try:
        mode = RUNTIME_CONFIG.stat().st_mode & 0o777
    except OSError:
        mode = 0o600
    _write_atomic(RUNTIME_CONFIG, yaml.safe_dump(to_save, sort_keys=False), mode)
    try:
        _write_atomic(LAST_KNOWN_GOOD, yaml.safe_dump(to_save, sort_keys=False), 0o600)
    except OSError:
        pass
    return backup_path


def public_config(cfg: dict[str, Any]) -> dict[str, Any]:
    """Safe subset for the browser (no secrets)."""
    auth = cfg.get("auth") or {}
    return {
        "public_name": cfg.get("public_name"),
        "lan_http": cfg.get("lan_http"),
        "lan_https": cfg.get("lan_https"),
        "deployment": {
            "mode": (cfg.get("deployment") or {}).get("mode", "lan"),
            "allow_local_inference": local_inference_allowed(cfg),
            "profile": (cfg.get("deployment") or {}).get("profile", "legacy"),
        },
        "setup": {
            "completed": bool((cfg.get("setup") or {}).get("completed")),
            "mode": (cfg.get("setup") or {}).get("mode", ""),
            "wizard_version": (cfg.get("setup") or {}).get("wizard_version", "2.2"),
        },
        "companion": cfg.get("companion"),
        "animation": cfg.get("animation"),
        "privacy": cfg.get("privacy"),
        "providers": {
            "ollama": {
                "configured": bool(cfg["providers"]["ollama"].get("base_url")),
                "default_model": cfg["providers"]["ollama"].get("default_model"),
                "reachable_probe": "/api/providers/status",
            },
            "llama_cpp": {
                "default_model": (cfg["providers"].get("llama_cpp") or {}).get("default_model"),
                "display_name": (cfg["providers"].get("llama_cpp") or {}).get("display_name"),
                "reachable_probe": "/api/model/status",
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
            "weather_units": "metric" if str((cfg.get("tools") or {}).get("weather_units") or "").lower() == "metric" else "imperial",
        },
        "auth": {
            "admin_required": bool(auth.get("admin_token")),
            "chat_requires_token": bool(auth.get("require_token_for_chat")),
        },
        "samwise_bridge": {
            "configured": bool(
                os.environ.get((cfg.get("samwise_bridge") or {}).get("token_env") or "KPC_SAMWISE_BRIDGE_TOKEN")
                or (cfg.get("samwise_bridge") or {}).get("token")
            ),
            "paired_tab_ttl_seconds": float((cfg.get("samwise_bridge") or {}).get("tab_ttl_seconds") or 12.0),
        },
        "version": __version__,
        "edition": "LOOI Ultra",
        "config_status": config_status(),
        "cors": {
            "same_origin_only": not bool((cfg.get("cors") or {}).get("allow_origins")),
        },
    }
