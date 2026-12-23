# Pocket Companion 2.3.0-rc4 — Tablet Stabilization & Release Readiness (release candidate)

Date: 2026-12-23 · Tag: `v2.3.0-rc4` · Built from `v2.3.0-rc3` (`495d12c`)
Preview: `https://<station>:7476/` · Production `:7475` remains on v2.2.3

RC4 is a stabilization candidate built from RC3. It fixes the six problem areas
found on the real Lenovo TB-8304F1 tablet and in the RC3 regression review.
Production `:7475` was not changed. No reboot, root, wipe, flash or model load
on Station was done. Stable `2.3.0` promotion waits for user approval.

## Fixes in RC4

### 1. Responsive layout and 44×44 touch targets
- Chat, Mic diag, Modes, PTT, Quiet and Stop/interrupt controls now live inside
  the footer `#controls`. Responsive grid/flex rules wrap them without clipping
  or overlap on portrait, small landscape, iPhone, desktop and Silk sizes.
- `syncChromeLayout` measures the real footer height and sets `--controls-space`
  on resize, orientation change, `visualViewport` resize, footer ResizeObserver
  and font load. The Modes FAB, subtitle and hands-free bar stay clear of the
  footer. Safe-area inset is respected.
- All interactive controls use at least 44×44 CSS px. This includes Kitchen
  servings −/count/+ buttons (44/84/44), step dots (44×44), scan page Remove
  buttons and checkboxes. Rules support Android 7 / Chrome 101, 1.3 font
  scaling and small landscape screens.

### 2. Gesture arbitration
- Swipe-to-chat starts only on the face (`#stage` or `#face`) and only outside
  buttons, drawers, recipe/mode panels, footer, dock, toasts, games, camera and
  other controls (`SWIPE_BLOCK_SELECTOR`, `canStartFaceSwipe`).
- A touch that starts elsewhere or moves more than 12 px in touchmove never
  opens the transcript. `touchcancel` resets the gesture.
- Scrolling in the footer, drawers, recipe detail and mode panels never opens
  the transcript. A deliberate upward swipe on the face still opens it.

### 3. Orientation and idle auto-hide without reload
- `KPC.silk.refresh()` now runs on `resize`, `orientationchange`,
  `visualViewport` resize and `screen.orientation` change with a
  requestAnimationFrame queue. Layout, compact/small-landscape classes and the
  auto-hide timer update immediately without a reload.
- Active mode, recipe step, named timers and conversation survive rotation.
  The auto-hidden dock keeps the recipe step, timer, mic/camera/awareness
  indicators and Show controls reachable at 44 px or more.

### 4. Recipe scanning with the real Portable worker
- `POST /api/life/recipes/scan` accepts one `file` or up to 6 multipart `files`
  (photos or PDFs). Photos go only to the LAN Portable worker through
  `vis.analyze(mode="document", max_tokens=512)`. Station never loads a model
  and stores no frame or upload.
- `deploy/portable_vision_worker.py` now handles document mode: OCR with
  rotation/multi-column/multi-pass handling, bounded long-form vision output,
  OCR + vision reconciliation, and per-page partial results.
- Responses keep the editable draft, list `uncertain` readings, return
  `page_errors` for bad pages, keep `saved:false`, `frame_retained:false`,
  `station_inference:false`, and reject more than 6 pages or unsupported files
  with clear 400 errors. The Kitchen UI supports captured pages, per-page
  notes, elapsed-time status, editable drafts and clearer error text.
- Real worker check on preview `:7476` with `dense_1000.jpg`: HTTP 200 in
  95.06 s, worker `portable-qwen3-vl-8b+tesseract`, OCR layout `columns`,
  rotation 0, `lan_only:true`, `station_inference:false`,
  `frame_retained:false`, `saved:false`. Draft: 6 servings, 22 ingredients,
  7 steps, title "Harvest Skillet Supper faa". The title has OCR noise and the
  response lists 5 uncertainty flags. These are honest limits, not a claim of
  perfect OCR. The user edits the draft before saving.

### 5. Bedside presence and check-ins
- `POST /api/checkin` keeps per-device state in server KV (`checkin:<device>`)
  and the client keeps matching state in `localStorage`
  (`kpc.checkin.v2.<device>`). Settings are per device.
- Explicit user chattiness is preserved: base interval comes from
  `spontaneousMinutes` (2–60), and `spontaneousEnabled:false` stays off.
- Unanswered offers back off by doubling: base, 2×, 4×, 8×, capped at 4 hours.
  Offers vary by time of day, life mode, bedside/room context and avoid a
  repeat of the previous line.
- “Not now (1h)” snoozes for one hour. “I'm here” or user activity resets the
  unanswered streak. Quiet hours (including wrap across midnight) suppress
  prompts using per-device settings and server fallback. The eight-minute
  repeat loop is removed.

### 6. Favicon, trusted HTTPS and service worker
- New `/favicon.ico` serves a 6877-byte ICO (`image/x-icon`). `index.html`,
  setup and the service worker shell reference it. App icons and favicon are
  in `SHELL_ASSETS`.
- New `/pocket-ca.crt` serves only the public `Father Fox LAN CA` certificate
  (`application/x-x509-ca-cert`, `no-store`, public cert only, no key).
  `setup.html` links it and states that TLS validation is never bypassed.
