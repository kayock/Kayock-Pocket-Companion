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
Result: **85 passed** (2026-12-21). Includes new `tests/test_looi_ultra_200.py` (22 tests) and all preserved v1.x suites (version/cache assertions updated to 2.0.0).
The two v1.4.1 live-STT tests in `tests/test_speech_repair_141.py` hit the live :7474 service and passed as part of the suite.

New tests cover:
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
