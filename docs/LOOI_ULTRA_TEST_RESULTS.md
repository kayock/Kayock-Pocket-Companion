# LOOI Ultra v2.0.0 — Tests & Results

All tests below ran in the isolated worktree `~/Kayock-Pocket-Companion-ultra`
(or against its lab server on `http://127.0.0.1:7574` with `KPC_DATA_DIR=/tmp/kpc-ultra-lab`).
The live v1.4.1 service on :7474/:7475 was not changed.

Legend: **Mock/unit** = fake provider; **Real service** = real Station/Portable services on LAN; **Real device** = physical browser/phone test (not run here).

## Automated suite (unit + contract, mocks where noted)

Command:
```bash
cd ~/Kayock-Pocket-Companion-ultra
KPC_DATA_DIR=/tmp/kpc-pytest-data /home/kayock/Kayock-Pocket-Companion/.venv/bin/python -m pytest -q
```
Result: **89 passed** (2026-12-21, after the network-only LAN routing fix). Includes `tests/test_looi_ultra_200.py` (26 tests) and all preserved v1.x suites (version/cache assertions updated to 2.0.0).
The two v1.4.1 live-STT tests in `tests/test_speech_repair_141.py` hit the live :7474 service and passed as part of the suite.

New tests cover:
- network-only routing guards (localhost/Station chat, TTS, STT URLs rejected before network I/O)
- bounded prompt budget, relevant saved-fact block, and queue-limit `LAN chat busy`
- remote chat outage returning clear `LAN model unavailable` with no Station fallback
- presence of preserved PTT/PCM-WAV/warmup paths and selected-voice persistence
- hands-free session, stop control, barge-in hooks
- camera/screen privacy contracts (picker, stop, track-ended stop, no instruction execution)
- memory provenance, correction, forget, off-switch, profile isolation
- 80-turn conversation keeping an early detail in prompt context
- device/profile message isolation
- reminder parsing, due retry window, ack
- trivia completion (5 rounds), riddle flow, 20 questions yes/no
- internet-off weather/lookup behavior
- API: remember/correct/forget/off, reminder saved + due + ack, conversation profile 409, vision 503 while chat works (vision provider mocked down), quiet-hours check-in

JS syntax: `node --check web/js/ultra.js web/js/voice.js web/js/app.js web/js/latency.js` → OK.

## Real-service lab checks (not mocks)

Lab server: worktree v2.0.0 on `127.0.0.1:7574`, temp data DB, Port 7574 is loopback only.

| Check | Exact command / input | Observed result |
|-------|-----------------------|-----------------|
| Health + assets | `GET /api/health`, `GET /`, `GET /js/ultra.js` | `{"status":"ok","version":"2.0.0"}`, `ultra.js?v=2.0.0` present |
| Vision status | `GET /api/vision/status` | `ok:true`, `vision_ok:true`, `ocr_ok:true`, tesseract 5.5.0, model `qwen3-vl-8b`, state healthy |
| Vision + label (generated sharp label image “USB-C CABLE / 2m 100W”) | `POST /api/vision/analyze` multipart PNG, mode=label | `answer:"USB-C CABLE\n2m 100W"`, `ocr_text:"USB-C CABLE\n2m 100W"`, `blurry:false`, `uncertain:false`, `ms_ocr:115`, `ms_vision:51995`, `total_ms:52716`, `frame_retained:false` |
| Blurry detection | Portable worker `_quality()` on fresh vs Gaussian-blurred label | sharp `blur_score=2136.6, blurry:false`; blurred `blur_score=1.1, blurry:true` (full blurry vision call not run; prompt instructs the model to say it is blurry) |
| Follow-up on same object | `POST /api/vision/ask` “What text was on the label?” for `lab-vision-1` | `source:"local-llm"`, reply: “USB-C cable … label says 2 meters long and 100 W” |
| STT from TTS WAV | `POST /api/speak` onyx → ffmpeg 16 kHz mono → `POST /api/stt` | 200, text “Hello Samwise, this is the Station Microphone Acceptance T-Saint.”, worker `portable-worker`, model `base.en`, upstream 680 ms (vocab correction turned “Test” into “T-Saint”; see notes) |
| Real Station mic hardware | `arecord -d 3 -f S16_LE -r 16000 -c 1` | 48,000 frames captured, peak 1438, RMS 326.5 (mic hardware works). Browser hold transcription still manual. |
| Chat streaming | `POST /api/chat` stream=true | SSE `start` → 3 `delta` → `done` with `source:"local-llm"`, `reply:"Hi there!"` |
| Long-session early detail (real LLM, Quick/qwen2.5:3b) | 4 turns in `lab-long-3`: codeword `blue-heron-42`, Saturn fact, ocean fact, “What was the secret codeword…?” | Turn 4 reply: “The secret codeword you gave me earlier is blue-heron-42.” (fixed a bug where the current user message was missing from the prompt; regression covered by unit context test) |
| Reminder via chat | “remind me in 2 minutes to check the test reminder” | `Reminder saved for Mon 09:12: check the test reminder`, persisted row returned with id/due_at |
| Reminder fire + ack | Create 1 s reminder → `GET /api/reminders/due` → `POST /ack` | due list returned reminder; ack set `acked_at`/`fired_at` |
| Internet off chat | “What is the weather in Denver?” with `internet_enabled:false` | `source:"local"`, label “Internet lookup off (local)”, no web call |
| Game API | start trivia → answer wrong | prompt returned; result “Not quite — the answer is 1969.” + next prompt + score |
| Vision cap | code review + `vision.max_concurrent=1` semaphore; worker checks GPU traffic light :8791 | cap enforced in `server/vision.py`; worker skips RED non-vision GPU jobs (`gpu_busy`) |
| Check-in quiet hours | unit: quiet 0–24 → offer null; quiet 0–0 → offer present + dismissible | passed |
| Offline LAN core | Weather/lookup fail with local message; chat/STT/TTS are all 127.0.0.1/LAN services | verified via internet-off calls (actual internet cable pull not performed) |

