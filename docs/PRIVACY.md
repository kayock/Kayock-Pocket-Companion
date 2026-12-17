# Privacy & security

## Local-first defaults

- LLM and TTS calls target Station / Portable LAN services.
- Conversation memory is stored in Station SQLite (`data/companion.db`) — not shipped in releases.
- Camera frames are processed in-browser by default; enrollment embeddings stay on Station when used.
- Camera is **opt-in** and hardware tracks are **released** when idle (v1.1.7+).

## Authentication

- Optional `auth.admin_token` protects admin config and destructive memory operations.
- `require_token_for_chat` can lock public chat.
- Tokens must never be committed; use environment `KPC_ADMIN_TOKEN` or local `data/config.yaml`.

## TLS

- HTTPS `:7475` exists so Safari can access mic/camera (secure context).
- Default certs are self-signed for LAN — replace with your LAN CA for managed fleets.
- Private keys (`certs/*.key`) are gitignored and excluded from release tarballs.

## Service worker

- Non-GET `/api/*` is never intercepted (prevents fake offline STT failures).
- App-shell assets use network-first caching with versioned cache names.

## Public repository hygiene

- No production databases, certificates, or admin tokens.
- Docs use `<STATION_LAN>` placeholders instead of private addresses.
