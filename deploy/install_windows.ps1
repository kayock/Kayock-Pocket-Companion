# Pocket Companion 2.2 — Windows standalone installer (PowerShell).
# Requires Python 3.10+ and OpenSSL (optional for certificate creation; Git for Windows
# ships openssl). Runs the app in the foreground; no Windows service is installed.
# Run from an elevated or normal PowerShell in the project folder:
#   powershell -ExecutionPolicy Bypass -File .\deploy\install_windows.ps1
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $Root

$py = Get-Command python -ErrorAction SilentlyContinue
if (-not $py) { throw "Python 3.10+ is required. Install it from python.org and enable 'Add to PATH'." }
python -c "import sys; raise SystemExit(0 if sys.version_info >= (3,10) else 1)"
if ($LASTEXITCODE -ne 0) { throw "Python 3.10 or newer is required." }

New-Item -ItemType Directory -Force -Path "$Root\data","$Root\certs","$Root\backups" | Out-Null
if (-not (Test-Path "$Root\data\config.yaml")) {
  Copy-Item "$Root\config.portable.example.yaml" "$Root\data\config.yaml"
  Write-Host "Created generic data\config.yaml"
} else {
  Write-Host "Existing data\config.yaml preserved."
}

if (-not (Test-Path "$Root\.venv\Scripts\python.exe")) {
  python -m venv "$Root\.venv"
}
& "$Root\.venv\Scripts\python.exe" -m pip install -q -r "$Root\requirements.txt"

$cert = "$Root\certs\server.crt"
$key = "$Root\certs\server.key"
if (-not (Test-Path $cert) -or -not (Test-Path $key)) {
  $openssl = Get-Command openssl -ErrorAction SilentlyContinue
  if ($openssl) {
    Write-Host "Generating self-signed HTTPS certificate for localhost, this PC and its LAN IP(s)..."
    $san = "DNS:localhost,DNS:$env:COMPUTERNAME,IP:127.0.0.1"
    try {
      $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
        Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
        Select-Object -ExpandProperty IPAddress -Unique
      foreach ($ip in $ips) { $san += ",IP:$ip" }
    } catch { Write-Warning "Could not detect LAN IP addresses; certificate includes localhost/127.0.0.1 only." }
    if ($env:KPC_CERT_SAN) { $san += ",$($env:KPC_CERT_SAN)" }
    & openssl req -x509 -newkey rsa:2048 -nodes -keyout $key -out $cert -days 825 `
      -subj "/CN=Pocket-Companion" -addext "subjectAltName=$san" | Out-Null
    Write-Host "Certificate created at certs\server.crt with SAN: $san"
    Write-Host "Trust certs\server.crt on phones/tablets and in the Windows certificate store (never bypass TLS)."
  } else {
    Write-Warning "OpenSSL not found. Create certs\server.key and certs\server.crt, or run HTTP only."
  }
}

& "$Root\.venv\Scripts\python.exe" "$Root\scripts\diagnose.py" --root "$Root"
Write-Host ""
Write-Host "Start Pocket with:"
Write-Host "  $Root\.venv\Scripts\python.exe $Root\run.py"
Write-Host "HTTP:  http://127.0.0.1:7474/setup"
if (Test-Path $cert) {
  Write-Host "HTTPS: https://127.0.0.1:7475/setup (run run_tls.py in a second terminal; use your LAN IP for phones/tablets)."
} else {
  Write-Host "HTTPS not set up; HTTP only for local use."
}
Write-Host "No system service was installed. For always-on use, create a Task Scheduler task at logon."
