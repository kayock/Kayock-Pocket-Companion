#!/usr/bin/env python3
"""Short HTTP soak for preview :7476 (2.1) and production :7475 (2.0.1).

Read-only endpoints only (health/briefing/status/recall); no model calls.
Prints latency percentiles, errors, and preview process RSS delta.
"""
from __future__ import annotations

import argparse
import json
import os
import ssl
import statistics
import time
import urllib.request
from pathlib import Path


def rss_kb(pid: int):
    try:
        with open(f"/proc/{pid}/status", encoding="utf-8") as f:
            for line in f:
                if line.startswith("VmRSS:"):
                    return int(line.split()[1])
    except Exception:
        return None
    return None


def find_pid(port: int):
    target = str(port)
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        try:
            cmd = Path(f"/proc/{entry}/cmdline").read_bytes().replace(b"\x00", b" ").decode("utf-8", "ignore")
            if "uvicorn server.main:app" in cmd and target in cmd.split():
                return int(entry)
        except Exception:
            continue
    return None


def run(base: str, paths, duration_s=12.0, rate=8.0, insecure=True):
    ctx = ssl._create_unverified_context() if insecure else None
    lat = []
    errors = 0
    per_path = {p: [] for p in paths}
    start = time.time()
    next_tick = start
    count = 0
    while time.time() - start < duration_s:
        path = paths[count % len(paths)]
        t0 = time.perf_counter()
        try:
            req = urllib.request.Request(base + path, headers={"Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=10, context=ctx) as r:
                r.read()
                if r.status != 200:
                    errors += 1
        except Exception:
            errors += 1
        dt = time.perf_counter() - t0
        lat.append(dt)
        per_path[path].append(dt)
        count += 1
        next_tick = max(next_tick + 1.0 / rate, time.time())
        sleep = next_tick - time.time()
        if sleep > 0:
            time.sleep(sleep)
    ordered = sorted(lat)

    def pct(p):
        if not ordered:
            return None
        return round(ordered[min(len(ordered) - 1, int(round((p / 100.0) * (len(ordered) - 1))))] * 1000, 3)

    return {
        "requests": count,
        "duration_s": round(time.time() - start, 2),
        "errors": errors,
        "p50_ms": pct(50),
        "p95_ms": pct(95),
        "max_ms": pct(100),
        "per_path_p95_ms": {k: (round(sorted(v)[int(0.95 * (len(v) - 1))] * 1000, 3) if v else None) for k, v in per_path.items()},
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--duration", type=float, default=12.0)
    ap.add_argument("--rate", type=float, default=8.0)
    ap.add_argument("--insecure", action="store_true")
    args = ap.parse_args()
    ctx = ssl._create_unverified_context() if args.insecure else None
    preview_pid = find_pid(7476)
    rss_before = rss_kb(preview_pid) if preview_pid else None
    t0 = time.time()
    preview = run(
        "https://127.0.0.1:7476",
        ["/api/health", "/api/briefing", "/api/companion/status", "/api/memory/recall?q=test", "/api/continuity", "/api/flashcards"],
        args.duration,
        args.rate,
        args.insecure,
    )
    prod = run(
        "https://127.0.0.1:7475",
        ["/api/health", "/api/briefing", "/api/health", "/api/briefing", "/api/health", "/api/briefing"],
        args.duration,
        args.rate,
        args.insecure,
    )
    rss_after = rss_kb(preview_pid) if preview_pid else None
    print(json.dumps({
        "preview_2_1": preview,
        "production_2_0_1": prod,
        "preview_pid": preview_pid,
        "preview_rss_kb_before": rss_before,
        "preview_rss_kb_after": rss_after,
        "preview_rss_delta_kb": (rss_after - rss_before) if (rss_before and rss_after) else None,
        "total_elapsed_s": round(time.time() - t0, 2),
    }, indent=2))


if __name__ == "__main__":
    main()
