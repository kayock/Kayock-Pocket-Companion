# Pocket Companion v2.0.1 — stabilization findings ledger

Baseline: published v2.0.0 at `5ccc51763dd9f16aa559ec1cdd13bddf7cd1df53`.
Work branch: `stabilize/v2.0.1` (preview `:7476`). Production `:7475` / live data were not changed by this pass.

Each row maps a review finding to verification evidence, regression coverage, and resolution (or why it does not apply). Behavioral tests are in `tests/test_stabilization_201.py`; existing suites were kept and extended where their old assertions encoded the defect.

## 1. Interaction ownership (app.js, voice.js, ultra.js, server/main.py)

| Finding | Evidence / reproduction | Resolution | Test |
|---|---|---|---|
| New turn could not cancel old response; old stream could still write/speak | `sendMessage` had no turn ownership check; only Stop aborted | Per-turn generation/turn sequence; new turn aborts previous controller; deltas/done/error/speech check `isCurrentTurn`; server tracks per-conversation turn generation and cancels/supersedes old streams; old turn writes no DB turns | `test_stabilization_201.py` (server ownership paths via API), JS suites; app.js logic |
| SSE parsing fragile (only `\n\n`, one `data:` line, unguarded `JSON.parse`) | Existing parser crashed on CRLF/malformed/keepalive blocks | Split CRLF/LF blank lines, collect all `data:` lines, ignore keepalives/bad JSON per frame | app.js checked with `node --check` |
| Quick release during mic permission left an orphan recorder | `LocalSttCapture.startPTT` acquired mic asynchronously with no cancellation token | Start promise guard (double-start), cancel epoch checked after permission; acquired tracks stopped on cancel/failure; 30s max utterance timer | `node --check`, JS suites; physical mic timing not tested |
| Stop did not cancel pending STT / media / audio | `interrupt()` aborted chat and speech only | Stop invalidates turn, aborts STT fetch (`AbortController`), stops LocalSTT/classic capture and releases tracks; resumes configured continuous listen only when not hands-free | source review + `node --check` |
| Hands-free unbounded growing prefix partials and lost final while busy | `_uploadPartial` encoded whole `speechChunks`; `_finishUtterance` returned when final in flight | Partial uploads bounded to last ≤6s window; utterance capped at ~20s; pending final retried after in-flight final; stop aborts in-flight STT and ignores late finals by session id | source review; `node --check` |
| Classic recognizer silent cloud dependency | Classic is browser Web Speech (may be cloud-backed); default is `kayock_local`; explicit Settings choice remains, no silent switch on Local STT success/failure; fallback only when provider `auto` and Classic available | preserved | existing strict tests |

## 2. Camera and information lifecycle (ultra.js, vision.py, memory.py)

| Finding | Evidence / reproduction | Resolution | Test |
|---|---|---|---|
| Camera-off/Stop/hidden tab did not cancel queued/delayed snapshot | `submitGestureCapture` only checked capture before send; late result still rendered/spoke | Gesture epoch + active frozen capture token incremented on camera off/Stop/hidden/discard; checks after blob encode, during busy wait, after upload; late result/speech discarded; pending state cleared | source review; `node --check` |
| Vision queue reports fake state | Old status returned constant queue info | Real `active`/`queued` counters, `max_queue` enforcement (429 `vision_busy`), cached status includes current `queued` | existing vision tests + source |
| SSH child processes leak on timeout/cancel | `_run_ssh` killed without wait/close | Reap helper kills, waits and closes child on timeout/cancel/status timeout | existing + source |
| Upload unbounded before buffering | `await file.read()` read whole upload | Read at most `max_image_bytes+1`, return 413 before analysis | `test_vision_no_save_ocr_memory_off_expiry_and_upload_bound` |
| No-save OCR / memory off ignored | Vision always saved turns and OCR suffix into context | `no_save` flag, `privacy.save_ocr_text` default false, memory-off blocks context/turns; response reports `context_saved`, `ocr_saved`, `memory_enabled` | `test_vision_no_save_ocr_memory_off_expiry_and_upload_bound` |
| Observation context never expires; derived recall stale after correction/forgetting | Plain KV string, no TTL | Timestamped expiring context (`observation_ttl_sec`), expiry deletes key; `update_fact`/`delete_fact` invalidate derived recall (`summarized_count`/cache) | `test_vision...`, existing memory tests |

