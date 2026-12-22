# Cardputer ADV — first hardware test checklist

This folder contains a **compile-tested + mock-verified** firmware for Ultra
2.1. It has **not been flashed or run on a device**.

## Build labels

- Firmware: `compile-tested` (`env:cardputer-adv`, PlatformIO `espressif32@6.7.0`)
- Portable modules/LAN/offline/motion/services: `mock-verified` (246 host tests)
- Device run: `untested`
- Hardware flashing: **not done** in this pass

## Hardware prep (when flashing is allowed)

- [ ] M5Stack Cardputer ADV powered, known-good with a stock sketch
- [ ] USB data cable (not charge-only)
- [ ] PlatformIO env `cardputer-adv`; verify display **240×135**
- [ ] Do **not** assume PSRAM; board profile must remain 8 MB / no PSRAM
- [ ] Back up current firmware/flash image before first flash (see `STOCK-RESTORE.md`)
- [ ] Do **not** wire live Fleet/Phantom/Bridge for the first pass
- [ ] Review `include/pocket_config.h`; keep empty for offline/mock first boot

## First boot goals (not done yet)

- [ ] Boot to 240×135 UI with top status bar, compact Pixel Bot/droid, 5-line
      reply pane, 8-bit canvas input line
- [ ] Confirm TCA8418 keyboard types into input, Backspace, Enter
- [ ] Confirm 8-bit canvas colors are legible and high-contrast at arm's length
- [ ] Confirm battery percentage/Wi-Fi indicator; no false "ONLINE" while offline
- [ ] Mock path: type `status check`; verify reply and **ONLINE mock@local**
- [ ] Mock PTT: hold `BtnA`; verify Listening state and fixture reply on release
- [ ] Mock offline: `Fn+1` → STALE; `Fn+2` reconnect stays STALE during settle
- [ ] Disconnect Wi-Fi and watch reconnect backoff (2s → 4s → …); `Fn+2` retries immediately
- [ ] Fn+8 shows key help; Fn+up/down jump scroll; Fn+left/right scroll one line; Fn+Backspace clears input; Ctrl+Backspace deletes a word
- [ ] Press Esc during a turn/PTT/TTS playback: state stops and says "Stopped."; second Enter while busy is rejected
- [ ] Display: confirm reply rows update without flicker and long replies scroll smoothly (incremental row redraw, ≥33 ms pacing)
- [ ] Verify `Fn+4` cycles Chat → Notes → Cards → Timer → Calc → Ref → Game → Queue
- [ ] Notes: add/list/delete; verify persisted to microSD if inserted, otherwise `[RAM]` shown
- [ ] Cards: add/list/reveal/review/import/export; verify persistence after reset
- [ ] Timer countdown and tone; Calc precedence/units; Ref; Game; Queue list
- [ ] Scroll long reply with `Fn+;` / `Fn+.`; Esc clears input
- [ ] `Esc` stops tone/speaker/mic active state

## Live LAN goals (only after mock checks pass)

- [ ] Set Wi-Fi SSID/pass and a test server base; CA PEM for HTTPS `:7475`
- [ ] Confirm Wi-Fi connect/reconnect and `Fn+3` live/mock toggle
- [ ] Verify device appears in server devices list with `cardputer-adv-<mac>`
- [ ] Verify top bar shows actual model/host reported by `/api/model/status`
      (expected `als-bryce-q4km@Portable`, not a hardcoded local model)
- [ ] Typed chat round-trip over LAN; verify real reply and model metadata
- [ ] Hold `BtnA` PTT: verify ES8311 mic warm-up, 100 ms chunk capture, WAV
      upload to `/api/stt`, transcript shown, chat reply, optional TTS playback
- [ ] `Fn+5` text-only: verify no `/api/speak` call and no sound
- [ ] `Esc` during playback/recording stops immediately
- [ ] Simulate server/STT failure: verify WAV queued in Queue and `sync` later
- [ ] Handoff: `Fn+6` shows code; `join CODE` on another client with same profile
- [ ] Verify no simultaneous duplicate audio/reminder loop in the pair-tab/browser
      session while handheld is active

## Storage / sensors / power (physical verification)

- [ ] microSD mounts on existing filesystem only; verify pins G12/G14/G40/G39
      and card power; firmware never formats
- [ ] With no card: boot shows RAM fallback reason; Notes/Cards work in RAM;
      with a tiny/full card: same RAM fallback (never formats)
- [ ] Remove card mid-session: writes fail visibly, no crash; reboot recovers
      `.tmp` files and RAM fallback
- [ ] Do **not** assume 128 GB card compatibility; confirm filesystem (FAT/exFAT)
      and capacity first; test bounded `/pocket` files and recovery from interrupted write
- [ ] Verify atomic `.tmp` recovery by power-cut simulation after a file edit
- [ ] Enable one motion flag at a time in `pocket_config.h`:
      pick-up wake, tilt scroll, shake-to-cancel; confirm BMI270 axes/signs
      with `M5.Imu.getAccel` and real movement; re-check accidental triggers
- [ ] Confirm battery level accuracy (G10 ADC via M5.Power), Wi-Fi current, charging
- [ ] Confirm BR/BR/CA memory headroom and heap high-water (see budgets); check TLS
      chat + PTT + TTS under Wi-Fi peak for allocation failures

## IR note

Cardputer ADV has **one IR emitter (G44 TX) and no IR receiver**. Remote
learning/capture requires extra hardware (for example an IR receiver module or
M5Stack Unit IR). IR transmit is not enabled in this build;
see `FIRMWARE-2.1.md` for the blocker and verified references.

## Out of scope for first pass

- Flashing production images
- Publishing Station homepage links
- On-device LLM inference
- Paid cloud APIs
- LoRa caps
- IR receiving without extra hardware


## First-boot checklist (one combined pass, after flashing is approved)

1. [ ] Confirm stock backup exists and firmware source/hash match
   `artifacts/REBUILD.txt` (`4bda1b495bb887f8f2e57f48e37883fab4ef514a51fac08e96c30424a155537e`).
2. [ ] Boot offline: top bar shows `ONLINE mock@local`, battery %, Wi-Fi dot,
   storage source (`microSD` or RAM fallback reason).
3. [ ] Keyboard: type, Backspace, Enter, Fn+8 help, Fn+up/down/left/right scroll,
   Fn+Backspace clear, Ctrl+Backspace delete word.
4. [ ] Offline tools: Notes add/list/delete; Cards add/reveal/review/import/export;
   Timer; Calc/units; Ref (`recovery`, `storage`, `keys`); Game; Queue list.
5. [ ] PTT mock: hold BtnA, release; verify Listening → reply; Esc stops.
6. [ ] Insert tested FAT/exFAT microSD: reboot, verify persistence after reset;
   power-cut during a note edit, reboot, verify `.tmp` recovery.
7. [ ] Configure Wi-Fi + HTTPS CA + base URL: verify `Fn+2` connect, model shows
   `als-bryce-q4km@Portable`, typed chat, PTT → STT → reply → TTS, Fn+5 text-only.
8. [ ] Disconnect Wi-Fi: verify STALE and bounded backoff; reconnect resets.
   Stop server: verify errors are explicit, no duplicate turn, PTT queued and
   `Queue → sync` succeeds after recovery.
9. [ ] Fn+6 handoff code and `join CODE` on another same-profile client.
10. [ ] Record heap high-water, battery, audio timing, and any failures for the
    next firmware pass. Do not enable motion flags until axes are confirmed.
