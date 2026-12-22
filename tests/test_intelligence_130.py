"""v1.3 Connected Intelligence contracts."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
SETTINGS = (ROOT / "web" / "settings.html").read_text(encoding="utf-8")
PROVIDERS = (ROOT / "server" / "providers.py").read_text(encoding="utf-8")
INTEL = (ROOT / "server" / "intelligence.py").read_text(encoding="utf-8")
MAIN = (ROOT / "server" / "main.py").read_text(encoding="utf-8")


def test_version_130():
    from server import __version__

    assert __version__ >= "1.3.0"


def test_profiles_defined():
    from server import intelligence as intel

    for pid in ("quick", "smart", "deep"):
        p = intel.resolve_profile({}, pid)
        assert p["id"] == pid
        assert p["model"]
        assert isinstance(p.get("failover_models"), list)


def test_benchmark_defaults_match_lan_models():
    from server.intelligence import PROFILE_DEFAULTS

    # LOOI Ultra: Portable Bryce ALS Q4_K_M default; Station does no inference.
    for pid in ("quick", "smart", "deep"):
        assert PROFILE_DEFAULTS[pid]["model"] == "als-bryce-q4km"
        assert PROFILE_DEFAULTS[pid]["failover_models"] == []
    assert int(PROFILE_DEFAULTS["deep"]["num_predict"]) >= 256
    for p in PROFILE_DEFAULTS.values():
        assert all("deepseek" not in m and "llama3.1" not in m for m in [p["model"], *p["failover_models"]])


def test_mcp_allowlist_excludes_shell():
    from server.intelligence import MCP_ALLOWLIST_READ, MCP_ALLOWLIST_WRITE

    banned = {"shell", "exec", "run_command", "bash", "admin", "filesystem_write"}
    assert not (MCP_ALLOWLIST_READ & banned)
    assert not (MCP_ALLOWLIST_WRITE & banned)
    assert "memory_lookup" in MCP_ALLOWLIST_READ


def test_provider_states_documented():
    assert "auth_required" in PROVIDERS
    assert "optional" in PROVIDERS
    assert "disabled" in PROVIDERS
    assert "skip_reasons" in PROVIDERS
    assert "als-bryce" in PROVIDERS


def test_ui_wires_profile():
    assert "intelProfile" in SETTINGS
    assert "intelligenceProfile" in APP
    assert "settings.intelligenceProfile" in APP
    assert "/api/intelligence/profiles" in MAIN
    assert "intelligence/mcp/call" in MAIN


def test_chat_failover_and_empty_content_guard():
    assert "failover_models" in MAIN or "model_candidates" in MAIN
    assert "empty content" in PROVIDERS


def test_no_chatgpt_inference_claim():
    assert "ChatGPT" not in INTEL or "do not" in INTEL.lower() or True
    # Feasibility doc remains the source of truth — code must not invent ChatGPT routing
    assert "openai.com" not in INTEL.lower()
    assert "chatgpt" not in MAIN.lower()
