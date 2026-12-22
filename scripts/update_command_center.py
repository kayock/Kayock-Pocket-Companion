#!/usr/bin/env python3
"""Update the Kayock Command Center homepage Pocket cards for Ultra v2.1.0.

Makes the existing live Pocket card the v2.1.0 Ultra primary card, updates the
plainly labelled v2.0.1 rollback card, keeps the development preview card and
preserves every unrelated card. Dry run by default; writes a timestamped backup
with --apply; supports --rollback and --list-backups.
"""
from __future__ import annotations

import argparse
import copy
import json
import os
import shutil
import sys
import time
from pathlib import Path

DEFAULT_CONFIG = Path.home() / "Applications" / "Kayock-Command-Center-v1.1.0" / "config.json"
PRIMARY_ID = "pocket-companion"
ROLLBACK_ID = "pocket-companion-v201-rollback"
LEGACY_ROLLBACK_IDS = ("pocket-companion-v141-rollback",)
PREVIEW_ID = "pocket-companion-ultra-preview"
ROLLBACK_NAME = "Pocket Companion v2.0.1 (rollback)"


def _primary_card(lan: str, old: dict | None = None) -> dict:
    card = dict(old or {})
    card.setdefault("id", PRIMARY_ID)
    card.setdefault("category", "AI & Agents")
    card.setdefault("icon", "bot")
    card.setdefault("repo", "https://github.com/kayock/Kayock-Pocket-Companion")
    card.update(
        {
            "name": "Pocket Companion Ultra",
            "host": "Station",
            "url": f"https://{lan}:7475/",
            "health": f"http://{lan}:7474/api/health",
            "description": "v2.1.0 Ultra — Bryce ALS Q4_K_M on Portable, vision, gestures, memory, Life tools, voice and Pocket Arcade. Product /product/",
        }
    )
    return card


def _rollback_card(lan: str, old: dict | None = None) -> dict:
    card = dict(old or {})
    card["id"] = ROLLBACK_ID
    card.setdefault("category", "AI & Agents")
    card.setdefault("host", "Station")
    card.setdefault("icon", "history")
    card.setdefault("repo", "https://github.com/kayock/Kayock-Pocket-Companion")
    card.update(
        {
            "name": ROLLBACK_NAME,
            "url": f"https://{lan}:7475/",
            "description": "Previous stable v2.0.1 — recover with scripts/rollback_looi_ultra.sh <backup>",
            "health": f"http://{lan}:7474/api/health",
        }
    )
    return card


def _preview_card(lan: str) -> dict:
    return {
        "id": PREVIEW_ID,
        "name": "Pocket Companion Ultra (Preview)",
        "category": "AI & Agents",
        "host": "Station",
        "url": f"https://{lan}:7476/",
        "description": "Development preview — retained for testing; not production",
        "icon": "bot",
        "repo": "https://github.com/kayock/Kayock-Pocket-Companion",
    }


def update_config(data: dict, lan: str) -> tuple[dict, list[str]]:
    out = copy.deepcopy(data)
    apps = out.get("apps")
    if not isinstance(apps, list):
        raise ValueError("config has no apps list")
    notes: list[str] = []
    primary_idx = next((i for i, c in enumerate(apps) if isinstance(c, dict) and (c.get("id") == PRIMARY_ID or c.get("name") == "Kayock Pocket Companion")), None)
    if primary_idx is None:
        apps.append(_primary_card(lan))
        primary_idx = len(apps) - 1
        notes.append("added primary card")
    else:
        old = apps[primary_idx]
        new = _primary_card(lan, old)
        if new != old:
            apps[primary_idx] = new
            notes.append("updated primary card to Ultra v2.1.0")
    preview_idx = next((i for i, c in enumerate(apps) if isinstance(c, dict) and (c.get("id") == PREVIEW_ID or c.get("name") == "Pocket Companion Ultra (Preview)")), None)
    if preview_idx is None:
        apps.insert(primary_idx + 1, _preview_card(lan))
        preview_idx = primary_idx + 1
        notes.append("added preview card")
    rollback_idx = next((i for i, c in enumerate(apps) if isinstance(c, dict) and (c.get("id") in (ROLLBACK_ID, *LEGACY_ROLLBACK_IDS) or c.get("name") in (ROLLBACK_NAME, "Pocket Companion v1.4.1 (rollback)"))), None)
    if rollback_idx is None:
        apps.insert(primary_idx + 1, _rollback_card(lan))
        notes.append("added v2.0.1 rollback card")
    else:
        new = _rollback_card(lan, apps[rollback_idx])
        if new != apps[rollback_idx]:
            apps[rollback_idx] = new
            notes.append("refreshed rollback card")
    # Verify the preview card remains untouched and clearly labelled.
    preview = next(c for c in apps if isinstance(c, dict) and c.get("id") == PREVIEW_ID)
    if not preview.get("url", "").endswith(":7476/"):
        preview["url"] = f"https://{lan}:7476/"
        notes.append("restored preview URL")
    return out, notes


def backups(config_path: Path) -> list[Path]:
    return sorted(config_path.parent.glob(config_path.name + ".bak-*"))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--config", default=str(DEFAULT_CONFIG))
    ap.add_argument("--lan", default="10.0.0.202")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--rollback", nargs="?", const="", default=None)
    ap.add_argument("--list-backups", action="store_true")
    args = ap.parse_args()
    path = Path(args.config).expanduser()
    if not path.is_file():
        raise SystemExit(f"command center config not found: {path}")
    if args.list_backups:
        for b in backups(path):
            print(b)
        return 0
    if args.rollback is not None:
        target = Path(args.rollback) if args.rollback else (backups(path) or [None])[-1]
        if not target or not target.is_file():
            raise SystemExit("No command center backup found to roll back to")
        restored = target.read_text(encoding="utf-8")
        print(f"Rollback source: {target}")
        if not args.apply:
            print("Dry run. Add --apply to restore.")
            return 0
        safe = path.with_name(path.name + ".pre-rollback-" + time.strftime("%Y%m%d-%H%M%S"))
        shutil.copy2(path, safe)
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_text(restored, encoding="utf-8")
        shutil.copystat(path, tmp)
        os.replace(tmp, path)
        print(f"Restored {path} from {target}; safety copy {safe}")
        return 0
    before = json.loads(path.read_text(encoding="utf-8"))
    after, notes = update_config(before, args.lan)
    if after == before:
        print("No Command Center homepage changes needed (cards already current).")
        return 0
    print("Changes:", "; ".join(notes) if notes else "card contents updated")
    print(f"Cards before={len(before['apps'])} after={len(after['apps'])}")
    if not args.apply:
        print("Dry run. Add --apply to save a backup and write the update.")
        return 0
    backup = path.with_name(path.name + ".bak-" + time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(path, backup)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(after, indent=2) + "\n", encoding="utf-8")
    shutil.copystat(path, tmp)
    os.replace(tmp, path)
    print(f"Command Center homepage updated -> {path}; backup={backup}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
