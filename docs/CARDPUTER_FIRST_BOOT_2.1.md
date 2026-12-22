# Cardputer ADV first-boot package — Pocket Companion Ultra v2.1.0

**Do not flash hardware in this release pass.** The firmware is compile-tested
and host-mock-verified only. No Cardputer ADV has been flashed, booted or tested.
Keep this package ready until Eric receives the device and approves a flash.

## 1. Package contents and checksum

| Item | Value |
|---|---|
| Artifact | `firmware/cardputer-adv/artifacts/pocket-samwise-cardputer-adv.bin` |
| GitHub release asset | `pocket-samwise-cardputer-adv.bin` |
| Size | 1,221,824 bytes |
| SHA-256 | `4bda1b495bb887f8f2e57f48e37883fab4ef514a51fac08e96c30424a155537e` |
| Build target | M5Stack Cardputer ADV (ESP32-S3FN8, 8 MB flash, no PSRAM) |
| Build record | `firmware/cardputer-adv/artifacts/REBUILD.txt` |
| Test record | `firmware/cardputer-adv/artifacts/RESULTS.md` (246/246 host mock tests) |
| Hardware checklist | `firmware/cardputer-adv/docs/HARDWARE-CHECKLIST.md` |
| Features / limits | `firmware/cardputer-adv/docs/FIRMWARE-2.1.md` |

Verify the downloaded file before any future flash:

```bash
sha256sum pocket-samwise-cardputer-adv.bin
# must print 4bda1b495bb887f8f2e57f48e37883fab4ef514a51fac08e96c30424a155537e
```

The binary contains the Pocket Samwise firmware for Cardputer ADV. It is not a
universal Cardputer (v1) image and must not be flashed with a generic 4 MB
board profile. There is no embedded CA certificate in the build; configure Wi-Fi,
API URL, CA PEM and token through `include/pocket_config.h` or build flags before
building a device image. Do not commit real credentials.

## 2. Device identification

Before flashing, confirm the device is **Cardputer ADV**, not the original
Cardputer:

- ESP32-S3FN8, 8 MB flash, **no PSRAM**
- 240×135 display
- TCA8418 keyboard and trackpad/button layout of the ADV
- ES8311 audio codec
- BMI270 IMU (ADV only)
- microSD slot
- Stamp-S3A form factor and ADV silkscreen
- Use a data-capable USB-C cable and charge the battery before any flash

The build uses PlatformIO env `cardputer-adv`, board `esp32-s3-devkitc-1`,
platform `espressif32@6.7.0`, partitions `default_8MB.csv`. Those are recorded in
`firmware/cardputer-adv/artifacts/REBUILD.txt`.

## 3. Stock firmware backup and restore method

Do this before any flash (only when authorized):

1. Record what stock firmware is installed (demo name/version) and take a photo
   of the boot screen if useful.
2. Back up the current flash image if possible using esptool with the correct
   flash size (8 MB), for example:
   `esptool.py --chip esp32s3 --port /dev/ttyACM0 read_flash 0x0 0x800000 stock-backup.bin`
   (replace the port; verify the dump reads consistently before relying on it).
3. Save the official M5Stack Cardputer-Adv stock firmware or Arduino example for
   the exact hardware revision from M5Stack docs or M5Burner.
4. Do not format the microSD card; back up `/pocket` if the card has data.

To restore stock firmware later (only when authorized):

- **PlatformIO / Arduino:** open the official Cardputer-Adv example/demo with
  the matching M5Stack Arduino board package (board option **M5Cardputer**) and
  upload over USB.
- **M5Burner / vendor image:** flash the official Cardputer-Adv `.bin` with
  M5Burner or esptool using M5Stack's Cardputer-Adv instructions.
- **esptool example** (adjust port and offset to match the downloaded stock
  release; erase only if the stock image does not boot):

```bash
esptool.py --chip esp32s3 --port /dev/ttyACM0 erase_flash
esptool.py --chip esp32s3 --port /dev/ttyACM0 write_flash 0x0 <official-cardputer-adv-stock.bin>
```

- Official Arduino setup: https://docs.m5stack.com/en/arduino/m5cardputer/program
- Official product page: https://docs.m5stack.com/en/core/Cardputer-Adv
- Full source procedure: `firmware/cardputer-adv/docs/STOCK-RESTORE.md`

If the device boot-loops after a future flash, restore stock with the steps above.
Do not format the card. Firmware upload is **not** run by v2.1.0 release checks.

## 4. Display and keyboard checklist

- [ ] Boots to the 240×135 UI with top status bar, compact Pixel Bot/droid,
      5-line reply pane and input line; no boot loop.
- [ ] Battery %, Wi-Fi dot and storage source (`microSD` or RAM fallback reason)
      show correctly; no false `ONLINE` while offline.
- [ ] Canvas colors are legible at arm's length; reply rows update without
      flicker and long replies scroll with the ≥33 ms frame pacing.
