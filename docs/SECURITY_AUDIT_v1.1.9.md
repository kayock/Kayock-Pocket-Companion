# Security & secrets audit — v1.1.9 publication

## Scope

Pre-publication scan of the Kayock Pocket Companion tree intended for the public
GitHub repository and release tarball.

## Findings

| Item | Status | Action |
|------|--------|--------|
| `certs/server.key` / `server.crt` | Present locally | gitignored + excluded from release tarball |
| `data/config.yaml` | Present locally (LAN URLs) | gitignored + excluded from release |
| `data/companion.db` | Present locally (memory) | gitignored + excluded from release |
| `.env` / API tokens in tree | None found in tracked paths | — |
| Hard-coded admin tokens | None (empty default) | — |
| Private LAN IPs in docs | Sanitized to `<STATION_LAN>` for public docs | Runtime `data/config.yaml` retains LAN values locally |
| `backups/` | Contains historical trees | gitignored; not in release tarball |
| Dependency licenses | MIT/BSD/Apache stack | See `THIRD_PARTY_NOTICES.md` |

## Residual risk

- Self-signed TLS is for trusted LAN only.
- Open LAN admin (empty token) is intentional for home lab; set `admin_token` before untrusted networks.
- Classic Web Speech may use vendor cloud speech depending on the client device.

## Verdict

**Clear for public publication** of source + docs + release package with the exclusions above.
