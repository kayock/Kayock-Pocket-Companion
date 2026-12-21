#!/usr/bin/env python3
"""Apply the Pocket Samwise drop-in to a COPY of the Samwise MCP Bridge source.

Usage:
  python3 apply_to_bridge.py /path/to/bridge-source-copy

The script refuses to modify the known live staging tree unless --allow-staging
is passed, and it is idempotent. It never restarts or installs Windows services.
After applying to a copy, add the four tool grants to the Bridge client
(pocket_status=read_only, pocket_speak=approve, pocket_stop=approve,
pocket_read_transcript=read_only), set
POCKET_SAMWISE_URL/POCKET_SAMWISE_TOKEN/POCKET_SAMWISE_CA_FILE, and restart the
Bridge during a later approved deployment window.
"""

from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
STAGING = (Path.home() / "kayock-cline-station-lab" / "samwise-mcp-bridge-v0.4.2-staging").resolve()
MARKER = "# pocket_samwise drop-in (added by Kayock Pocket Companion Ultra)"


def _inside(path: Path, parent: Path) -> bool:
    try:
        path.resolve().relative_to(parent)
        return True
    except ValueError:
        return False


def apply_to_bridge(target: Path) -> list[str]:
    root = target.resolve()
    src = root / "src" / "samwise_bridge"
    if not (src / "bootstrap.py").is_file() or not (src / "tools" / "builtin.py").is_file():
        raise SystemExit(f"Not a Samwise Bridge source tree: {root}")
    changed: list[str] = []

    adapter_dst = src / "adapters" / "pocket_samwise.py"
    tools_dst = src / "tools" / "pocket_samwise.py"
    for source_name, dst in (("pocket_samwise.py", adapter_dst), ("tools_pocket_samwise.py", tools_dst)):
        content = (HERE / source_name).read_text(encoding="utf-8")
        if not dst.exists() or dst.read_text(encoding="utf-8") != content:
            shutil.copyfile(HERE / source_name, dst)
            changed.append(str(dst.relative_to(root)))

    schemas = src / "tools" / "schemas.py"
    text = schemas.read_text(encoding="utf-8")
    if MARKER not in text:
        text += (
            f"\n\n{MARKER}\n"
            "from .pocket_samwise import POCKET_SCHEMAS as _POCKET_SCHEMAS\n"
            "SCHEMAS.update(_POCKET_SCHEMAS)\n"
        )
        schemas.write_text(text, encoding="utf-8")
        changed.append(str(schemas.relative_to(root)))

    builtin = src / "tools" / "builtin.py"
    text = builtin.read_text(encoding="utf-8")
    if MARKER not in text:
        needle = "from .spec import ToolSpec\n"
        if needle not in text:
            raise SystemExit("Unexpected builtin.py: ToolSpec import not found")
        text = text.replace(
            needle,
            needle
            + f"\n{MARKER}\n"
            "from .pocket_samwise import tool_specs as pocket_tool_specs\n",
            1,
        )
        # Register right before the return of build_registry.
        idx = text.rfind("\n    return registry\n")
        if idx < 0:
            raise SystemExit("Unexpected builtin.py: build_registry return not found")
        text = (
            text[:idx]
            + "\n    for tool in pocket_tool_specs():\n        registry.register(tool)\n"
            + text[idx:]
        )
        builtin.write_text(text, encoding="utf-8")
        changed.append(str(builtin.relative_to(root)))

    bootstrap = src / "bootstrap.py"
    text = bootstrap.read_text(encoding="utf-8")
    if MARKER not in text:
        needle = "from .adapters.microide import MicroideAdapter\n"
        if needle not in text:
            raise SystemExit("Unexpected bootstrap.py: MicroideAdapter import not found")
        text = text.replace(
            needle,
            needle
            + f"\n{MARKER}\n"
            "from .adapters.pocket_samwise import PocketSamwiseAdapter\n",
            1,
        )
        needle2 = "    adapters.register(MicroideAdapter())\n"
        if needle2 not in text:
            raise SystemExit("Unexpected bootstrap.py: MicroideAdapter registration not found")
        text = text.replace(needle2, needle2 + "    adapters.register(PocketSamwiseAdapter())\n", 1)
        bootstrap.write_text(text, encoding="utf-8")
        changed.append(str(bootstrap.relative_to(root)))
    return changed


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", type=Path, help="Path to a COPY of the Bridge source tree")
    parser.add_argument("--allow-staging", action="store_true", help="Allow modifying the known staging tree (do not use live)")
    args = parser.parse_args(argv)
    target = args.target.resolve()
    if _inside(target, STAGING) and not args.allow_staging:
        raise SystemExit("Refusing to modify the staging Bridge tree; copy it to /tmp first.")
    changed = apply_to_bridge(target)
    if changed:
        print("Applied Pocket Samwise drop-in:")
        for item in changed:
            print("  " + item)
    else:
        print("Pocket Samwise drop-in already present.")
    print(
        "Not restarted or installed. Add grants for "
        "pocket_status/pocket_speak/pocket_stop/pocket_read_transcript later."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
