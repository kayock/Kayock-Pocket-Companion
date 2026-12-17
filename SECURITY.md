# Security notes

- Do not commit `certs/*.key`, `data/config.yaml`, or `data/*.db`.
- Optional `auth.admin_token` protects admin config and fact deletion.
- The HTTP/HTTPS listeners bind `0.0.0.0` for LAN use — place behind firewall / Tailscale as needed.
- No shell, systemd, or arbitrary filesystem write APIs are exposed to browsers.
- Camera frames are processed in-browser by default; enrollment embeddings stay on Station SQLite when used.
- Self-signed TLS is for LAN Safari mic/camera only — replace with your LAN CA if you have one.