## 3. Profile and API correctness

| Finding | Evidence / reproduction | Resolution | Test |
|---|---|---|---|
| Profile boundaries inconsistent across history/briefing/vision/facts/reminders | Several endpoints lacked profile filters/checks | History supports `profile_id`; conversation GET/vision analyze/follow-up reject cross-profile; fact update checks profile; reminders ack/snooze/delete check profile; briefing scoped and respects memory-off; diagnostics remains read-only | `test_profile_boundaries_history_vision_reminders_and_facts` |
| Cross-profile thread change not atomic | get-then-create race | `claim_or_validate_conversation` single locked transaction/upsert, raises `ProfileConflict` → 409 | existing + new tests |
| TLS verification not honored in some voice/STT paths | Hard-coded `verify=False`/defaults | `verify_tls` config honored in probe/speak/discover/transcribe/embeddings; preview config keeps false only for its self-signed Portable cert | source + existing provider tests |
| Environment-only secrets persisted via admin config | Admin PUT merged runtime (env-overlaid) config and wrote it | Merge from `load_file_config()`; `save_config` strips env-overridden values; atomic tmp+fsync+replace; validation before write; LKG snapshot; corrupt file recovers LKG/example with visible status, never silent defaults | `test_config_lkg_recovery_env_stripping_and_atomic_validation` |
| Wildcard CORS with unauthenticated admin | `allow_origins=["*"]` | **Compatibility note (external access):** default is now same-origin (`cors.allow_origins: []`). Same-origin browser UI and server-side clients (Windows Bridge, Cardputer) are unaffected. Any separate cross-origin browser origin must be listed explicitly before it can call Pocket; no external client was relying on wildcard in this deployment, and no external access was opened or closed by this change. | config/health status; existing UI same-origin |
| Existing lab permissions/readiness | Requirements: preserve, no unrelated restriction | Lab endpoints unchanged except shared provider probe hardening; no auto-start/stop/move; readiness states remain read-only. No new ACLs added. | existing lab tests |
| Local speech silent Classic switch | Local STT fallback only under explicit `auto`; default `kayock_local` | preserved; no new silent fallback introduced | existing speech tests |

## 4. Server state and routing

| Finding | Evidence / reproduction | Resolution | Test |
|---|---|---|---|
| HTTP `:7474` and HTTPS `:7475` ran independent app processes with separate state | `run.py` and `run_tls.py` each started uvicorn | `run_tls.py` is now a TLS reverse proxy forwarding to the single HTTP app on localhost:7474 (raw TCP tunnel, same URLs, same DB/session/queue/Bridge state). TLS unit now `Requires=` HTTP unit. Preview `:7476` remains one TLS uvicorn process (already single state). | `test_tls_proxy_forwards_to_single_http_app` (real HTTPS proxy + backend shared counter) |
| Capacity limits not matching default provider | Chat limits read Ollama even when Bryce/llama.cpp default | `_chat_limits` uses configured llama.cpp limits when default, else Ollama; status/health report effective values | source + existing queue test |
| Exact provider/model health evidence | llama.cpp health only required HTTP 200 | Requires `/health` 200 and `/v1/models` to include configured default model; per-turn `model`/`selected_model`/host metadata from actual stream | existing model tests + source |
| Sequential health probes / no caching | `gather_status` awaited probes serially | Parallel `asyncio.gather` with timeout-wrapped probes and short caching; voice/STT discovery cached | source + existing provider tests |
| Request deadlines / worker timeout states | Long remote calls could hang; worker timeout misreported | Total deadline, connect/first-token/inactivity timeouts passed to chat; vision timeout/queue timeout explicit states and reaping | existing tests + source |
| Bryce default / no Station inference incl embeddings | `embed_ollama` defaulted to localhost | Default remains `als-bryce-q4km`; embeddings require remote LAN URL and reject localhost; Qdrant/semantic memory disabled/remote-only | existing remote-only tests + source |