- Service worker cache is now `kpc-shell-v2.3.0-rc4`. Existing v2.2.3
  migration coverage still passes.
- Android 7 user CA setup: Android requires a secure lock screen to install a
  user CA. A temporary PIN (`2468`) was set on the Lenovo tablet, `Father Fox
  LAN CA` was installed from `/pocket-ca.crt`, then the PIN was removed and
  the lock screen was restored to Swipe. Chrome was restarted: HTTPS trust and
  the active service worker remained valid. No TLS validation was bypassed.
  Steps are in `docs/TROUBLESHOOTING_2.2.md`.

## Verification (2026-12-23)

### Automated (synthetic)
- **Python full suite:** `276 passed` in 50.45 s, including 8 new tests in
  `tests/test_rc4_stabilization.py`. Command:
  `KPC_DATA_DIR=/tmp/kpc-pytest-data python -m pytest -q`.
- **Node suites:** all 11 `tests/js_*.test.js` suites passed, including
  `js_rc3_features` 94 checks, `js_awareness_23x` 133 checks, life modes,
  gesture landmark/expressions, arcade, face eyes only, sound library and voice.
- **Browser (Playwright Chromium, preview `:7476`):**
  - `tests/browser_rc4_stabilization.test.js`: **11 groups passed** —
    602×795 tablet portrait, 962×433 small landscape, 375×667 iPhone,
    1366×820 desktop and 960×600 Silk; footer controls ≥44 px with no
    clip/overlap and FAB clear; footer swipe blocked; face swipe opens;
    Kitchen scroll blocked; Kitchen detail targets (servings, step dots)
    ≥44 px; rotation without reload preserves mode, recipe, conversation and
    refreshes auto-hide; no unexpected runtime errors.
  - Existing suites re-ran on preview `:7476`:
    `browser_echo_quiet_scan_23x` 17 groups, `browser_life_modes` 14 groups,
    `browser_awareness_faceprops_23x` 29/29 checks passed.
  - Browser tests use synthetic viewports and mocked scan/vision where noted.
    They do not prove physical iPhone/Silk rendering or real OCR quality.

### Real Lenovo TB-8304F1 (Android 7.0, Chrome 101.0.4951.61, preview `:7476`)
Exclusive ADB access with Chrome remote debugging through the existing
Station-to-Portable SSH path. Full measured results, 36 screenshots and the
test script are in the Portable deliverables:
`freebuff repo/deliverables/pocket-tablet-rc4-evidence/` and
`POCKET_COMPANION_TABLET_RC4_REGRESSION.md`.
- Trust/HTTPS: CA trusted, secure context, service worker registered/active/
  controller, cache `kpc-shell-v2.3.0-rc4`, `/favicon.ico` HTTP 200
  `image/x-icon` 6877 bytes, `/pocket-ca.crt` HTTP 200.
- Portrait 602×795 and landscape 962×433: all 22 footer controls ≥44 px, no
  small targets, no clipping, no overlap, no bad hit targets, no footer
  overflow; FAB clear and hit-tested.
- Footer swipe blocked; face swipe opened transcript; Kitchen scroll did not
  open transcript; Kitchen top and detail: 50 controls measured, no targets
  below 44 px; servings 44/84/44 px, step dots 44×44 px; servings 2→3;
  Next step advanced; timer started at 01:00 running.
- Rotation portrait→landscape→portrait without reload preserved Kitchen mode,
  recipe step, timer and conversation; auto-hide dock showed step, timer and
  Show controls (131×48 px); portrait auto-hide turned off when controls were
  shown; layout recomputed both ways.
- Camera on/off track cleanup passed. Standby on/off passed. Audio: `/api/speak`
  HTTP 200, audio state `running`, `isAudioReady` true, subtitle shown.
- Reconnect: CDP offline/online changed status Offline→Reconnected and health
  returned `2.3.0-rc4`. Android 7 shell cannot toggle Wi-Fi; CDP network
  emulation was used and is labeled as such.
- Live check-in API on the tablet: first offer backoff 2 min; immediate poll
  blocked by backoff; dismiss snoozed 3600 s; snoozed poll blocked.
- Final tablet state: normal calm Pocket landscape screen, no active mode, no
  transcript, camera/mic off, timers removed (0), auto-hide 9 s, clean hidden
  dock, SW active, cache rc4, screen lock Swipe. Temporary PIN removed.
- Limits: no physical loudspeaker listening was done (audio pipeline verified);
  camera/mic permission used the real tablet camera with CDP; iPhone, desktop
  and Silk layouts were checked synthetically, not on physical devices.

## Preserved behavior and policy
- All existing features, voices, memory, profiles, games, sounds, Bridge,
  reminders, setup, PWA and remote-LAN-only inference policy are preserved.
- Station did not load inference models; vision/OCR ran on Portable.
- Production `:7475` stayed on the same process and version (v2.2.3).

## Upgrade and rollback
- Preview candidate only: preview service on `:7476` (Ultra worktree).
- Rollback: see `docs/ROLLBACK_2.3.0-rc4.md`. Return preview to
  `v2.3.0-rc3` (`495d12c`); production remains v2.2.3.
- After approval, promote the qualified build to production as v2.3.0 with a
  verified backup, publish the stable release and verify production health.
