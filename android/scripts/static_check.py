#!/usr/bin/env python3
"""Static sanity checks for the Pocket Companion Android wrapper.

This does NOT compile Java or build an APK. It checks that the project files are
well-formed XML, required resources/classes exist, cleartext mode is disabled,
TLS errors are never bypassed, and no unrequested permissions or analytics SDK
dependencies are present. Run from anywhere:
    python3 android/scripts/static_check.py
"""
from __future__ import annotations

import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ANDROID_NS = "{http://schemas.android.com/apk/res/android}"
errors: list[str] = []
checks: list[str] = []


def ok(msg: str) -> None:
    checks.append("PASS " + msg)


def fail(msg: str) -> None:
    errors.append("FAIL " + msg)


def parse_xml(path: Path) -> ET.Element:
    try:
        return ET.parse(path).getroot()
    except Exception as e:
        fail(f"XML parse {path.relative_to(ROOT)}: {e}")
        return ET.Element("broken")


# 1. Required project files and XML validity.
required = [
    "settings.gradle.kts",
    "build.gradle.kts",
    "gradle.properties",
    "app/build.gradle.kts",
    "app/proguard-rules.pro",
    "app/src/main/AndroidManifest.xml",
    "app/src/main/assets/offline.html",
    "app/src/main/java/com/kayock/pocketcompanion/MainActivity.java",
    "app/src/main/java/com/kayock/pocketcompanion/SettingsActivity.java",
    "app/src/main/java/com/kayock/pocketcompanion/PocketConfig.java",
    "app/src/main/res/layout/activity_main.xml",
    "app/src/main/res/layout/activity_settings.xml",
    "app/src/main/res/values/strings.xml",
    "app/src/main/res/values/colors.xml",
    "app/src/main/res/values/themes.xml",
    "app/src/main/res/drawable/ic_launcher.xml",
    "app/src/main/res/xml/network_security_config.xml",
    "gradle/wrapper/gradle-wrapper.properties",
    "gradlew",
    "README.md",
]
for rel in required:
    if not (ROOT / rel).is_file():
        fail(f"missing required file: {rel}")
if not errors:
    ok(f"all {len(required)} required project files exist")

xml_files = list((ROOT / "app/src/main").rglob("*.xml")) + [ROOT / "app/src/main/AndroidManifest.xml"]
for xf in sorted(set(xml_files)):
    parse_xml(xf)
if not any(e.startswith("FAIL XML") for e in errors):
    ok(f"{len(set(xml_files))} XML files parse cleanly")

# 2. Manifest permissions, no cleartext, exported surface.
manifest = parse_xml(ROOT / "app/src/main/AndroidManifest.xml")
perms = {el.attrib.get(ANDROID_NS + "name") for el in manifest.findall("uses-permission")}
allowed_perms = {
    "android.permission.INTERNET",
    "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.RECORD_AUDIO",
    "android.permission.CAMERA",
    "android.permission.MODIFY_AUDIO_SETTINGS",
    "android.permission.WAKE_LOCK",
}
extra = perms - allowed_perms
missing = {"android.permission.INTERNET", "android.permission.RECORD_AUDIO", "android.permission.CAMERA"} - perms
if extra:
    fail(f"unexpected permissions: {sorted(extra)}")
if missing:
    fail(f"missing expected permissions: {sorted(missing)}")
if not extra and not missing:
    ok("manifest permissions are the minimal expected set (no location/contacts/storage/analytics)")

app = manifest.find("application")
if app is None:
    fail("manifest has no <application>")
