# Cardputer Life Modes — Compact Protocol (documentation only)

Pocket Companion 2.3 exposes a read-only Life Modes command map for later
Cardputer firmware integration. **No firmware was flashed or changed and no
hardware is required** for this release. Existing Cardputer chat/PTT,
handoff, offline tools and compile-only ADV firmware remain compatible and
unchanged.

## Protocol

`GET /api/life/modes` returns:

```json
{
  "ok": true,
  "engine_version": "2.3.0-rc1",
  "modes": [
    {"id": "kitchen", "commands": ["next", "back", "repeat", "timer <name> <min>", "servings <n>", "search <q>"]}
  ],
  "cardputer": {
    "protocol": "kpc-life-mode/1",
    "compact": true,
    "hardware_required": false,
    "note": "Documented command protocol for later firmware integration; no hardware is flashed or required."
  }
}
```

The protocol id is `kpc-life-mode/1`. Commands are the same natural-language
intents the browser engine routes through `KPCModes.handleVoice(text)`; a
future firmware can send them as short text lines over the existing LAN chat
channel, or map keys to them locally.

## Compact command map

| Mode | Compact commands |
|---|---|
| Bedtime | `play`, `pause`, `timer <min>`, `story <n>`, `ambient <name>` |
| Desk | `focus <min>`, `briefing`, `lab`, `status`, `stop` |
| Thinking | `idea <text>`, `question`, `export`, `clear` |
| Kitchen | `next`, `back`, `repeat`, `timer <name> <min>`, `servings <n>`, `search <q>` |
| Dining | `meal <name>`, `bite`, `sip`, `cheers`, `camera` |
| Party | `play`, `pause`, `trivia`, `joke`, `cheer` |
| Movie Night | `start <min>`, `pause`, `snack`, `exit` |
| Study Buddy | `quiz`, `card`, `again`, `hard`, `good`, `easy`, `progress` |
| Stargazer | `time`, `location <lat> <lon>`, `planet`, `constellation <name>` |
| Adventure | `roll <n>d<s>`, `save`, `load`, `new`, `note <text>` |
| Pet Companion | `pet`, `treat`, `play`, `name <name>` |
| Date Night | `start`, `pause`, `card`, `game`, `music`, `quit` |

## Compact screen layout (240×135 class)

- **Launcher:** 4×3 grid of 12 cells (icon + 2–4 character label). Left/right/up/down
  moves; `Enter`/`Space` opens; `Esc` closes.
- **Mode header:** 18–22 px row with mode icon + name and a right-side `Face`
  hint (`F`) and `Exit` hint (`Esc`/`X`).
- **Content:** single-column scroll; one primary action pinned to the bottom
  row. Secondary actions move to a `More` overlay so touch targets and text
  stay readable on the 240×135 display.
- **Corner companion:** while a mode panel is open on larger screens, Pocket
  shrinks to a corner face; on Cardputer the header icon keeps the companion
  identity and `F` toggles the full face.
- **Touch/keyboard parity:** every compact command should be reachable from
  the keyboard without voice. Voice remains optional.
- **State:** the same saved profile/device preferences and mode state JSON via
  `/api/life/prefs` and `/api/life/state`; no hardware-specific storage or
  credentials are introduced.
- **Privacy:** microphone/camera (Party/Dining/Pet) must remain opt-in and
  visibly indicated; Stargazer location stays local by default.

## Integrator notes

- Keep commands short and lowercase; unknown commands return no state change.
- Do not poll `/api/life/modes` more than once per boot; it is static.
- Do not add Station inference fallback: chat-dependent commands use the
  existing LAN worker path and show the actual model/host.
- See the existing Cardputer docs (`CARDPUTER_ADV.md`,
  `CARDPUTER_FIRST_BOOT_2.1.md`) for transport, TLS and flashing rules.
