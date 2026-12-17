#!/usr/bin/env python3
"""Read-only feasibility probe: Pocket stubs + Samwise MCP bridge contract.

Does NOT:
  - open network connections to ChatGPT
  - use session cookies / scraped tokens
  - enable Pocket samwise_mcp providers
  - start or restart production services

Usage:
  python3 examples/chatgpt_mcp_feasibility_probe.py
  python3 examples/chatgpt_mcp_feasibility_probe.py --bridge /path/to/samwise-mcp-bridge
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

POCKET_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_BRIDGE = Path(
    "/home/kayock/kayock-cline-station-lab/samwise-mcp-bridge-v0.2.6-staging"
)

OFFICIAL_PATHS = {
    "mcp_sampling_spec": "https://modelcontextprotocol.io/specification/2025-11-25/client/sampling",
    "chatgpt_custom_mcp": "https://developers.openai.com/api/docs/guides/custom-mcp-server",
    "secure_mcp_tunnel": "https://developers.openai.com/api/docs/guides/secure-mcp-tunnels",
    "chatgpt_plugins_ui": "https://developers.openai.com/plugins/build/chatgpt-ui",
    "plan_in_other_apps": "https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites",
    "billing_separate": "https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform",
    "sampling_gap_issue": "https://github.com/openai/openai-apps-sdk-examples/issues/172",
}


def _pocket_provider_stubs() -> dict:
    sys.path.insert(0, str(POCKET_ROOT / "server"))
    try:
        from config import DEFAULTS  # type: ignore
    except Exception as exc:  # pragma: no cover
        return {"ok": False, "error": str(exc)}
    providers = DEFAULTS.get("providers") or {}
    mcp = providers.get("samwise_mcp") or {}
    mem = providers.get("samwise_memory") or {}
    return {
        "ok": True,
        "samwise_mcp": {
            "enabled": bool(mcp.get("enabled")),
            "base_url": mcp.get("base_url") or "",
        },
        "samwise_memory": {
            "enabled": bool(mem.get("enabled")),
            "base_url": mem.get("base_url") or "",
        },
        "chat_default": (providers.get("chat") or {}).get("base_url"),
    }


def _scan_bridge(bridge_root: Path) -> dict:
    if not bridge_root.is_dir():
        return {"ok": False, "error": f"bridge path missing: {bridge_root}"}

    pkg = bridge_root / "src" / "samwise_bridge"
    pyproject = bridge_root / "pyproject.toml"
    version = None
    if pyproject.exists():
        for line in pyproject.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith("version"):
                version = line.split("=", 1)[-1].strip().strip("\"'")
                break

    sampling_hits: list[str] = []
    resource_hits: list[str] = []
    if pkg.is_dir():
        for path in pkg.rglob("*.py"):
            text = path.read_text(encoding="utf-8", errors="replace")
            rel = str(path.relative_to(bridge_root))
            if "sampling/createMessage" in text or "CreateMessageRequest" in text:
                sampling_hits.append(rel)
            if "resources/list" in text or "list_resources" in text:
                resource_hits.append(rel)

    tools: list[str] = []
    tool_count_source = "unavailable"
    src = str(bridge_root / "src")
    if src not in sys.path:
        sys.path.insert(0, src)
    try:
        from samwise_bridge.tools.builtin import build_registry  # type: ignore

        registry = build_registry(simulated_services=True)
        tools = sorted(getattr(registry, "_tools", {}).keys())
        tool_count_source = "build_registry(simulated_services=True)"
    except Exception as exc:
        tool_count_source = f"import_failed:{exc}"

    memory_tools = [t for t in tools if t.startswith("memory_")]
    chatgpt_skill_docs = (
        sorted(
            str(p.relative_to(bridge_root))
            for p in (bridge_root / "docs").rglob("chatgpt.md")
            if p.is_file()
        )
        if (bridge_root / "docs").is_dir()
        else []
    )

    return {
        "ok": True,
        "path": str(bridge_root),
        "version": version,
        "tool_count": len(tools),
        "tool_count_source": tool_count_source,
        "memory_tools": memory_tools,
        "sampling_createMessage_in_source": sampling_hits,
        "resources_list_in_source": resource_hits,
        "chatgpt_skill_docs": chatgpt_skill_docs,
        "implements_mcp_sampling": bool(sampling_hits),
        "implements_mcp_resources": bool(resource_hits),
        "note": (
            "Bridge exposes tools/list + tools/call. Memory is tool-backed. "
            "No MCP sampling client capability required of ChatGPT for Option A."
        ),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--bridge", type=Path, default=DEFAULT_BRIDGE)
    ap.add_argument("--json", action="store_true", help="machine-readable output")
    args = ap.parse_args()

    report = {
        "verdict": {
            "chatgpt_as_mcp_client_to_samwise": "feasible_official",
            "pocket_as_host_using_chatgpt_subscription_without_api": "not_self_serve_today",
            "mcp_sampling_via_chatgpt_apps": "not_available_per_open_issue_172",
            "preserve_pocket_and_production": True,
        },
        "pocket": _pocket_provider_stubs(),
        "bridge": _scan_bridge(args.bridge),
        "architecture_options": [
            {
                "id": "A",
                "name": "ChatGPT-hosted + Samwise MCP tools",
                "subscription_inference": True,
                "pocket_as_llm_host": False,
            },
            {
                "id": "B",
                "name": "Pocket + local Ollama (status quo)",
                "subscription_inference": False,
                "pocket_as_llm_host": True,
            },
            {
                "id": "C",
                "name": "Pocket + OpenAI API",
                "subscription_inference": False,
                "api_billed": True,
                "pocket_as_llm_host": True,
            },
            {
                "id": "E",
                "name": "Sign in with ChatGPT (partner apps only)",
                "subscription_inference": "partner_program",
                "pocket_as_llm_host": True,
            },
        ],
        "official_docs": OFFICIAL_PATHS,
        "manual_poc_steps": [
            "With authorized bridge + Secure MCP Tunnel configured by operator,",
            "ChatGPT → Plugins → Add custom MCP server → point at tunnel URL,",
            "New chat: call bridge_health then a read-only memory_* tool,",
            "Do not paste smb_ tokens into chat; do not enable Pocket samwise_mcp yet.",
        ],
    }

    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print("=== Pocket ↔ ChatGPT / Samwise feasibility probe (read-only) ===")
        print(f"Pocket samwise_mcp enabled: {report['pocket'].get('samwise_mcp')}")
        print(f"Pocket samwise_memory enabled: {report['pocket'].get('samwise_memory')}")
        b = report["bridge"]
        if b.get("ok"):
            print(
                f"Bridge {b.get('version')} @ {b.get('path')}: "
                f"{b.get('tool_count')} tools ({b.get('tool_count_source')}), "
                f"memory_tools={b.get('memory_tools')}, "
                f"sampling={b.get('implements_mcp_sampling')}, "
                f"resources={b.get('implements_mcp_resources')}"
            )
            if b.get("chatgpt_skill_docs"):
                print(f"In-repo ChatGPT skill docs: {len(b['chatgpt_skill_docs'])}")
        else:
            print(f"Bridge scan: {b.get('error')}")
        print("Verdict:")
        for k, v in report["verdict"].items():
            print(f"  {k}: {v}")
        print("Recommended near-term: Option A (ChatGPT host + Samwise MCP).")
        print(f"Full report: {POCKET_ROOT / 'docs' / 'FEASIBILITY_CHATGPT_SAMWISE_MCP.md'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