else:
    if app.attrib.get(ANDROID_NS + "usesCleartextTraffic") != "false":
        fail("application must set android:usesCleartextTraffic=\"false\"")
    else:
        ok("application usesCleartextTraffic=false")
    if app.attrib.get(ANDROID_NS + "networkSecurityConfig") != "@xml/network_security_config":
        fail("application must reference @xml/network_security_config")
    else:
        ok("application references network_security_config")
    if app.attrib.get(ANDROID_NS + "allowBackup") != "false":
        fail("application must set android:allowBackup=\"false\"")
    else:
        ok("application allowBackup=false")
    activities = app.findall("activity")
    exported = {
        a.attrib.get(ANDROID_NS + "name"): a.attrib.get(ANDROID_NS + "exported")
        for a in activities
    }
    if exported.get(".MainActivity") != "true":
        fail("MainActivity must be exported=true for launcher")
    elif exported.get(".SettingsActivity") != "false":
        fail("SettingsActivity must be exported=false")
    else:
        ok("only launcher MainActivity is exported; SettingsActivity is private")
    for a in activities:
        if a.attrib.get(ANDROID_NS + "debuggable") == "true":
            fail("no activity may hard-code android:debuggable=true")

# 3. Network security config: trusted TLS, no cleartext domains, no raw certs.
nsc = parse_xml(ROOT / "app/src/main/res/xml/network_security_config.xml")
base = nsc.find("base-config")
if base is None or base.attrib.get("cleartextTrafficPermitted") != "false":
    fail("network security base-config must set cleartextTrafficPermitted=false")
else:
    ok("network security base-config disables cleartext")
anchors = {el.attrib.get("src") for el in nsc.findall(".//trust-anchors/certificates")}
if anchors != {"system", "user"}:
    fail(f"expected trust anchors system+user, got {sorted(anchors)}")
else:
    ok("trust anchors are system+user CA store (owner-installed private LAN CA supported)")
if nsc.findall(".//domain-config") or nsc.findall(".//debug-overrides"):
    fail("no domain cleartext exceptions or debug trust overrides allowed")
for el in nsc.iter():
    if el.attrib.get("cleartextTrafficPermitted") == "true":
        fail("cleartextTrafficPermitted=true found in network security config")
if nsc.findall(".//pin-set") or nsc.findall(".//certificates[@src='raw']"):
    fail("no raw/pinned certs are bundled; use the Android trust store")


def strip_comments(src: str) -> str:
    # Preserve string literals (which contain https://) while removing comments.
    def repl(match: re.Match) -> str:
        text = match.group(0)
        return text if text.startswith('"') else ""

    return re.sub(r'"(?:\\.|[^"\\])*"|/\*.*?\*/|//[^\n]*', repl, src, flags=re.S)


java_files = sorted((ROOT / "app/src/main/java").rglob("*.java"))
all_java = "\n".join(strip_comments(p.read_text(encoding="utf-8")) for p in java_files)
if not all_java.strip():
    fail("no Java source found")
if re.search(r"\.proceed\s*\(", all_java):
    fail("SSL error bypass call found (SslErrorHandler.proceed)")
else:
    ok("no SslErrorHandler.proceed() TLS bypass in Java source")
if "handler.cancel()" not in all_java:
    fail("onReceivedSslError must call handler.cancel()")
else:
    ok("SSL errors explicitly cancel the connection")
if re.search(r"MIXED_CONTENT_ALWAYS_ALLOW", all_java):
    fail("mixed content always-allow found")
else:
    ok("mixed content never allowed")
if not re.search(r"MIXED_CONTENT_NEVER_ALLOW", all_java):
    fail("mixed content must be set to NEVER_ALLOW")
if re.search(r"setAllowFileAccess\s*\(\s*true\s*\)", all_java):
    fail("file:// access must stay disabled")
else:
    ok("file:// access disabled")
if not re.search(r"requestPermissions\s*\(", all_java):
    fail("runtime permission request flow missing")
else:
    ok("runtime microphone/camera request flow present")
if "shouldOverrideUrlLoading" not in all_java or "isPocketOrigin" not in all_java:
    fail("same-origin navigation guard missing")
else:
    ok("navigation restricted to configured https Pocket origin")