## 5. Memory and dialogue

| Finding | Evidence / reproduction | Resolution | Test |
|---|---|---|---|
| Character slicing truncated newest question / system | `system = system[:5000]`; trim truncated turns | Removed system slicing; model-aware `_bound_messages` keeps full system + newest user turn, drops oldest first; `trim_messages_for_latency` never trims newest | `test_context_budget_preserves_system_and_newest...`; updated old trim assertions |
| Summary ranges dropped/unrelated retrieval; unbounded DB reads | Incremental summary reset; `conversation_turns` read all rows | `summarized_count` migration maintains valid ranges; bounded conversation reads (`limit`, `include_errors`); prompt block excludes errors, memory-off and non-relevant filler; relevant facts block bounded | `test_context_budget...` + existing summary/fact tests |
| Transient errors polluted dialogue context | Error turns included in history/prompt | `conversation_turns(include_errors=False)` used for history/prompt/API, `local-error` source excluded | `test_context_budget...` |
| Date/time/timezone missing | No temporal anchor | System prompt includes current date/time/timezone (config `companion.timezone`); reminder parser accepts timezone with DST-aware arithmetic | `test_context_budget...`, `test_reminder_timezone...` |
| Accidental tool activation | Any "weather" mention triggered web lookup | Requires weather/forecast plus question/intent pattern; lookup requires explicit command | source + test note |
| Ambiguous/negated reminders false-confirmed | Bare hour auto-saved; negation saved reminder | Intent classifier (`negated`/`intent`/`ambiguous`); negated replies no reminder; missing/lowercase ambiguous time asks for clear time without saving; bare hours rejected | `test_reminder_timezone_dst_negation_and_ambiguity` |

## 6. Everyday reliability

| Finding | Evidence / reproduction | Resolution | Test |
|---|---|---|---|
| Reminder ack/snooze/delete non-atomic or non-idempotent | Separate read/write; missing delete 404 on repeat; no snooze endpoint | `BEGIN IMMEDIATE` transactions; `claim_due_reminders` atomic claim with retry window (multi-device no duplicates); idempotent ack/delete; transactional snooze with `idempotency_key` creating one new reminder; restart catch-up uses unacked due reminders | `test_reminder_idempotent_ack_snooze_delete_due_and_restart` |
| TZ/DST reminder correctness | Local-time arithmetic | ZoneInfo-aware parsing from `companion.timezone`/`tz`; DST-aware local conversion | `test_reminder_timezone_dst_negation_and_ambiguity` |
| Offline PWA assets incomplete | SW cached only `/`, `/settings`, manifest, icon; failed addAll aborted on any missing asset | SW caches all required CSS/JS shell files individually with `allSettled`, network-first with cache update and cached shell fallback; cache version bumped | `node --check`, source review; offline browser E2E not run |
| Corrupt settings crash/reset silently | `settings.html` parsed JSON unguarded; app returned bare defaults | Both save bounded `.corrupt` copy, remove bad key and rewrite defaults | source review + `node --check` |
| Bridge changed-payload idempotency | Same request_id/client_message_id with different text returned old success | Returns 409 `request_id_conflict` / `client_message_id_conflict`; identical replay still duplicate | `test_samwise_changed_payload_idempotency_conflict` |
| Version/docs/contract drift | README still v1.4.1; Cardputer doc vs server fields; example config mis-indented | Version `2.0.1` in server/web/SW/cache/queries/scripts; README/CHANGELOG updated; Cardputer camelCase + legacy accepted, capabilities durable/merged; config example validated YAML with vision/limits/CORS/timezone blocks un-nested correctly | version tests, YAML check, `test_...` metadata |
| Trivia false matches / ambiguous 20Q | Prefix/substring answers and unsupported "gold" alternate; 20Q forced bool | Whole-word/numeric-exact strict matching, removed unsupported alternate; tri-state `_20q_answer` (yes/no/unknown/ambiguous), compound/negated questions not forced | `test_trivia_and_20q_ambiguous_negated_behavior` |