## Repeatable acceptance probe

Command:
```bash
/home/kayock/Kayock-Pocket-Companion/.venv/bin/python scripts/ultra_acceptance.py \
  --base http://127.0.0.1:7574 --vision --stt
```
Result: **10/10 PASS** (2026-12-21): health v2.0.0; assets; memory provenance/edit/forget/off; reminder fires+ack; 5-round trivia completes; internet opt-in off; check-in field; vision status healthy; real Portable vision label read (OCR `USB-C CABLE\n2m 100W`, warm run 3.3 s; first cold run was 52.7 s); real Craft STT (`Hello Samwise, this is an acceptance check.`).

Deploy/rollback rehearsal (isolated `/tmp` copy) passed: 1.4.1 → 2.0.0 → 1.4.1 with `data/config.yaml` byte-identical; details in `docs/DEPLOY_ROLLBACK_2.0.0.md`.

## Mocks vs real

| Acceptance area | Status | Evidence |
|-----------------|--------|----------|
| Station browser mic hold → one transcript + one reply | ⚠️ Not run in browser. Server-side one-shot PTT logic + duplicate-session guard tested by unit/static; real Station mic hardware and real STT tested separately. | Manual check needed |
| iPhone push-to-talk | ⚠️ Not run (no device). Existing v1.4.1 path preserved; asset versions bumped. | Manual check needed |
| 45-minute multi-turn + interruption + reconnect + early detail + latency | ⚠️ Partial: 80-turn persistence/summary unit test + 4-turn real LLM early detail passed. A literal 45-minute session and reconnect with live audio is manual. Latency timestamps for first text / first audio implemented and unit-contract checked. | Manual 45-min check |
| Cable identify + legible label without invented text | ✅ Vision/OCR path real-tested with a legible label image; ⚠️ physical held cable with phone camera manual. | Real worker test |
| Shared window follow-up after change + stop on share end | ⚠️ Server path real-tested via vision analyze/follow-up; screen change + native picker end-to-end manual (client stops tracks on `ended` and Stop). | Manual check needed |
| Preference survives restart, correct, forget | ✅ Unit/API tests (SQLite persists in `data/companion.db`; memory off/edit/forget verified). | Unit/API |
| Test reminder fires | ✅ API create/due/ack verified (mock time not used; 1 s real wait). Client toast poll is manual. | Real API |
| Game completes | ✅ Trivia 5-round completion and 20q/riddle flows via tests. | Unit/API |
| Core chat works with internet disconnected, LAN up | ✅ Internet-off behavior verified; chat/voice/STT are LAN-only. Full network disconnect not simulated. | API + code |
| Unavailable vision worker does not break voice chat | ✅ Mocked worker outage → 503 `voice_still_works:true`, memory/chat endpoint still 200; real worker healthy in lab. | Mock + code |
| Samwise Bridge tasks | ❌ Blocked: Bridge not configured on Station. Health/status messages are honest. | Blocked |

## Notes / caveats found

