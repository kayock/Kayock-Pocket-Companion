#!/usr/bin/env python3
"""Pocket Companion 2.1 local benchmarks (synthetic data, no external calls).

Measures:
  * Indexed FTS5 recall quality (hit@5 / MRR) vs a naive full-phrase LIKE scan
  * Recall latency p50/p95 and prompt-block character budget
  * Digest update latency
  * Optional live HTTP latency for preview (:7476, candidate) and production (:7475, 2.0.1)
Usage: python scripts/benchmark_2_1.py [--http] [--insecure]
"""
from __future__ import annotations

import argparse
import json
import os
import ssl
import statistics
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def pct(values, p):
    if not values:
        return None
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((p / 100.0) * (len(ordered) - 1)))))
    return round(ordered[idx] * 1000.0, 3)


def bench_memory():
    from server import companion as comp
    from server import memory as mem

    tmp = tempfile.mkdtemp(prefix="kpc-bench-")
    mem.DB_PATH = Path(tmp) / "bench.db"
    mem.init_db()

    projects = ["kayak", "greenhouse", "radio", "workbench", "garden", "network", "kitchen", "bicycle", "solar", "printer", "server", "camping"]
    slots = ["garage shelf", "blue toolbox", "attic bin", "mud room", "desk drawer", "patio cabinet", "basement rack", "spare closet"]
    items = ["paddle", "sensor cable", "soldering iron", "battery pack", "seed tray", "patch panel", "pressure gauge", "torque wrench", "solar meter", "spare spool", "router", "lantern"]
    facts = []
    for i in range(180):
        p = projects[i % len(projects)]
        s = slots[(i // len(projects)) % len(slots)]
        it = items[(i * 5) % len(items)]
        facts.append(
            mem.add_fact(
                f"{p} {it} number {i} is stored in the {s} next to label {i}.",
                subject=p,
                device_id="bench",
                profile_id="default" if i % 5 else "other",
            )
        )
    for i in range(500):
        conv = f"conv-{i // 20}"
        role = "user" if i % 2 == 0 else "assistant"
        text = (
            f"Session note {i}: the {projects[i % len(projects)]} project uses {items[(i * 3) % len(items)]} "
            f"and we decided to keep the {slots[i % len(slots)]} clear before the next test."
        )
        mem.add_turn(conv, role, text, device_id="bench", profile_id="default")

    # Labeled queries: each targets a default-profile fact by unique number plus
    # a paraphrase token. Facts at i%5==0 belong to the "other" profile and are
    # intentionally excluded by profile isolation, so pick default-profile facts.
    queries = []
    for k in range(12):
        i = k * 13 + 2
        if i % 5 == 0:
            i += 1
        p = projects[i % len(projects)]
        it = items[(i * 5) % len(items)]
        queries.append((f"where is the {p} {it} label {i}", f"label {i}"))
    # Explicit profile-isolation probes (targets live in the other profile).
    isolation_queries = []
    for i in (80, 145):
        p = projects[i % len(projects)]
        it = items[(i * 5) % len(items)]
        isolation_queries.append((f"where is the {p} {it} label {i}", f"label {i}"))
    for k in range(6):
        i = k * 20 + 5
        queries.append((f"what did we decide about {items[(i * 3) % len(items)]} in session {i}", f"Session note {i}:"))

    hits = 0
    mrr = 0.0
    fts_ms = []
    liked = 0
    for q, marker in queries:
        t0 = time.perf_counter()
        res = mem.recall_search(q, profile_id="default", limit=5)
        fts_ms.append(time.perf_counter() - t0)
        # naive baseline: substring match on the full query string
        like_rows = [f for f in mem.list_facts(limit=1000, profile_id="default") if q.lower() in f["content"].lower()]
        if any(marker in (r["content"] or "") for r in like_rows[:5]):
            liked += 1
        rank = next((idx + 1 for idx, r in enumerate(res) if marker in (r["content"] or "")), None)
        if rank:
            hits += 1
            mrr += 1.0 / rank
    # Profile isolation: queries for "other"-profile facts must return nothing from default.
    isolation_leaks = 0
    for q, marker in isolation_queries:
        res = mem.recall_search(q, profile_id="default", limit=5)
        if any(marker in (r["content"] or "") for r in res):
            isolation_leaks += 1
        res_other = mem.recall_search(q, profile_id="other", limit=5)
        if not any(marker in (r["content"] or "") for r in res_other):
            isolation_leaks += 1

    # Repeat queries for latency distribution (warm cache / prepared statements).
    q = queries[0][0]
    lat = []
    for _ in range(80):
        t0 = time.perf_counter()
        mem.recall_search(q, profile_id="default", limit=5)
        lat.append(time.perf_counter() - t0)

    total_chars = sum(len(f["content"]) for f in mem.list_facts(limit=1000, profile_id="default"))
    block = mem.recall_prompt_block("kayak paddle garage", profile_id="default", limit=5, max_chars=900)
    block2 = mem.recall_prompt_block("kayak paddle garage", profile_id="default", limit=5, max_chars=900)

    digest_ms = []
    for k in range(10):
        t0 = time.perf_counter()
        comp.update_digest(f"conv-{k}")
        digest_ms.append(time.perf_counter() - t0)
    digest = comp.get_digest("conv-0")

    return {
        "seed": {"facts": 180, "messages": 500, "conversations": 25, "queries": len(queries)},
        "recall": {
            "fts_hit_at_5": f"{hits}/{len(queries)}",
            "fts_mrr": round(mrr / len(queries), 3),
            "naive_like_hit_at_5": f"{liked}/{len(queries)}",
            "profile_isolation_probes": len(isolation_queries),
            "profile_isolation_failures": isolation_leaks,
            "fts_ms_p50": pct(fts_ms, 50),
            "fts_ms_p95": pct(fts_ms, 95),
            "warm_fts_ms_p50": pct(lat, 50),
            "warm_fts_ms_p95": pct(lat, 95),
        },
        "context_budget": {
            "all_fact_chars": total_chars,
            "recall_block_chars_run1": len(block),
            "recall_block_chars_run2": len(block2),
            "bounded_max_chars": 900,
        },
        "digest": {
            "update_ms_p50": pct(digest_ms, 50),
            "update_ms_p95": pct(digest_ms, 95),
            "entities": len(digest.get("entities", [])) if digest else 0,
            "source_refs": len(digest.get("source_refs", [])) if digest else 0,
        },
    }


def bench_http(base, n=25, insecure=False):
    ctx = ssl._create_unverified_context() if insecure else None
    out = {}
    for path in ("/api/health", "/api/briefing", "/api/companion/status", "/api/memory/recall?q=test"):
        lat = []
        status = None
        version = None
        for _ in range(n):
            t0 = time.perf_counter()
            try:
                req = urllib.request.Request(base + path, headers={"Accept": "application/json"})
                with urllib.request.urlopen(req, timeout=10, context=ctx) as r:
                    body = r.read()
                    status = r.status
                    if path == "/api/health":
                        try:
                            version = json.loads(body).get("candidate_version") or json.loads(body).get("version")
                        except Exception:
                            pass
                lat.append(time.perf_counter() - t0)
            except Exception as e:
                out[path] = {"error": f"{type(e).__name__}: {e}"}
                break
        else:
            out[path] = {"status": status, "version": version, "p50_ms": pct(lat, 50), "p95_ms": pct(lat, 95)}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--http", action="store_true")
    ap.add_argument("--insecure", action="store_true")
    args = ap.parse_args()
    result = {"memory": bench_memory()}
    if args.http:
        result["http_production_2_0_1"] = bench_http("https://127.0.0.1:7475", insecure=args.insecure)
        result["http_preview_2_1_dev"] = bench_http("https://127.0.0.1:7476", insecure=args.insecure)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
