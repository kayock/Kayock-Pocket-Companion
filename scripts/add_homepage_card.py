#!/usr/bin/env python3
"""Update FOXAI Homepage Pocket Companion cards for Ultra v2.1.0.

Default is a dry run (prints the diff, writes nothing).
Use --apply to write the YAML after saving a timestamped backup next to it.
Use --rollback [backup-file] with --apply to restore a previous version.

Ultra becomes the primary Pocket Companion card on :7475. The previous stable
v1.4.1 release is kept as a clearly labelled rollback card so the earlier
version stays recoverable via scripts/rollback_looi_ultra.sh.
"""

from __future__ import annotations

import argparse
import difflib
import os
import re
import shutil
import socket
import sys
import time
from pathlib import Path

DEFAULT_SERVICES = Path(
    os.environ.get("KPC_HOMEPAGE_YAML", "/opt/foxai-services/homepage/config/services.yaml")
)
MARKER = "Kayock Pocket Companion"
ROLLBACK_TITLE = "Pocket Companion v2.0.1 (rollback)"
PREVIEW_TITLE = "Pocket Companion Ultra (Preview)"


def _lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return "127.0.0.1"


def render_cards(lan: str) -> dict[str, str]:
    return {
        "primary": f"""
    - {MARKER}:
        icon: mdi-cellphone-wireless
        href: https://{lan}:7475/
        description: "v2.1.0 Ultra — vision, gestures, voice, memory, Life tools, arcade, co-op. Product /product/"
        siteMonitor: http://{lan}:7474/api/health
""",
        "rollback": f"""
    - {ROLLBACK_TITLE}:
        icon: mdi-history
        href: https://{lan}:7475/
        description: "Previous stable v2.0.1 — recover with scripts/rollback_looi_ultra.sh <backup>"
        siteMonitor: http://{lan}:7474/api/health
""",
        "preview": f"""
    - {PREVIEW_TITLE}:
        icon: mdi-cellphone-wireless
        href: https://{lan}:7476/
        description: "Development preview — retained for testing; not production"
""",
        "family": f"""
    - Pocket Companion (HTTPS):
        icon: mdi-cellphone-wireless
        href: https://{lan}:7475/
        description: "v2.1.0 Ultra living AI companion PWA (Safari / iPhone)"
        siteMonitor: http://{lan}:7474/api/health
""",
    }


def _replace_card(text: str, title: str, block: str, insert_before: str | None = None) -> str:
    pattern = re.compile(r"    - " + re.escape(title) + r":\n(?:        .*\n)+")
    if pattern.search(text):
        return pattern.sub(block.lstrip("\n"), text, count=1)
    if insert_before:
        needle = f"    - {insert_before}:"
        if needle in text:
            return text.replace(needle, block.lstrip("\n") + "\n" + needle, 1)
    return text


def update_text(text: str, lan: str) -> str:
    cards = render_cards(lan)
    # Primary card: refresh existing card or insert at the top of Companions & Voice.
    if re.search(r"    - " + re.escape(MARKER) + r":", text):
        text = _replace_card(text, MARKER, cards["primary"])
    else:
        group = text.find("- Companions & Voice:")
        if group < 0:
            raise SystemExit("Companions & Voice group not found in homepage YAML")
        nl = text.find("\n", group)
        text = text[: nl + 1] + cards["primary"].lstrip("\n") + text[nl + 1 :]

    # Rollback card: insert directly after the primary card, or refresh in place.
    legacy_titles = ["Pocket Companion v1.4.1 (rollback)"]
    if re.search(r"    - " + re.escape(ROLLBACK_TITLE) + r":", text):
        text = _replace_card(text, ROLLBACK_TITLE, cards["rollback"])
    elif any(re.search(r"    - " + re.escape(t) + r":", text) for t in legacy_titles):
        for t in legacy_titles:
            if re.search(r"    - " + re.escape(t) + r":", text):
                text = _replace_card(text, t, cards["rollback"])
                break
    else:
        match = re.search(r"    - " + re.escape(MARKER) + r":\n(?:        .*\n)+", text)
        if match:
            text = text[: match.end()] + cards["rollback"].lstrip("\n") + text[match.end() :]
        else:
            raise SystemExit("Could not place rollback card")

    # Development preview card: keep it available and clearly labelled.
    if re.search(r"    - " + re.escape(PREVIEW_TITLE) + r":", text):
        text = _replace_card(text, PREVIEW_TITLE, cards["preview"])
    else:
        match = re.search(r"    - " + re.escape(ROLLBACK_TITLE) + r":\n(?:        .*\n)+", text)
        if match:
            text = text[: match.end()] + cards["preview"].lstrip("\n") + text[match.end() :]
        else:
            raise SystemExit("Could not place preview card")

    # Family Home card: point to Ultra as well.
    if re.search(r"    - Pocket Companion \(HTTPS\):", text):
        text = _replace_card(text, "Pocket Companion (HTTPS)", cards["family"])

    # Refresh the product and GitHub card descriptions when present.
    text = _replace_card(text, "Pocket Companion Product", f"""
    - Pocket Companion Product:
        icon: mdi-web
        href: https://{lan}:7475/product/
        description: "v2.1.0 Ultra product page (face demo)"
        siteMonitor: http://{lan}:7474/api/health
""") if re.search(r"    - Pocket Companion Product:", text) else text
    text = _replace_card(text, "Pocket Companion GitHub", f"""
    - Pocket Companion GitHub:
        icon: mdi-github
        href: https://github.com/kayock/Kayock-Pocket-Companion
        description: "Source, docs, release v2.1.0"
""") if re.search(r"    - Pocket Companion GitHub:", text) else text

    return text