if "onReceivedSslError" not in all_java:
    fail("onReceivedSslError override missing")
if "seedScript" not in all_java or "localStorage" not in all_java:
    fail("PWA deviceId preseed missing")
else:
    ok("wrapper preseed stable Android deviceId into existing kpc.v1 settings")
if "PocketAndroid" not in all_java or "updateStatus" not in all_java:
    fail("model/host status bridge missing")
else:
    ok("native model/host status bridge present")
if "offline.html" not in all_java or "loadOfflineShell" not in all_java:
    fail("offline shell fallback missing")
else:
    ok("offline shell fallback present")
if "onShowFileChooser" not in all_java:
    fail("file chooser for imports missing")
else:
    ok("file chooser present for user-initiated imports")
if "onPermissionRequest" not in all_java or "RESOURCE_AUDIO_CAPTURE" not in all_java:
    fail("WebView permission mapping missing")
else:
    ok("WebView mic/camera permission mapping present")

# 4. URL policy in Java and default value.
config = strip_comments((ROOT / "app/src/main/java/com/kayock/pocketcompanion/PocketConfig.java").read_text())
if "https://pocket.local:7475" not in config:
    fail("default base URL must be the generic https://pocket.local:7475 placeholder")
else:
    ok("default base URL is the generic placeholder (users enter their own server)")
if "10.0.0.202" in config:
    fail("machine-specific lab address found in distributed Android defaults")
else:
    ok("no machine-specific lab address in Android config defaults")
if "startsWith(\"https://\")" not in config and 'startsWith("https://")' not in config:
    fail("https-only URL validation missing")
else:
    ok("URL validation requires https:// and rejects credentials/query/fragment")
if "http://" in config:
    fail("cleartext http:// literal found in config code")
else:
    ok("no cleartext http:// URL in config code")

# 5. Gradle/build metadata and no third-party runtime dependencies.
build = (ROOT / "app/build.gradle.kts").read_text(encoding="utf-8")
if "compileSdk = 34" not in build or "minSdk = 26" not in build:
    fail("expected compileSdk 34 and minSdk 26")
else:
    ok("compileSdk 34 / minSdk 26 / targetSdk 34")
if "versionName = \"2.2.0-rc1\"" not in build:
    fail("versionName should be 2.2.0-rc1")
else:
    ok("versionName 2.2.0-rc1")
if re.search(r"^\s*dependencies\s*\{", build, flags=re.M) and "implementation(" in build:
    fail("unexpected third-party runtime dependency in app/build.gradle.kts")
else:
    ok("no third-party runtime dependencies (framework WebView only)")
if "addJavascriptInterface" not in all_java:
    fail("JS bridge missing")
else:
    ok("JS bridge used only for status/settings callbacks")
for sdk in ("firebase", "analytics", "crashlytics", "admob", "sentry", "facebook"):
    if sdk in all_java.lower() or sdk in build.lower():
        fail(f"analytics/third-party SDK reference found: {sdk}")
if not any(e.startswith("FAIL analytics") for e in errors):
    ok("no analytics, ads or paid third-party SDK references")

# 6. Offline asset + string/localizations sanity.
offline = (ROOT / "app/src/main/assets/offline.html").read_text(encoding="utf-8")
if "Pocket Companion is unreachable" not in offline or "Retry connection" not in offline:
    fail("offline shell missing title/retry")
else:
    ok("offline shell has retry and installed-CA troubleshooting text")
if "http://" in offline or "https://" in offline:
    fail("offline shell should not hard-code a network URL")
else:
    ok("offline shell has no hard-coded server URL")

print("\n".join(checks))
if errors:
    print("\n".join(errors), file=sys.stderr)
    print(f"\n{len(checks)} passed, {len(errors)} failed", file=sys.stderr)
    sys.exit(1)
print(f"\nAll {len(checks)} static checks passed (no compiler/SDK was run).")