## 7. Release integrity

| Finding | Evidence / reproduction | Resolution | Test |
|---|---|---|---|
| Deploy/rollback missed files (run.py/run_tls/requirements/example) and added-file handling | Script copied dirs only; rollback could not remove added files | Manifest of every replaced/added file with sha256; per-file backup + `manifest.existed`; atomic tmp+mv copy; post-copy `sha256sum -c`; rollback restores replaced files, removes added files, auto-detects `.deploy-inprogress` after interruption/failure; units/config/certs/DB backup retained, optional `KPC_RESTORE_DATA=1` | `test_deploy_rollback_manifest_failure_and_interrupted_rehearsal` (normal, interrupted abort at 7 files, failure read-only dir) |
| Rehearse failure/interrupted migration | Not covered before | Real subprocess rehearsal with `KPC_ABORT_AFTER` and read-only target; marker/rollback verified | same test |
| Behavioral regressions vs string assertions | Existing mostly source-string tests | Added real API/DB/proxy/deploy subprocess tests in `tests/test_stabilization_201.py`; retained legacy suites | full pytest |
| Mixed HTTP/HTTPS, media, load/outage, physical checks | Need actual run/report | Mixed HTTP/HTTPS proxy test real subprocess; synthetic vision upload tests; chat/provider outage tests existing; load/soak executed via API smoke (see final report). Physical device/speaker checks were **not performed**; no mocks are claimed as physical. | final report |

## Candidate verification (preview `:7476`, 2026-12-22)

- `pytest -q`: **162 passed** (includes the 10 new behavioral tests in `tests/test_stabilization_201.py` plus all existing suites; 5 non-failing deprecation/marker warnings).
- Node suites: 4/4 passed (`js_arcade`, `js_face_eyes_only`, `js_gesture_expressions`, `js_voice_controls`).
- `py_compile` server/run scripts, `bash -n` deploy/rollback, `node --check` app/voice/ultra/sw: OK.
- Deploy/rollback rehearsal (isolated temp trees, real script subprocesses): normal deploy -> `2.0.1` and rollback restores `1.9.0` + removes added files; `KPC_ABORT_AFTER=7` interruption leaves `.deploy-inprogress` and rollback recovers; read-only target copy failure leaves marker and rollback recovers; `data/config.yaml` preserved.
- Mixed HTTP/HTTPS single-state test: real `run_tls.py` proxy forwards HTTPS to one HTTP backend; a POST over HTTP sees the state written by the prior HTTPS request; no second uvicorn app imported.
- Preview service restarted from the stabilization worktree: `active`, v2.0.1, `inference_mode=remote-lan-only`, `state_authority=single-process`, `config_status` clean/not recovered, effective chat limits `1 concurrent / 2 queue`, `/api/model/status` ready with selected `als-bryce-q4km` on Portable; `/` serves v2.0.1 and `/sw.js` cache `kpc-shell-v2.0.1-gestures4`.
- Preview load/soak (health, shell, sw, manifest only; no model generation or paid calls): burst 200 requests @ 20 workers -> 200 OK / 0 errors, 257 rps, p50 82 ms, p95 112 ms, max 129 ms; 8s soak 88 requests -> 88 OK / 0 errors; no recent preview error logs.
- Production `:7475` health checked unchanged at v2.0.0 (`remote-lan-only`); live data/config/certs and published release were not modified; no unrelated services restarted and no machine reboot.
- **Not performed / not claimed:** physical iPhone/Android/Windows/Cardputer mic/camera/speaker checks, real cold reboot, real browser permission-dialog timing, and offline browser E2E for the service worker. Synthetic tests and headless proxy/API checks are not physical-device proof. Production rollout still requires Eric's GO and a prepared production config/env/TLS cutover using the manifest deploy.

## Production cutover record (2026-12-22)

