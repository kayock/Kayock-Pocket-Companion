# Pocket Companion 2.2.3 — Reliable Service-Worker and HTTPS Migration (verified release)

Date: 2026-12-22 · Tag: `v2.2.3`

This release fixes the Station Firefox failure where `https://10.0.0.202:7475/`
rendered bare HTML and stayed on `Starting…`. It keeps all v2.2.2 sound library,
expressive robot palette, greeting, Settings, face, chat and saved user settings.

## Root cause

1. Production TLS moved from the older self-signed
   `CN=Kayock-Pocket-Companion` certificate (SHA-256 fingerprint `5A:84…`) to the
   CA-signed `CN=10.0.0.202` certificate issued by `Father Fox LAN CA`
   (fingerprint `26:79…`).
2. Station Firefox still had a certificate exception for the old certificate
   (`cert_override.txt`). The CA had been added to `~/.pki/nssdb`, which Firefox
   does not use.
3. The existing Firefox profile still had the old v1.4.1 service worker
   (`sw.js?v=1.4.1`) and cached v1.4.1 shell. When TLS failed, the old worker's
   `fetch` handler rejected every CSS/JS request and fell back to the cached
   old page with the static text `Starting…`. That hid the TLS error and left a
   bare page.

The response from `:7475` was otherwise correct: HTML, CSS, JS, sound library,
`sw.js` (`kpc-shell-v2.2.2` at the time) and `/settings` returned HTTP 200 with
the right MIME types and matched the source tree. `run_tls.py` forwards to the
single HTTP app process on `127.0.0.1:7474`.

## Fix

### Firefox trust and existing-session migration
- Import `certs/father-fox-lan-ca.crt` into Firefox's own profile trust store
  (`cert9.db`) with NSS `certutil`, then restart Firefox. The old certificate
  override does not need to be deleted.
- With the CA trusted, the old v1.4.1 worker's network-first fetch succeeds. It
  loads the current page, the current app registers `sw.js?v=2.2.3`, the new
  worker activates, deletes `kpc-shell-v1.4.1` and caches `kpc-shell-v2.2.3`.
  No cache clearing is needed.
- The production certificate, key, config and env files are unchanged.

### Frontend hardening
- `web/sw.js`: `CACHE = "kpc-shell-v2.2.3"`; cached offline shell is returned
  only when `navigator.onLine === false`. TLS, proxy and HTTP failures are
  rethrown while the browser is online, so a stale `Starting…` page cannot mask
  them again.
- `web/index.html`: a boot watchdog shows a clear reload/certificate message if
  the app has not initialized after 8 seconds.
- Cache busters, service worker registration, version labels and product page
  updated to `2.2.3`.

## Verification

- Reproduced the exact failure in headless Firefox 162 with a copy of the real
  Station Firefox profile and HTTP cache: old `sw.js?v=1.4.1`, old
  `kpc-shell-v1.4.1`, static `Starting…`, and `NetworkError: FetchEvent.respondWith()
  Promise rejected` for CSS/JS requests.
- Targeted checks after the fix: 120 Python tests passed
  (`test_service_worker_migration_223.py` plus sound, setup, LOOI Ultra,
  speech, iOS WAV, arcade, gesture, companion, stabilization and STT suites),
  plus `tests/js_companion_2_1.test.js` and `tests/js_sound_library.test.js`.
- Production `/api/health` over HTTP 7474 and HTTPS 7475 reports 2.2.3; preview
  `:7476` also reports 2.2.3; all three services active.
- Fresh Firefox profile with Father Fox LAN CA trusted: production HTTPS loads
  v2.2.3 styled face (1366x682 canvas, dark background), chat panel/input/send,
  Settings v2.2.3 and nine-card sound gallery; default palette
  `expressive_robot`; active worker `sw.js?v=2.2.3`, cache
  `kpc-shell-v2.2.3`; no page network/certificate errors.
- Existing old v1.4.1 Firefox session copy with stale certificate override:
  after trusting `Father Fox LAN CA`, it self-heals without clearing caches. It
  loads v2.2.3, activates `sw.js?v=2.2.3`, replaces `kpc-shell-v1.4.1` with
  `kpc-shell-v2.2.3`, and preserves the old saved settings (`voice: fenrir`,
  expressive robot palette).
- Production Chromium fresh context with mocked `/api/chat` SSE and `/api/speak`
  WAV: user bubble and assistant reply rendered with Portable source tag; one
  chat request and one speak request; Settings palette selector and nine sound
  cards present; saved expressive robot palette; no page errors or failed
  responses.
- Production preserves `data/config.yaml`, `data/kpc-ultra.env`,
  `certs/server.crt` and `certs/server.key` SHA-256 hashes.
- Station Firefox default profile: `cert9.db`, `key4.db` and `cert_override.txt`
  backed up as `*.bak-20261222-1305`; `Father Fox LAN CA` imported into the live
  profile trust store with NSS `certutil`. No cache or site data was cleared.

## Rollback

See [ROLLBACK_2.2.3.md](ROLLBACK_2.2.3.md).