- STT vocab replaced “Test” with “T-Saint” in one sample. Existing custom vocabulary logic, not changed in this milestone; worth reviewing vocabulary entries.
- Portable vision is slow (~52 s) on the current CPU-only llama-server. First use should say “Looking…”; UI does.
- The Station speaker→mic loopback test captured mostly room noise (“Two more.”); not counted as a pass.
- Live :7474 STT test still calls the live v1.4.1 service; worktree v2.0.0 STT was verified separately against :7574.

## Private LAN HTTPS preview (2026-12-21)

- URL: `https://10.0.0.202:7476/` (candidate v2.0.0, branch `feature/looi-ultra`, commit `ee660e4`).
- Trust path: preview leaf cert (`/tmp/kpc-preview-certs/preview-fullchain.crt`, SAN `10.0.0.202`/`127.0.0.1`/`localhost`/`eric-UbuntuStation`/`.local`) signed by the existing Father Fox LAN CA. That CA was added to Station's user NSS DB (`~/.pki/nssdb`) and is already installed on Eric's iPhone per the Portable Support Desk setup. No firewall/SSH changes; no system-wide CA change.
- Data isolation: `KPC_DATA_DIR=/tmp/kpc-ultra-preview`, separate `companion.db` for memory facts, reminders and conversations; live `/home/kayock/Kayock-Pocket-Companion/data/companion.db` untouched (mtime unchanged; live v1.4.1 on `:7475` stayed up). No real conversation history copied.
- Secure-context verification: loaded in Freebuff browser and Playwright Chromium at `https://10.0.0.202:7476/` with no certificate interstitial; HTTP 200; `window.isSecureContext === true`; `navigator.mediaDevices.getUserMedia` and `getDisplayMedia` present; `KPC`/`KPCUltra` loaded. Also reachable from Portable with the CA. Real iPhone Safari was not physically opened here.
- Preview STT/TTS over HTTPS: `/api/speak` returned 24 kHz 16-bit WAV (2.5 s); `/api/stt` returned exact `Hello Samwise, this is a preview acceptance check.` (worker `portable-worker`, model `base.en`, 777 ms). Fresh browser profiles now default PTT to the local 16 kHz WAV path (`kayock_local`); existing saved `classic` settings are unchanged.
- Vision cold vs warm on preview (`/api/vision/analyze`, test label JPG): cold 51.4 s total (vision 50.6 s, OCR 164 ms); warm 4.0 s total (vision 3.26 s, OCR 163 ms); OCR read `USB-C CABLE / 2m 1LOOW / TEST LABEL`; answer correct. Portable was idle (GPU 0%, 235 MiB, only idle Qwen3VL, no comic render running); no heavy model was loaded while comics were rendering.
- UI review at 1366x900 and 390x844 (Playwright): no horizontal overflow; PTT hold shows red mic indicator and release stops; fake-device capture returned `Empty transcript` with mic off (not counted as a physical mic pass); camera preview/stop and camera-off states verified; screen share via headless `getDisplayMedia` showed preview/status, and a synthetic `ended` event cleared preview/label (real browser sharing-control Stop needs Eric); Memory panel shows `Profile (manual switch — not face recognition)` and scopes facts/reminders by profile; `Waiting on Portable vision...` appears in the result area and busy chip while vision runs; phone hands-free bar no longer overlaps controls; no console/page errors. Screenshots in `/tmp/ui-*.png`.
- Bridge remains unconfigured (`state: disabled`, empty action list; read-only memory/health tools only). Fleet inventory read-only shows `Future Netbook` at `10.0.0.157:5001` discovered; no new access attempted.
- Preview test data (synthetic conversation, seeded facts, reminders) was cleared after testing; the handover preview DB is fresh.

## 45-minute synthetic conversation test (preview, smart default)

- Script `/tmp/kpc_45min.py`; started 09:40:47 local, target duration 2700 s, profile `guest`, device `preview-synthetic-45`, conversation `preview-45min-20261221-094047`; elapsed 2851.1 s including the final wait. 27 requests: 22 filler turns plus early detail, interrupt, abort/reconnect and final recall.
- Early detail: launch code `blue-heron-42`, notebook green. The in-script final recall hit the script's 95 s client read timeout after 95.1 s; retried on the same conversation with a 310 s read timeout: reply `The launch code was blue-heron-42.` in 88.7 s first text / 95.2 s total (recall passed).
- Interrupt: after the first delta at 4.56 s, abort returned reply `Here` truncated to 4 characters; `interrupted_event: true`.
- Reconnect: aborted mid-stream, reopened the same conversation; 5 messages persisted; the next turn continued the same conversation.
- First-text latency (successful turns, n=18): min 4.56 s, median 61.1 s, max 93.8 s.
- First-audio latency (TTS WAV ready, n=17): min 31.7 s, median 72.4 s, max 97.6 s.
- Reliability finding: 9 requests hit the 95 s read timeout (8 filler turns + first final-recall attempt) and recorded empty replies/exception rows. The default Smart model (`llama3.1:8b-instruct-q2_K`) on Station CPU slows as context grows. Fresh single turn after preview restart: Smart 13.5 s first text / 19.2 s total; Quick first use 37.7 s (model load). This was a synthetic API/text conversation with TTS readiness, not a device microphone pass.

