# Stock restore / safe flashing procedure (Cardputer ADV)

No flashing was done in this pass. Use this procedure only when a later pass is
authorized and the hardware checklist is complete.

## Before flashing anything

1. Confirm the device is **Cardputer ADV** (Stamp-S3A, 8 MB flash, no PSRAM,
   240×135 display, TCA8418 keyboard, ES8311 audio, BMI270 IMU).
2. Use a data-capable USB-C cable. Charge the battery enough for flashing.
3. Back up the current device firmware if possible. For a factory/stock image,
   download the official M5Stack Cardputer-Adv firmware/demo for the exact
   hardware revision from M5Stack documentation or M5Burner.
4. Record what was on the device (stock demo name/version) before replacing it.

## Build this firmware (compile only)

```bash
cd /home/kayock/Projects/pocket-samwise-adv-fw
./scripts/rebuild.sh
# artifact: artifacts/pocket-samwise-cardputer-adv.bin
# check: artifacts/REBUILD.txt (sha256, timestamp) and artifacts/RESULTS.md
```

## Flash this firmware (when authorized)

PlatformIO upload (compile + flash; **not run in this pass**):

```bash
cd /home/kayock/Projects/pocket-samwise-adv-fw
PLATFORMIO_CORE_DIR="$PWD/.platformio" .venv/bin/pio run -e cardputer-adv -t upload
```

Or with esptool (flash offset 0x0 for merged bootloader+partitions+app image if
using merged bin; otherwise follow PlatformIO's generated flash command in the
build output). Do **not** use a generic board `m5stack-cardputer` 4 MB profile;
the ADV target is `esp32-s3-devkitc-1` with `default_8MB.csv` and no PSRAM.

## Restore stock firmware (when authorized)

Use one of these, depending on what was saved before flashing:

- **PlatformIO / Arduino**: open the official Cardputer-Adv example/demo in the
  matching M5Stack Arduino board package (board option **M5Cardputer**) and
  upload over USB. Or flash the official vendor demo `.bin` with M5Burner /
  esptool using M5Stack's Cardputer-Adv instructions.
- **esptool example** (adjust port and official image path/offset to match the
  downloaded stock release; erase only if the stock image does not boot):

```bash
esptool.py --chip esp32s3 --port /dev/ttyACM0 erase_flash
esptool.py --chip esp32s3 --port /dev/ttyACM0 write_flash 0x0 <official-cardputer-adv-stock.bin>
```

- Official Arduino setup: https://docs.m5stack.com/en/arduino/m5cardputer/program
- Official product page: https://docs.m5stack.com/en/core/Cardputer-Adv

## First boot after any flash

Follow `docs/HARDWARE-CHECKLIST.md`. Start with `include/pocket_config.h` Wi-Fi
empty (offline/mock), verify UI/keyboard/offline tools, then enable LAN settings
and validate HTTPS + CA certificate + model/host display. Do not format the
microSD card; back up `/pocket` before any migration.