- [ ] Type text; Backspace edits; Enter sends.
- [ ] `Fn+8` shows key help.
- [ ] `Fn+4` cycles Chat → Notes → Cards → Timer → Calc → Ref → Game → Queue.
- [ ] `Fn+↑/↓` jump top/bottom; `Fn+←/→` scroll one line; `Fn+;` / `Fn+.` scroll.
- [ ] `Fn+Backspace` clears input; `Ctrl+Backspace` deletes a word.
- [ ] `Fn+5` toggles text-only (no automatic TTS). `Fn+7` checks model/status.
- [ ] `Esc` stops mic/speaker/turn state; `Fn+1` disconnects, `Fn+2` retries,
      `Fn+3` toggles offline/mock.

## 5. Wi-Fi and server connection checklist

- [ ] Configure `POCKET_WIFI_SSID`, `POCKET_WIFI_PASS`,
      `POCKET_API_BASE=https://10.0.0.202:7475`, the LAN CA PEM in
      `POCKET_API_CA_CERT`, and an optional token in `POCKET_API_TOKEN` before
      the build. Keep defaults empty for the first offline/mock boot.
- [ ] Wi-Fi connects; device registers as `cardputer-adv-<mac>`.
- [ ] Top bar shows actual model/host from `/api/model/status`:
      `als-bryce-q4km@Portable`, not a hardcoded local model.
- [ ] Typed chat round-trip over LAN returns a real reply and model metadata.
- [ ] Disconnect Wi-Fi: status becomes STALE and reconnect backoff is bounded
      (2 s → 4 s → … capped at 60 s); `Fn+2` retries immediately; success resets
      the backoff.
- [ ] Stop server or busy response: error is explicit, no duplicate chat turn.
- [ ] `Fn+6` shows a handoff code; `join CODE` works on another same-profile
      client. Live pair-tab/handheld conflict remains a physical check.

## 6. PTT and audio checklist

- [ ] Hold `BtnA`: Listening state starts; release sends bounded WAV to
      `/api/stt`, shows transcript, sends chat and optionally speaks.
- [ ] ES8311 mic warm-up, 100 ms chunks, 2 s max capture and gain are usable.
- [ ] TTS playback is audible and clear; playback buffer stays within the
      documented budget; `Fn+5` text-only makes no `/api/speak` call.
- [ ] `Esc` during recording or playback stops immediately.
- [ ] STT/server failure queues a bounded PTT WAV; `Queue → sync` sends it once
      after recovery.
- [ ] Measure and record heap high-water, turn latency and audio timing. Static
      RAM + canvas leaves about 105 KB before Wi-Fi/lwIP/TLS runtime heaps; an
      HTTPS PTT/TTS turn may be tight and must be measured on hardware.
- [ ] Known limit: HTTP calls are synchronous inside the single bounded turn
      gate, so the UI can pause during a network call. True streaming is future
      work; do not claim it now.

## 7. microSD checklist

- [ ] Insert a FAT/exFAT card with at least 16 MB free. Firmware mounts only an
      existing filesystem and **never formats**.
- [ ] Verify mount pins/card power (G12/G14/G40/G39) on the physical ADV.
- [ ] Notes/cards/voice queue persist on card across a normal reboot.
- [ ] No card: boot shows RAM fallback reason, offline tools work in RAM, and
      pending RAM-only data is lost on power-off.
- [ ] Tiny/full card or failed mount: RAM fallback message is visible; no format.
- [ ] Remove card mid-session: writes fail visibly, no crash; reboot recovers
      leftover `.tmp` files and RAM fallback.
- [ ] Test the 128 GB card only after confirming filesystem and capacity; do not
      assume compatibility. Confirm bounded `/pocket` files and interrupted-write
      recovery (power cut during an edit).
- [ ] Save offline reference commands `ref storage`, `ref recovery`, `ref keys`.

## 8. IMU / motion checklist

- [ ] Motion is **off by default**. Do not enable until axes are confirmed.
- [ ] Enable one build flag at a time in `include/pocket_config.h`: pick-up wake,
      tilt scroll, shake-to-cancel.
- [ ] Confirm BMI270 axis signs with real movement (`M5.Imu.getAccel`) and check
      accidental triggers; keep disabled if unreliable.
- [ ] Confirm battery ADC accuracy, Wi-Fi current, charging behavior and runtime
      heap high-water during TLS chat + PTT + TTS.
- [ ] IR note: Cardputer ADV has one IR emitter (G44 TX) and **no IR receiver**;
      IR transmit is not enabled in this build.

## 9. What is not claimed

No flash, boot, display, keyboard, audio, microSD/128 GB, BMI270, TLS CA or
power measurement was done on physical hardware in this pass. All firmware
claims are compile-only or host-mock/simulator verification. Record every
physical result and any failure for the next firmware pass.
