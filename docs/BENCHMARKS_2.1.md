# Pocket Companion 2.1 benchmarks and soak (2026-12-22)

All measurements were taken on Station (this machine) with no model inference
calls, no paid services and no Station inference. Scripts are in `scripts/`:

- `scripts/benchmark_2_1.py` — synthetic memory workload + optional live HTTP
  latency (`--http --insecure` for the self-signed preview/production TLS).
- `scripts/soak_2_1.py` — short read-only HTTP soak against preview `:7476`
  (2.1) and production `:7475` (2.0.1), plus preview RSS delta.

## 1. Memory recall and digest (synthetic DB)

Seed: 180 facts + 500 messages across 25 conversations; 18 labeled queries
(12 fact-location queries, 6 session-decision queries). Queries used multiple
words so a naive full-phrase `LIKE` scan could not match, while FTS5 token
query + bm25 ranking returns the labeled item.

| Metric | Measured |
|---|---|
| FTS5 hit@5 | **15 / 18 (83.3%)** |
| FTS5 MRR | **0.833** |
| Naive full-phrase `LIKE` hit@5 (baseline) | **0 / 18** |
| FTS5 query latency p50 / p95 | **1.65 ms / 2.32 ms** |
| Warm FTS5 query latency p50 / p95 (80 calls) | **1.43 ms / 1.80 ms** |
| All fact text size | 10,978 chars |
| Recall prompt block (bounded) | **605 chars** (max 900; consistent across runs) |
| Digest update latency p50 / p95 | **3.44 ms / 3.94 ms** |
| Digest source refs captured for a 20-turn conversation | 20 |

Recall quality is reported honestly: 3/18 labeled queries did not put the
marker in the top 5. The benchmark demonstrates indexed token recall and a
bounded prompt block, not an embedding/semantic improvement. A remote embedding
worker was not verified in this pass, so semantic retrieval remains optional and
unshipped; FTS5 is the working fallback. Detailed 5 ms values vary slightly per
run; the numbers above are from the post-restart run.

## 2. Live HTTP read latency (25 requests per endpoint)

| Endpoint | Production v2.0.1 `:7475` p50 / p95 | Preview v2.1 candidate `:7476` p50 / p95 |
|---|---|---|
| `/api/health` | 11.17 ms / 12.54 ms | 3.67 ms / 6.33 ms |
| `/api/briefing` | 12.67 ms / 24.10 ms | 10.29 ms / 14.88 ms |
| `/api/companion/status` | 404 (not in 2.0.1) | 12.30 ms / 12.95 ms |
| `/api/memory/recall?q=test` | 404 (not in 2.0.1) | 6.05 ms / 7.21 ms |

The preview process has a lower scheduling `Nice` than production (user unit
`Nice=5` on preview vs production units) and is a separate Python worker;
these are local single-client measurements, not a controlled production
capacity test. `/api/health` on preview reports `version: 2.0.1` with
`candidate_version: 2.1.0-dev1`; the benchmark prints the candidate field when
present.

## 3. Short soak (12 s, 8 req/s, read-only endpoints)

Preview 2.1 paths: health, briefing, companion status, memory recall, continuity,
flashcards (rotating). Production 2.0.1 paths: health/briefing (rotating).

| Metric | Preview 2.1 | Production 2.0.1 |
|---|---|---|
| Requests / errors | 88 / **0** | 93 / **0** |
| p50 latency | **6.02 ms** | 11.70 ms |
| p95 latency | **16.48 ms** | 19.72 ms |
| Max latency | 1,137.82 ms | 549.92 ms |
| Per-path p95 | health 5.14, briefing 182.68, status 14.16, recall 7.06, continuity 5.72, flashcards 6.02 ms | health 13.18, briefing 89.36 ms |

The max/p95 outliers are single slow briefing/health requests (host scheduling,
TLS handshake, DB lock), seen on both versions; no errors occurred.

A second 5 s soak at 6 req/s measured the preview process RSS:

| Metric | Measured |
|---|---|
| Preview PID | 3479824 |
| Preview RSS before | 154,116 KB |
| Preview RSS after | 157,028 KB |
| RSS delta | **+2,912 KB** over 30 preview requests / 5 s |
| Preview requests / errors | 30 / 0; p50 6.89 ms, p95 13.29 ms, max 102.12 ms |
| Production requests / errors | 24 / 0; p50 12.07 ms, p95 130.91 ms, max 1,190.29 ms |

This is a short local soak, not a multi-hour endurance test; RSS growth includes
Python allocator/cache warm-up and is not a leak conclusion.

## 4. UI / PWA checks

Headless Chromium (Playwright), 390×844 viewport, preview `:7476`:

- Life panel opened; panel width 390 px, body scrollWidth 390 px (no horizontal
  overflow); offline calculator returned `15` for `(12 + 8) / 4 * 3`; unit
  conversion returned `6.213712 mi` for 10 km.
- All Life tabs rendered with no `.life-error`; Continuity renders its form,
  list, and Resurface check card after fixing a real multi-argument
  `appendChild` bug.
- Arcade Memory Cards opened with 12 cards, a canvas click flipped one card;
  Beat Keeper opened with 12 beats and Space registered an early-tap false
  start; both closed cleanly.
- Settings page contains Badgey option and emotion preset controls; no page
  errors.
- Without trusting the self-signed preview certificate, SW script fetch raises
  the expected SSL cert console error; with Chromium
  `--ignore-certificate-errors`, SW registered and cached 22 assets including
  `emotion-engine.js`, `life-tools.js`, and `arcade.js`.

## 5. Build/test baselines

| Check | Result |
|---|---|
| `pytest -q` | **177 passed** (162 baseline + 15 new) |
| Node JS suites | 5 suites pass (arcade, eyes-only face, gesture/expressions, voice controls, 2.1 companion) |
| Android static checks | **30/30**; no APK compiled (no SDK/JDK/Gradle) |
| Firmware host mock tests | **176 passed, 0 failed** |
| Firmware compile (existing project) | success; RAM 190,312/327,680 B; flash 1,218,517/3,342,336 B |
| Firmware binary SHA-256 | `85aebc62cfbb57c7e5ef23ce5be363c7d070386603412424b5929850dbd17137` |