def backups(yaml_path: Path) -> list[Path]:
    return sorted(yaml_path.parent.glob(yaml_path.name + ".bak-*"))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--yaml", default=str(DEFAULT_SERVICES), help="Path to homepage services.yaml")
    ap.add_argument("--lan", default="", help="Station LAN IP (default: auto-detect)")
    ap.add_argument("--apply", action="store_true", help="Write changes (default: dry run)")
    ap.add_argument("--rollback", nargs="?", const="", default=None, help="Restore newest or given backup")
    ap.add_argument("--list-backups", action="store_true")
    args = ap.parse_args()

    yaml_path = Path(args.yaml)
    if not yaml_path.is_file():
        raise SystemExit(f"Homepage services.yaml not found: {yaml_path}")

    if args.list_backups:
        for b in backups(yaml_path):
            print(b)
        return 0

    if args.rollback is not None:
        target = Path(args.rollback) if args.rollback else (backups(yaml_path) or [None])[-1]
        if not target or not target.is_file():
            raise SystemExit("No homepage backup found to roll back to")
        old = yaml_path.read_text(encoding="utf-8")
        restored = target.read_text(encoding="utf-8")
        print("".join(difflib.unified_diff(old.splitlines(True), restored.splitlines(True), fromfile=str(yaml_path), tofile=str(target))), end="")
        if not args.apply:
            print("\nDry run. Add --apply to restore " + str(target))
            return 0
        safe = yaml_path.with_name(yaml_path.name + ".pre-rollback-" + time.strftime("%Y%m%d-%H%M%S"))
        shutil.copy2(yaml_path, safe)
        tmp = yaml_path.with_name(yaml_path.name + ".tmp")
        tmp.write_text(restored, encoding="utf-8")
        shutil.copystat(yaml_path, tmp)
        os.replace(tmp, yaml_path)
        print(f"Restored {yaml_path} from {target}; safety copy {safe}")
        return 0

    lan = args.lan.strip() or _lan_ip()
    old = yaml_path.read_text(encoding="utf-8")
    new = update_text(old, lan)
    diff = "".join(difflib.unified_diff(old.splitlines(True), new.splitlines(True), fromfile=str(yaml_path), tofile=str(yaml_path)))
    if diff:
        print(diff, end="")
    else:
        print("No homepage changes needed (cards already current).")
        return 0
    if not args.apply:
        print("\nDry run. Add --apply to save a backup and write the update.")
        return 0
    backup = yaml_path.with_name(yaml_path.name + ".bak-" + time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(yaml_path, backup)
    tmp = yaml_path.with_name(yaml_path.name + ".tmp")
    tmp.write_text(new, encoding="utf-8")
    shutil.copystat(yaml_path, tmp)
    os.replace(tmp, yaml_path)
    print(f"Homepage cards updated → {yaml_path} (lan={lan}); backup={backup}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