- **Baseline verified:** production `:7475`/`:7474` was healthy on v2.0.0 (`remote-lan-only`), model `als-bryce-q4km` on Portable ready, `chat_runtime.active=0/queued=0`, DB integrity `ok`; baseline counts devices 17, messages 172, facts 5, settings_kv 5, conversations 14, reminders 0, enrollments 1, game_sessions 0, cable_notes 0. Existing config, `kpc-ultra.env`, TLS cert/key hashes were recorded. No Station inference, paid calls, reboots, or unrelated lab/Comic Reader services were touched.
- **Manifest deploy:** `scripts/deploy_looi_ultra.sh` created verified v2.0.0 backup `~/Kayock-Pocket-Companion/backups/looi-ultra-20261222-011533/` (`manifest.files` 167 entries, `manifest.existed` 164, `manifest.sha256` 169 entries, consistent SQLite DB snapshot, config/env, certs, systemd unit backups). Deployed v2.0.1 and installed the TLS unit with `Requires=kayock-pocket-companion.service`. Live config/certs/env hashes remained byte-identical. v2.0.0 remains recoverable from tag `v2.0.0` and this backup.
- **Single-state TLS proxy verified:** HTTP `:7474` (uvicorn app PID) and HTTPS `:7475` (raw TLS proxy PID) both report `state_authority=single-process`, version `2.0.1`, and matching `chat_runtime`; both share one backend and DB. No second uvicorn app was started on production.
- **Production smoke (synthetic profile, removed after test):** voice preview returned valid WAV (82,988 bytes); STT path round-trip healthy via Portable (~94–662 ms); vision status healthy and synthetic red PNG returned `red` with `context_saved=false`/`frame_retained=false`; real Bryce stream replied `POCKET-201-PROD-OK` with `model=selected=als-bryce-q4km`, `provider=llama_cpp`, `host=Portable`; streaming interruption returned `interrupted=true`, stopped in ~1.4s, and `chat_runtime` returned to 0/0; memory remember/correct/forget worked; reminder due/ack idempotency/snooze idempotency/delete idempotency passed; trivia and 20Q start/answer passed; Bridge auth failed 401 without token and returned 200 with configured token; `/api/config` leaked no Bridge secret.
- **Offline PWA browser test (Playwright Chromium, missing from RC1):** on the production app at the secure `http://127.0.0.1:7474/` listener, service worker `kpc-shell-v2.0.1-gestures4` activated and cached all 19 required shell assets (HTML, settings, manifest, CSS, 13 JS files, icon). After `context.setOffline(true)` and reload, the app shell rendered with controls, offline model state, no page errors, and no failed navigation. The HTTPS page in the desktop browser test showed `Model: als-bryce-q4km · Portable`; browsers that do not trust the LAN cert cannot register the HTTPS service worker in the test context (cert trust issue, not an app failure).
- **Data preservation after cleanup:** all pre-existing tables are row-identical to the v2.0.0 backup (conversation pre-existing columns identical; only additive `summarized_count`/`snooze_of` migration columns were added); DB integrity `ok`; counts restored to baseline 17 devices / 172 messages / 5 facts / 5 settings_kv / 14 conversations / 0 reminders.
- **Homepage:** `/opt/foxai-services/homepage/config/services.yaml` updated to v2.0.1 descriptions with backup `.bak-20261222-011820`; primary, v1.4.1 rollback, product and `:7476` preview cards preserved.
- **Publication:** `v2.0.1` tag and GitHub release at https://github.com/kayock/Kayock-Pocket-Companion/releases/tag/v2.0.1; next branch `feature/v2.1` created from the verified release with `docs/ROADMAP_2.1.md` retained; no 2.1 feature work started.
- **Limitations:** physical device checks were completed by Eric on the `v2.0.1-rc1` preview; this production pass verified APIs, real LAN model/voice/STT/vision requests, browser model indicator and offline PWA behavior, but did not repeat hands-on physical speaker/mic/camera checks or a machine reboot.

## Preserved
Bryce default (`als-bryce-q4km` on Portable) and remote-only inference; all voices/faces; game scores/arcade logic; memory DB and migrations (additive columns only); gestures/gesture expressions; Lab Readiness; Samwise Bridge contract (plus 409 conflict on changed payload); existing production data and published release untouched at RC1; production data and settings preserved through cutover.