## One short hands-on session for Eric (after approval/deploy or on lab URL)

1. Station browser (HTTPS): hold mic and say “Pocket, reply with one short sentence.” → one user transcript, one reply. Reload → same face and voice selected.
2. Tap **Hands-free**, say “What time is it?”, interrupt once while Pocket speaks, tap **Stop hands-free**.
3. Tap **Look** → Snapshot a held cable; **Read label**; ask a follow-up; test **Start live** (wave to pause, wave to resume), then **Stop camera & screen**.
4. Tap **Screen** → choose one window; ask a question; change the window; ask a follow-up; stop sharing in the browser bar → confirm status says transmission stopped.
5. Open **Memory** → add “remember that I prefer the Onyx voice”, Correct it, Forget it, toggle memory off/on, copy conversation code and open it on one other device (same profile).
6. Open **Tools** → add a 1-minute reminder (wait for toast, tap Done), play one trivia question, leave internet lookup off and confirm weather says local-only, then turn it on and get weather with source.
7. iPhone Safari/PWA: hold mic once, confirm one transcript/reply; reload to confirm voice/face persist.
8. Optional: try **Clock** standby and a check-in toast (Dismiss / Not now).

## LOOI Ultra v2.0.0 — network-only LAN routing fix and verification (2026-12-21)

This section supersedes the earlier routing/preview/memory notes above for the current `feature/looi-ultra` code.

### Routing selected (verified on the LAN)

| Feature | Endpoint / model | Host | Verification in this run |
|---------|------------------|------|--------------------------|
| Chat primary | `http://10.0.0.45:11434` / `qwen3.5:4b` (`think:false`, `num_gpu:0`, `num_thread:6`) | Portable | Live preview chat and 27-turn 45-min test; all replies came from `LAN model (Portable)` |
| Chat fallback | `llama3.2:3b` on the same Portable Ollama | Portable | Live `quick` profile turn: reply in 7.58 s first text, `model: llama3.2:3b`, `host: Portable`. No independent second host was usable: Windows model ports 8080/12434 timed out from Station LAN/Tailscale, Future Netbook `10.0.0.157` has no model server, and Station inference is forbidden. Host outage therefore takes both models offline and shows the LAN outage message. |
| Vision / OCR | `portable_ssh` worker `portable-vision`, `qwen3-vl-8b` + tesseract | Portable | `/api/vision/analyze` label test: HTTP 200, 7.04 s, answer `USB-C CABLE / 2m 100W / TEST LABEL`, `source_label: Camera (LAN vision · Portable)`, frame not retained |
| STT | `http://10.0.0.45:8780/v1/audio/transcriptions` (token from existing Portable worker token via `KPC_STT_WORKER_TOKEN`) | Portable | `/api/stt` with WAV: HTTP 200 in 0.94 s, text `Riding.`, model `base.en`, worker `portable-worker` |
| TTS | `https://10.0.0.45:8766/speak` (`/v2/health`); voices from `http://10.0.0.45:8768/v1/voices` | Portable | `/api/speak` `Ready.` voice `am_onyx`: HTTP 200, 32,652-byte WAV in 0.43 s; all 26 TTS turns in the 45-min test succeeded |
| Station | Web UI, sessions, SQLite memory, reminders only | Station | All inference URLs are remote; `assert_remote_inference_url` / localhost guards reject Station chat, TTS, and STT; preview log has 0 calls to `127.0.0.1:11434`, `:8766`, or `:8776` |

No new listeners, credentials, model pulls, or cloud calls were added. Portable's shared Ollama/voice/vision services were reused; the live v1.4.1 Pocket service on `:7475` and Station Ollama settings were untouched. Existing Station processes for v1.4.1 (Ollama `llama3.1:8b-instruct-q2_K`, Bryce `llama-server`, live Kokoro) were left running; Ultra loaded no model or process on Station.

### Bounds and cancellation

