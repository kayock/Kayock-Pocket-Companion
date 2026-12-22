# Build target verification — Cardputer ADV

Checked 2026-12-22 against official M5Stack documentation and the vendored
M5Cardputer/M5Unified/M5GFX sources.

## Official hardware (Cardputer-Adv)

Sources:
- https://docs.m5stack.com/en/core/Cardputer-Adv
- https://docs.m5stack.com/en/arduino/m5cardputer/imu
- https://docs.m5stack.com/en/arduino/m5cardputer/speaker
- https://docs.m5stack.com/en/arduino/m5cardputer/program
- https://m5stack.oss-cn-shenzhen.aliyuncs.com/resource/docs/static/pdf/static/en/core/Cardputer-Adv.pdf

| Item | Official value |
|------|----------------|
| Core | Stamp-S3A, ESP32-S3FN8 @ 240 MHz, dual-core LX7 |
| Flash | 8 MB in-package |
| PSRAM | **None** on Stamp-S3A / Cardputer-Adv |
| Display | ST7789V2 1.14", **240 × 135** |
| LCD pins | G38 BL, G33 RST, G34 RS, G35 DAT, G36 SCK, G37 CS |
| Keyboard | 56 keys, **TCA8418RTWR** on G8 SDA / G9 SCL / G11 INT |
| Audio codec | ES8311 on G8/G9; I2S BCLK G41, LRCK G43, DIN G42, DOUT G46 |
| Speaker | NS4150B amp + 1 W speaker; 3.5 mm jack disables speaker when inserted |
| Microphone | MEMS mic (ES8311 ADC path) |
| IMU | **BMI270** on G8/G9 (M5Unified `Imu` class; ADV only) |
| microSD | SPI 1-bit: CS G12, MOSI G14, CLK G40, MISO G39 |
| IR | **1 × IR emitter only**, G44 TX. **No IR receiver** on board. |
| Battery | 1500 mAh per official spec page (some shop pages list 1750 mAh) |
| User button | `BtnA` on GPIO 0 (M5GFX board spec) |

Original Cardputer uses Stamp-S3 and a 74HC138 keyboard matrix, not TCA8418.
This firmware is ADV-only (`POCKET_SAMWISE_TARGET_CARDPUTER_ADV`).

## Official software target

Official Cardputer-Adv PlatformIO snippet:

```ini
platform = espressif32@6.7.0
board = esp32-s3-devkitc-1
framework = arduino
upload_speed = 1500000
build_flags =
    -DESP32S3
    -DCORE_DEBUG_LEVEL=5
    -DARDUINO_USB_CDC_ON_BOOT=1
    -DARDUINO_USB_MODE=1
lib_deps =
    M5Cardputer=https://github.com/m5stack/M5Cardputer
```

This project keeps that target with explicit safety flags:

- `board = esp32-s3-devkitc-1` — PlatformIO reports ESP32-S3, **8 MB flash, no PSRAM**
- `board_build.partitions = default_8MB.csv`
- `BOARD_HAS_PSRAM=0`
- USB CDC on boot (`ARDUINO_USB_CDC_ON_BOOT=1`, `ARDUINO_USB_MODE=1`)
- `M5Cardputer` library 1.1.1 (bundles keyboard/ADV support, M5Unified/M5GFX/IRremote)

## What this firmware compiles

- ADV-specific display, keyboard, ES8311 audio, BMI270 IMU via M5Cardputer/M5Unified
- Wi-Fi + HTTP(S) client (`WiFi`, `HTTPClient`, `WiFiClientSecure`) with CA-verified HTTPS only
- microSD via built-in `SD`/`SPI` using the official ADV pins. The card is mounted only if
  an existing filesystem is present; the firmware **never formats** a card.
- Host-tested portable modules: `offline_tools`, `lan_api`, `motion`

## Not used / not claimed

- Original Cardputer 4 MB PlatformIO default
- PSRAM-enabled ESP32-S3 boards
- On-device LLM inference (multi-billion-parameter models stay on lab workers)
- IR receive (hardware absent); IR transmit on G44 is not enabled in this build
- Hardware flashing or live-device validation in this pass
