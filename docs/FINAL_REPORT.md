# Final report — Kayock Pocket Companion v1.0

## Verdict

**Delivered and running on Ubuntu Station.** Animated PWA companion with local Ollama chat, Kayock Voice speech, persistent SQLite memory, four operating modes, HTTPS for Safari, systemd user services, homepage card, tests, and release tarball.

## Installation URLs (this Station)

| | |
|--|--|
| HTTP | http://<STATION_LAN>:7474/ |
| HTTPS (iPhone) | https://<STATION_LAN>:7475/ |
| Homepage | http://<STATION_LAN>:3003/ → Companions & Voice → Kayock Pocket Companion |
| Health | http://<STATION_LAN>:7474/api/health |

Repository: `/home/kayock/Kayock-Pocket-Companion`  
Release: `releases/Kayock-Pocket-Companion-v1.0.0.tar.gz`

## What was verified working

- Expressive canvas face (emotions, blink, idle, poke, audio-reactive mouth, burn-in shift, quality/brightness)
- Streaming chat + interruption endpoint + conversation history
- `remember that …` → durable facts; multi-device `deviceId` registration
- Kayock Voice TTS (`am_onyx` default)
- Modes: Desktop, Bedside, Portable, Starship (read-only LCARS-style monitoring)
- PWA manifest, service worker shell, icons, safe-area CSS, wake lock request
- Privacy indicators; camera local-only path; consented enrollment API
- Managed services with restart; structured journal logs
- Homepage card live in FOXAI Homepage API
- Unit + acceptance suites green (17/17)

## Graceful fallbacks (labeled)

| Missing / broken | Behavior |
|------------------|----------|
| ALS routing / MCP | Disabled; status reports “not discovered” |
| Samwise Memory Core | Local SQLite identity/memory |
| `als-bryce-q4km` | Skip list — do not select |
| Speech adapter `/v1/models` | Direct Voice `/speak` |
| Server STT | Browser Web Speech / PTT |
| llama.cpp server | Optional URL only |
| True iOS wake-word / background mic | Documented impossible for PWA; PTT + foreground listen |

## Remaining limitations

1. **Physical iPhone** not tested in this session — only desktop browser automation + HTTPS curl.
2. Face “recognition” enrollment stores a **placeholder embedding** until an on-device model is added; consent + local storage path is real.
3. Wake-word checkbox is best-effort / browser-limited — not a Siri-class detector.
4. Continuous listen requires foreground tab; iOS will suspend background audio capture.
5. Starship monitoring is host load/mem/disk + provider health only — by design no shell tools.
6. Dual uvicorn processes (~150 MB RSS combined) — acceptable; could merge HTTP+HTTPS later.

## Non-goals honored

- No robotic hardware
- No mandatory paid APIs / Apple developer / Mac
- No modification of unrelated apps beyond homepage card YAML
- Existing Voice/Ollama left running; companion only calls them
- No unrestricted shell exposed to the public UI

## Owner next steps

1. On iPhone Safari open https://<STATION_LAN>:7475/ → Add to Home Screen → grant mic.
2. Optionally set `auth.admin_token` in `data/config.yaml` and restart services.
3. Pick a preferred Ollama model in Settings (avoid skip-listed Bryce Q4).
4. When Samwise Memory / ALS endpoints are verified, enable them in config and re-run `/api/providers/status`.