- Chat concurrency `max_concurrent=1`, `max_queue=2`, queue wait `20 s`; excess requests get a clear `LAN chat busy` event/done, not a Station fallback.
- Timeouts: connect `5 s`, first-token/read `45 s`, stream inactivity `45 s`, total `120 s`; `num_ctx` capped at 3072 (profile 1536–3072), `num_predict` 160–420, `num_gpu=0`, `num_thread=6`, `keep_alive=5m`.
- Prompt bound: last 6 history messages, `max_context_chars=6000` (system capped 5000), rolling summary capped 1400 chars, opening/relevant-turn blocks bounded, plus a query-relevant saved-facts block (pinned + matching facts, ≤800 chars). `_bound_messages` keeps system + newest turns within budget.
- Cancellation: `/api/interrupt` sets a per-conversation event; the guarded stream polls interrupt and client disconnect every 150 ms, cancels the pending remote generator, and closes the httpx stream. Preview logs showed `chat stream canceled (client disconnect)` and immediate interrupt completion.
- Prewarm `/api/prewarm` and the 240 s keepalive loop are **GET probes only** (`/api/tags`, `/api/ps`, voice `/v2/health`); no `/api/chat` warm generation, no model load/pull. The 45-min run logged 13 keepalive probes, all `probe_only: true`.

### Preview checks (normal Firefox open)

- URL: **https://10.0.0.202:7476/**; trusted preview certificate (`/tmp/kpc-preview-certs/preview-fullchain.crt`, verified with `/tmp/ff-ca.crt`); data dir `/tmp/kpc-ultra-preview` (fresh DB; prior test DB moved to `companion.db.bak-*`); test profile `preview-test` seeded with two facts and a reminder. Preview process PID `2467742`.
- Normal Firefox 162 (snap, default profile) opened the preview URL with 17–18 Firefox processes present. Preview log shows page load, prewarm probe and provider status requests succeeded.
- Station memory over 542 samples (11:30:36–12:16:42, including the 45-min test): **MemAvailable min 3942 MB**, median 4125 MB, max 4398 MB, last 4053 MB; **MemUsed max 19,438 MB of 23,379 MB**; swap remained full (8170–8192 MB used), matching the baseline after idle models were unloaded. Preview health was `ok` in every sample; chat runtime peak `active=1, queued=0`.
- Station `/api/ps` stayed `llama3.1:8b-instruct-q2_K` only throughout; Portable `/api/ps` showed `qwen3.5:4b` during the 45-min run and both `qwen3.5:4b` + `llama3.2:3b` after the fallback check. After verification both test models were unloaded from Portable (`keep_alive:0`) to leave room for comic renders (Portable `/api/ps` empty, ~24 GiB available); preview probes only and will not reload them until a user chats. Live Pocket `https://127.0.0.1:7475/api/health` reports version `1.4.1`, PIDs `3888006`/`3888007` unchanged.

### Remote outage and busy tests

- Outage (no shared service stopped): temporarily set preview `providers.ollama.base_url` to `http://10.0.0.45:1` via `/api/admin/config`, then restored to `http://10.0.0.45:11434`. Streaming chat returned `start → error → done` in **0.05 s** with `LAN model backend is busy or offline. I did not fall back to Station.` and `source_label: LAN model unavailable`. Non-stream chat returned HTTP 503 `LAN model backend unavailable (no Station fallback)`. Provider status reported remote Portable unreachable; Portable Ollama and live Pocket stayed up. Never tested by stopping Portable.
- Busy: temporarily set `max_concurrent=1, max_queue=0`; while one chat was active (`chat_runtime.active=1`), a second concurrent chat returned `start → error → done` in **0.02 s** with `LAN chat is busy (1 active, 0 queued). Try again or press Stop.` and `source_label: LAN chat busy`. Restored `max_queue=2`; runtime returned to `active=0, queued=0`.

### 45-minute synthetic test (network-only, normal Firefox open)

