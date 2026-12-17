#!/usr/bin/env python3
"""Insert / refresh Kayock Pocket Companion cards on FOXAI Homepage."""

from __future__ import annotations

import re
from pathlib import Path

SERVICES = Path("/opt/foxai-services/homepage/config/services.yaml")
MARKER = "Kayock Pocket Companion"

COMPANIONS_CARD = """
    - Kayock Pocket Companion:
        icon: mdi-cellphone-wireless
        href: https://<STATION_LAN>:7475/
        description: "v1.1.9 stable — local-first animated AI companion (PWA). Product page /product/"
        siteMonitor: http://<STATION_LAN>:7474/api/health
"""

FAMILY_CARD = """
    - Pocket Companion (HTTPS):
        icon: mdi-cellphone-wireless
        href: https://<STATION_LAN>:7475/
        description: "v1.1.9 living AI companion PWA (Safari / iPhone)"
        siteMonitor: http://<STATION_LAN>:7474/api/health
"""


def _lan_ip() -> str:
    import socket

    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return "127.0.0.1"


def main() -> None:
    if not SERVICES.is_file():
        raise SystemExit(f"Homepage services.yaml not found: {SERVICES}")
    lan = _lan_ip()
    text = SERVICES.read_text(encoding="utf-8")
    companions = COMPANIONS_CARD.replace("<STATION_LAN>", lan)
    family = FAMILY_CARD.replace("<STATION_LAN>", lan)

    # Refresh Companions & Voice card description/version when present
    if MARKER in text:
        text = re.sub(
            r"    - Kayock Pocket Companion:\n(?:        .*\n)+",
            companions.lstrip("\n"),
            text,
            count=1,
        )
    else:
        needle = "    - Aurora Companion:"
        if needle in text:
            text = text.replace(needle, companions + "\n" + needle, 1)
        else:
            insert_at = text.find("- Companions & Voice:")
            if insert_at < 0:
                raise SystemExit("Companions & Voice group not found")
            nl = text.find("\n", insert_at)
            text = text[: nl + 1] + companions + text[nl + 1 :]

    if "Pocket Companion (HTTPS):" in text:
        text = re.sub(
            r"    - Pocket Companion \(HTTPS\):\n(?:        .*\n)+",
            family.lstrip("\n"),
            text,
            count=1,
        )
    elif "- Family Home:" in text:
        insert_at = text.find("- Family Home:")
        # Insert after House Reset / near end of Family Home — before next top-level group
        drama = text.find("    - Drama Helper:")
        if drama > 0:
            text = text[:drama] + family + "\n" + text[drama:]

    SERVICES.write_text(text, encoding="utf-8")
    print("Homepage cards updated →", SERVICES, "lan=", lan)


if __name__ == "__main__":
    main()
