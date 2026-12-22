#!/usr/bin/env python3
"""Evaluate optional semantic recall against the real Portable embedding worker.

Explicit opt-in benchmark: only runs when --base-url points at a remote LAN
embedding endpoint (localhost/Station is rejected by server.memory). No Station
inference, no paid calls. Uses a temporary SQLite DB and synthetic facts.

Usage:
  python scripts/benchmark_semantic_2_1.py --base-url http://10.0.0.45:11434 \
      --model nomic-embed-text:v1.5
"""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

DOCUMENTS = [
    ("The kayak paddle is in the garage shelf next to label 42.", "kayak paddle"),
    ("The greenhouse sensor cable is stored in the blue toolbox.", "greenhouse sensor"),
    ("The radio soldering iron is in the mud room on the workbench.", "soldering iron"),
    ("The seed tray for the garden sits in the patio cabinet.", "seed tray"),
    ("The network patch panel is mounted in the basement rack.", "patch panel"),
    ("The solar meter is kept in the desk drawer in the office.", "solar meter"),
    ("The camping lantern is in the attic bin with spare batteries.", "camping lantern"),
    ("The printer spare spool is in the spare closet.", "spare spool"),
    ("The torque wrench for the bicycle is in the garage shelf.", "torque wrench"),
    ("The kitchen pressure gauge is stored in the blue toolbox.", "pressure gauge"),
]

# Paraphrased queries that share few or no content words with the target fact.
QUERIES = [
    ("Where do I keep the boat oar?", "kayak paddle"),
    ("Where can I find something to melt solder?", "soldering iron"),
    ("Where are the vegetable starters?", "seed tray"),
    ("Where is the internet wiring hub?", "patch panel"),
    ("Where is the device that measures sunlight power?", "solar meter"),
    ("Where is the portable light for sleeping outdoors?", "camping lantern"),
    ("Where is the spare filament holder?", "spare spool"),
    ("Where is the tool for loosening tight bolts on my bike?", "torque wrench"),
    ("Where is the instrument that reads air pressure in the kitchen?", "pressure gauge"),
    ("Which room has the electronics thermometer?", "greenhouse sensor"),
]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base-url", required=True)
    ap.add_argument("--model", default="nomic-embed-text:v1.5")
    args = ap.parse_args()
    from server import memory as mem

    cfg = {
        "providers": {"embeddings": {"enabled": True, "base_url": args.base_url, "model": args.model}}
    }
    # Reject localhost/Station before any call.
    mem._remote_embed_url(args.base_url)

    tmp = tempfile.mkdtemp(prefix="kpc-sem-")
    mem.DB_PATH = Path(tmp) / "sem.db"
    mem.init_db()
    for text, _ in DOCUMENTS:
        mem.add_fact(text, profile_id="default")
    mem.configure_embeddings(cfg)
    t0 = time.perf_counter()
    idx = mem.index_pending_embeddings(cfg, limit=200)
    index_ms = round((time.perf_counter() - t0) * 1000, 1)
    if idx.get("embedded") != len(DOCUMENTS):
        print(json.dumps({"ok": False, "index": idx, "index_ms": index_ms}, indent=2))
        return 1

    fts_hits = sem_hits = 0
    details = []
    sem_lat = []
    for q, marker in QUERIES:
        f = mem.recall_search(q, profile_id="default", limit=5)
        tq = time.perf_counter()
        s = mem.semantic_search(q, cfg=cfg, profile_id="default", limit=5)
        sem_lat.append((time.perf_counter() - tq) * 1000)
        fok = any(marker in (r["content"] or "") for r in f)
        sok = any(marker in (r["content"] or "") for r in s)
        fts_hits += int(fok)
        sem_hits += int(sok)
        details.append({"query": q, "target": marker, "fts_hit": fok, "semantic_hit": sok,
                        "semantic_top": (s[0]["content"] if s else None)})

    # Disabled config must return no semantic results and make no call.
    disabled = {"providers": {"embeddings": {"enabled": False, "base_url": "", "model": ""}}}
    assert mem.semantic_search("boat oar", cfg=disabled) == []
    sem_lat.sort()
    out = {
        "ok": True,
        "embedding_endpoint": args.base_url,
        "model": idx.get("model"),
        "documents": len(DOCUMENTS),
        "index_ms": index_ms,
        "paraphrase_queries": len(QUERIES),
        "fts_hit_at_5": f"{fts_hits}/{len(QUERIES)}",
        "semantic_hit_at_5": f"{sem_hits}/{len(QUERIES)}",
        "semantic_query_ms_p50": round(sem_lat[len(sem_lat) // 2], 1),
        "semantic_query_ms_p95": round(sem_lat[min(len(sem_lat) - 1, int(len(sem_lat) * 0.95))], 1),
        "disabled_fallback_ok": True,
        "details": details,
    }
    print(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