- Script `/tmp/kpc_45min_lan.py` (bounded remote config); conversation `preview-45min-lan-20261221-113037`, profile `guest`, device `preview-synthetic-45`; elapsed **2717.3 s**; **27 turns** (early detail, 23 fillers, interrupt, abort/reconnect, final recall).
- **Timeouts: 0; exceptions: 0; stream errors: 0.** All completed turns used model `qwen3.5:4b` on host `Portable` (`LAN model (Portable)`).
- **Early detail recall: passed** — final reply `Your test launch code is **blue-heron-42**.` (first text 12.11 s, first audio 15.91 s).
- **Interrupt: passed** — `interrupted: true`, partial reply kept (`1` character). **Reconnect: passed** — aborted mid-stream after first delta, 5 messages persisted, next turn continued same conversation. Preview log recorded `chat stream canceled (client disconnect)`.
- **First-text latency (all 27 turns):** min **7.48 s**, median **10.78 s**, max **17.45 s**.
- **First-audio latency (26 TTS turns; interrupt turn skips TTS):** min **11.85 s**, median **15.35 s**, max **28.83 s**.
- **Peak Station RAM:** MemUsed max **19,438 MB** (lowest MemAvailable **3942 MB**) with normal Firefox open; swap full but stable; no Station model loads. This supersedes the earlier Station-Smart run (9 timeouts, median first text 61.1 s).
- This was a synthetic API/text conversation with remote TTS readiness, not a physical microphone/device pass. Station/iPhone PTT, camera, screen-share, and hands-free checks remain manual.

### Short device checklist for the running preview

Open **https://10.0.0.202:7476/** on Station Firefox and iPhone Safari/PWA (same LAN; preview certificate trusted).

1. Confirm the top chips show `LLM: ready (Portable)`, `Voice: ready (Portable)`, `STT: ready (Portable)`, `Vision: ready (Portable)`; tap **Check LAN AI / voice** — it should report probe times and load no model on Station.
2. Hold mic / push-to-talk once: one user transcript, one reply sourced `LAN model (Portable)`; speak a short reply; confirm first audio arrives and no Station model appears in `http://127.0.0.1:11434/api/ps`.
3. Tap **Hands-free**, interrupt once while Pocket speaks, tap **Stop hands-free**.
4. **Look** → Snapshot a held object, Read label, ask a follow-up; then **Screen** → share one window, ask a question, stop sharing from browser bar and confirm transmission stopped.
5. Open **Memory** with profile `preview-test`: test facts `blue-heron-42` / `almonds` and the test reminder are present; correct/forget one fact, toggle memory off/on.
6. Optional offline check: temporarily turn Wi-Fi/remote host path off (not needed for the short check) — the UI should show `LAN model unavailable` / `LAN chat busy`, never a local Station model.

Preview was left running because checks and memory headroom passed; no production deploy or restart occurred.

### Post-preview fix — Stop hands-free (2026-12-21)

- Reported during the short device check: hands-free did not stop Pocket when stopped; picture/vision worked (identified a dragon).
- Cause: `stopHandsFree` stopped the mic and cleared the audio queue, but did not abort the active chat fetch/SSE or call the server interrupt. New reply deltas could enqueue fresh speech after the clear, and the interrupt path waited for `/api/interrupt` before clearing TTS. The active `AudioBufferSourceNode` was only stopped indirectly by closing the audio context.
- Fix: `stopHandsFree` now calls `K.interrupt()` immediately; `app.js` uses an `AbortController` to cancel the active chat fetch/SSE and ignores late deltas; `interrupt()` clears TTS and aborts before awaiting the server; `SpeechQueue.clear()` explicitly stops/disconnects the active source, aborts a pending `/api/speak` fetch, cancels browser fallback TTS, and resets playback state. Hands-free also accepts voice stop commands (`stop`, `stop talking`, `be quiet`, etc.; `stop hands-free`/`stop listening` ends the session), and session flags/last-spoken state reset on stop/start.
- Checks: pytest **89 passed**; `node --check` OK for all four JS assets; Node harness confirmed `SpeechQueue.clear()` stops the active source, disconnects/closes audio, and aborts a pending TTS fetch. Asset query bumped to `?v=2.0.0-stop` so reloads fetch the fixed JS. Live microphone/audio check after reload remains for Eric.

### Follow-up — voice stop commands while Pocket speaks (2026-12-21)

- Eric reported that saying "stop", "stop talking", "be quiet", "stop hands-free" and "stop listening" did not stop Pocket.
- Cause: while TTS played, barge-in required a loud sustained voice (`rms >= 0.11` for 480 ms). Normal speech at the mic often stays below that level, so stop words were ignored and never transcribed. A triggered barge also cleared captured audio, dropped 350 ms of input, and started from only the last frame, so a short word could fail the minimum 0.35 s utterance length.
- Fix: keep a rolling pre-roll buffer during TTS; lower barge threshold to 0.045 with 140 ms trigger; seed the new utterance with 420 ms of pre-roll; remove the post-barge cooldown/tail gap. Stop-command matching now strips punctuation and accepts natural variants (leading "please"/"Pocket", trailing "please"/"Pocket", "stop it/talking/speaking", "hand free"/"hands-free"). Asset query bumped to `?v=2.0.0-stop2`.
- Checks: pytest and Node barge/command harness; live microphone check remains for Eric after reload.

