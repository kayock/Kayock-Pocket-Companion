# Troubleshooting

## Local STT says offline

1. Confirm both HTTP and HTTPS report the **same** version (`/api/health`).
2. Hard-refresh the PWA so SW `kpc-shell-v1.1.9` is active.
3. Confirm Mic diag → SW controlled shows API POSTs bypassed.
4. Use **Local STT test** and copy `corr_id`.

## iPhone Local STT empty / fails; Classic works

On **1.1.9+** capture mode must be `pcm_wav`. If you still see `audio/mp4`, hard-refresh.
Windows MediaRecorder path is intentional and different.

## Mic permission / secure context

Safari requires HTTPS (or localhost). Use `:7475`. Trust the LAN certificate if prompted.

## Camera indicator stuck on

Turn camera off in UI. v1.1.7+ stops tracks (not only `enabled=false`). Reload if a previous session left tracks live.

## TTS silent

Check Voice SDK `:8776` health, then production `:8766` fallback. Hybrid/Device Native modes use browser speech synthesis.

## Version mismatch HTTP vs HTTPS

Restart **both** user units:

```bash
systemctl --user restart kayock-pocket-companion.service kayock-pocket-companion-tls.service
```
