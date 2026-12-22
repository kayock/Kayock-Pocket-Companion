#pragma once

// Compile-time configuration for Pocket Samwise on Cardputer ADV.
// Leave POCKET_WIFI_SSID empty to boot in offline/mock mode (no network).
// Do not commit real Wi-Fi passwords or API tokens to shared repositories.

#ifndef POCKET_WIFI_SSID
#define POCKET_WIFI_SSID ""
#endif
#ifndef POCKET_WIFI_PASS
#define POCKET_WIFI_PASS ""
#endif

// Ultra server base URL. Production uses HTTPS on :7475 with the LAN certificate.
// HTTPS requires POCKET_API_CA_CERT (PEM) below; the firmware never calls
// setInsecure(). An explicitly configured LAN HTTP listener can be used instead.
#ifndef POCKET_API_BASE
#define POCKET_API_BASE "https://10.0.0.202:7475"
#endif
#ifndef POCKET_API_TOKEN
#define POCKET_API_TOKEN ""
#endif
#ifndef POCKET_API_CA_CERT
#define POCKET_API_CA_CERT ""
#endif

#ifndef POCKET_DEVICE_NAME
#define POCKET_DEVICE_NAME "Pocket Samwise"
#endif
#ifndef POCKET_PROFILE_ID
#define POCKET_PROFILE_ID "default"
#endif
#ifndef POCKET_TZ_OFFSET_MIN
#define POCKET_TZ_OFFSET_MIN 0
#endif

// Offline clock fallback: fixed base epoch plus millis until NTP/server sync.
// 2026-12-22 00:00:00 UTC.
#ifndef POCKET_CLOCK_BASE_EPOCH
#define POCKET_CLOCK_BASE_EPOCH 1797897600ULL
#endif

// Optional motion gestures are OFF unless enabled in settings.
#ifndef POCKET_ENABLE_PICKUP_WAKE
#define POCKET_ENABLE_PICKUP_WAKE 0
#endif
#ifndef POCKET_ENABLE_TILT_SCROLL
#define POCKET_ENABLE_TILT_SCROLL 0
#endif
#ifndef POCKET_ENABLE_SHAKE_CANCEL
#define POCKET_ENABLE_SHAKE_CANCEL 0
#endif