### Instant voice controls (2026-12-21)

- Added whole-utterance controls handled in the browser before any chat request: `repeat that`, `louder`, `quieter`, `faster`, `slower`. Optional leading/trailing `Pocket`/`please` is allowed; questions such as “why are you speaking slower?” still go to chat.
- `repeat that` replays cached `/api/speak` WAV bytes from the last spoken assistant reply. It never calls `/api/chat` or `/api/speak` again, replaces active playback instead of queueing a duplicate, and shows `Nothing to repeat yet` in the status line when no cache exists. `SpeechQueue.clear()`/stop preserves the cache.
- `louder`/`quieter` adjust the WebAudio playback gain (0.25–1.30, 0.15 steps) and persist `voiceVolume`; `faster`/`slower` reuse existing `voiceSpeed` (0.70–1.40, 0.10 steps) and `speech.setSpeed`. Voice and pitch settings stay unchanged. Both push-to-talk and hands-free call the same handler before `sendMessage`.
- Spoken stop barge-in defaults stay unchanged (`0.045`, 140 ms, 420 ms pre-roll); Node regression test covers a spoken `Stop.` during TTS. No calibration flow was added.
- Preview verification on `https://10.0.0.202:7476/` with headless Chromium (fresh profile, real HTTPS assets): empty repeat status, non-command pass-through, cached reply seed via LAN TTS, repeat/duplicate repeat, louder/quieter, faster/slower, fake browser-recognition push-to-talk, and hands-free via fake microphone audio (`Pocket, slower, please.` → LAN STT). Every control action logged zero `/api/chat` requests; repeat logged zero `/api/speak` requests. This used simulated recognition/audio input, not Eric's microphone.
- Checks: pytest **94 passed**; JS syntax checks OK; `tests/js_voice_controls.test.js` passed. Asset query bumped to `?v=2.0.0-eyes`.

### Advanced face and personality (2026-12-21)

- Added **Eyes Only** face theme (`eyes_only`): LOOI-inspired pure glowing turquoise eyes on black, with no mouth, body or antenna. Supports all host emotions/states, gaze, speaking pulse, blink, happy arcs, hearts/sparkles, touch ripples, palette accent and reduced-motion/quality settings.
- Added **Advanced Companion** personality profile (`advanced`): adaptive, emotionally intelligent, candid, lightly witty and concise, with the existing style-safety disclaimer. Added to `/api/voices` metadata and the Settings personality list.
- Settings gallery now lists 7 faces and the Advanced Companion option; new face suggests voice `af_sky`. A rendered contact sheet from the preview confirmed the eyes-only look across 8 emotion/state pairs.
- Preview restarted to load backend personality metadata; live Pocket `:7475` and Station Ollama were untouched.

### Pocket Arcade (2026-12-21)

- LOOI has motion mini-games (Jump, Crush/Pong, RC, and similar). We did not copy proprietary games or assets; added original local browser games in `web/js/arcade.js`:
  - **Eye Jump** — auto-runner; tap/Space jumps over glowing blocks; best score saved locally.
  - **Glow Pong** — move the teal paddle with pointer, touch or arrow keys against Pocket; first to 7.
  - **Echo Lights** — watch four glowing pads, then repeat the sequence with tap or keys 1–4.
- Added a **Pocket Arcade** section in Tools → Play next to Trivia, Riddle, 20 Questions and Wave game. All games use a canvas overlay in the existing stage, update the companion face, and make zero API/chat/camera calls.
- Checks: pytest **96 passed**; `tests/js_arcade.test.js` passed for jump physics/collision, pong paddle/bounce/scoring and echo sequences. Preview verification opened and interacted with all three games in headless Chromium; screenshots reviewed. Asset query bumped to `?v=2.0.0-games`.

### Invisible Champ (2026-12-21)

- Added **Invisible Champ** to Tools → Play → Pocket Arcade as a 30-second seated slapstick game. Pocket's eyes and on-screen cue words call out **Whoa!** (lean), **Duck!** (duck), and **Comeback!** (big pose). Timing scores PERFECT +100, GOOD +70, or LATE +40; wrong poses and slow responses are misses.
- Controls: touch pose buttons, or keyboard `J`/`←` lean, `K`/`↓` duck, `L`/`Space`/`↑` big. Best score is saved locally per device. The round ends with the title **Nobody’s Heavyweight Champion**.
- Optional camera tracking: starts only after tapping **Use camera (optional, on-device)**. Video stays in a hidden local element and small canvas preview; only local motion math runs (`classifyMotion`), with no frames sent or saved. The camera track stops and is removed when the round ends, on Restart, or when the game closes.
- Pocket reacts with distinct face emotions for cues, hits, misses, and new records via the existing face system. Background reminder, check-in, availability, prewarm, and Starship polls pause while an arcade game is open.
- Preview verification (isolated HTTPS preview `https://10.0.0.202:7476/`, headless Chromium, fake camera for opt-in tests):
  - Desktop 1280×900, keyboard: played a complete 30-second round with **39** cues and zero misses; end title **Nobody’s Heavyweight Champion**; best saved locally; Restart reset score/time and kept best; close/reopen via the Tools button kept best.
  - No `getUserMedia` call and no API request during keyboard play; camera stayed off until opt-in. After opt-in (video-only request, `audio: false`), camera turned off on close with track state `ended` and preview removed.
  - Phone 390×844 touch viewport: card fit on screen (358 px wide), all three pose buttons were 46 px high, played a complete 30-second round by touch with camera on; camera turned off at round end with track `ended`, Restart reset the round, and Close worked by touch. No API requests during play.
  - Rechecked Eye Jump, Glow Pong, and Echo Lights opening/closing. Screenshots reviewed. pytest **96 passed**, Node arcade logic tests passed. Asset query bumped to `?v=2.0.0-champ`.

### Pocket Arcade polish + complete lineup (2026-12-21)

- **Invisible Champ is now the featured game**: first button in Tools → Play → Pocket Arcade with a highlighted style and heading “Pocket Arcade — Featured: Invisible Champ”.
- Invisible Champ flow: **quick practice cue** (no score; wrong pose asks to try again) → **Round 1 · slower pace** (1.5 s cue window, slower cue spacing) → **Rematch · faster** (0.95 s window, faster spacing). End title remains **Nobody’s Heavyweight Champion**. The Restart button becomes **Rematch (faster)** after a round. Camera, touch, and keyboard play remain; camera still starts only on opt-in and stops on round end, Restart, tab hide, and close.
- Finished the four previously requested games and wired all eight into Tools → Play → Pocket Arcade:
  - **Beat the Blink** — wait for green eyes; early taps are false starts; 5 rounds; saves best average ms.
  - **Pocket Codebreaker** — 4-symbol, 8-guess secret with color + shape symbols, duplicate-safe exact/wrong-spot scoring, saves fewest guesses.
  - **Gravity Well** — switch 3 orbit lanes; collect light, dodge debris; first two laps calm then faster; 3 lives; saves best score.
  - **Lights Out** — 3×3 start, solvable boards, unlocks 5×5 after a 3×3 clear, saves fewest moves per board.
- Arcade consistency: all games use dt-based updates (no `setTimeout`/`setInterval` in `arcade.js`), pause when the tab hides, clean up pointer/keyboard/visibility listeners on close, keep background polls paused while the overlay is open, save per-device scores under `kpc.arcade.best.*` (plus the Lights Out unlock flag), and give Pocket distinct face reactions for wins, misses, and new records.
- Preview verification on `https://10.0.0.202:7476/` (desktop 1280×900 keyboard + phone 390×844 touch, fake camera only for opt-in lifecycle):
  - Featured order and heading verified; Invisible Champ opened from the featured Tools button. Practice wrong/correct poses worked; slower first round completed at 2340 points with camera opted in near the end and stopped at round end (`ended`, video removed); faster rematch completed at 4400 points and saved best; Restart reset the rematch and kept best; close/reopen returned to Practice with best saved. No API calls during play.
  - Every game checked for restart, close/exit, and saved scores: Eye Jump saved 27; Glow Pong finished 0–7 and kept best margin 0; Echo Lights saved 1; Beat the Blink averaged 133 ms and saved; Pocket Codebreaker cracked in 5 guesses and saved; Gravity Well saved 40; Lights Out saved 2 moves (3×3) and 7 moves (5×5), unlocked 5×5, and persisted unlock/best. All reopened with saved best intact and no API calls during play.
  - Phone touch: layout fit 390×844 (358 px card), pose buttons 46 px high, touch practice wrong/correct worked, touch scored a first-round cue, touch Restart stopped camera and reset to practice, and touch Close stopped camera/tracks and removed the preview. No API calls during play. Screenshots reviewed.
  - pytest **96 passed**; Node arcade logic tests passed. Asset query bumped to `?v=2.0.0-arcade3`. Live Pocket `:7475` untouched (1.4.1).
