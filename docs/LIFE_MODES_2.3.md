# Life Modes — Pocket Companion 2.3

Life Modes are twelve focused experiences that live on top of the existing
face-first companion. Pocket stays in the corner while a mode uses the screen,
and all existing faces, voices, memories, games and commands keep working.

## Opening a mode

| Method | Action |
|---|---|
| Touch / click | Tap **✦ Modes** on the main face |
| Keyboard | `M` opens the launcher, `Esc` closes it, `1`–`9` pick a visible card |
| Keyboard | `F` toggles full face while a mode is active |
| Voice | "open life modes", "open kitchen mode", or any mode name ("open bedtime mode", "start date night") |
| In-mode voice | Mode-specific commands such as "next", "back", "repeat", "bite", "sip", "cheers", "roll d20", "timer 10 minutes", "set a sleep timer for 20 minutes" |
| Voice exit | "exit mode", "leave kitchen mode" |

While a mode is open, Pocket is a small animated corner companion (108 px on
desktop, 88 px on small screens). Tap the corner face, the **Full face**
button, or press `F` to see the full-screen face; the mode keeps running. Use
the return chip ("↩ Return to … mode") or `F` to come back.

**Exit mode** leaves the mode and releases its timers, camera, audio, speech
and other resources. Switching directly to another mode also releases the
previous mode cleanly.

## Modes at a glance

| Mode | What it does | Voice examples |
|---|---|---|
| Bedtime | Soft stories, original lullabies, ambient beds, sleep timer | "set sleep timer for 20 minutes", "story 2" |
| Desk | Clock, focus timer, reminders, lab readiness, briefing | "focus 25", "briefing", "stop" |
| Thinking | Brainstorming prompts, idea board, notes, Markdown export | "idea quiet morning", "new question", "export" |
| Kitchen | Recipes, steps, timers, servings, pantry, substitutions, shopping list, import | "next", "back", "repeat", "timer sauce 10", "servings 4" |
| Dining | Pretend meal, bites/sips, virtual cheers, opt-in meal guess | "bite", "sip", "cheers", "meal dinner" |
| Party | Music-reactive demo, trivia, jokes, group play, cheers | "trivia", "joke", "cheer", "stop" |
| Movie Night | Countdown, quiet mode, optional snack reminders | "start 90", "pause", "snack", "say time left" |
| Study Buddy | Flashcards, quizzes, spaced repetition, progress | "quiz", "again", "good", "progress" |
| Stargazer | Red-lit offline sky map, manual location/time, predictions | "location 40 -105", "planets", "show Orion" |
| Adventure | Dice, original branching campaigns, character, notes/saves | "roll 2d6", "save", "new" |
| Pet Companion | Animated cat/dog, care actions, confirmed name, opt-in guess | "pet", "treat", "play", "name Mochi" |
| Date Night | Candlelight, original instrumental loops, cards, game for two, quiet setting | "start", "pause", "card", "game", "quit" |

## Preferences and saved state

Each mode keeps its own state (for example, the active recipe and timers,
idea board, flashcard progress, character sheet or campaign save, stargazer
location and time). State is saved locally per device and synced to the
server under a **profile id** and **device id**, so two devices or two people
on one device do not overwrite each other's preferences.

Server endpoints (all local to the companion app):

- `GET /api/life/modes` — mode list and compact Cardputer command map.
- `GET /api/life/prefs?profile_id=&device_id=` and `POST /api/life/prefs` —
  per-device/profile preferences.
- `GET /api/life/state?mode_id=&profile_id=`, `POST /api/life/state`,
  `DELETE /api/life/state/{mode_id}/{key}` — per-mode JSON state.
- `GET /api/life/recipes`, `POST /api/life/recipes`,
  `GET/PATCH/DELETE /api/life/recipes/{id}`,
  `POST /api/life/recipes/import`, `POST /api/life/recipes/shopping-list`,
  `GET /api/life/recipes/substitutions`.

When the server or network is unavailable, modes fall back to local browser
storage and local features (for example, Thinking and Kitchen offline
recipes) and sync again when possible.

## Kitchen: recipes and imports

- **Example recipes:** eight project-authored originals (CC0 1.0). They use
  emoji/vector cards, not copyrighted photos.
- **User recipes:** create, edit, favorite, search, filter by tag or pantry
  ingredients, scale servings and add to a consolidated shopping list.
- **Import:** paste or upload Pocket JSON or schema.org Recipe JSON-LD from an
  HTML page, or import a public `http(s)` URL with attribution. Photos are
  never downloaded; URLs that resolve to private/loopback/link-local addresses
  are rejected (SSRF guard), with an 8 s timeout and 2 MB limit.
- **Dedupe:** normalized title + ingredient set prevents duplicate recipes.
- **HelloFresh references:** `devosland/hellofresh` has no license, so no code
  was copied; `alexcodito/HelloFreshCrawler` is MIT but scrapes copyrighted
  content, so it was not used. The import parser here is original.

## Stargazer: honest astronomy

- Predictions are computed **offline on the device** from your manual
  location/time, the bundled CC0 bright-star catalog (114 stars, 43
  constellations) and standard low-precision planet elements.
- Every position is labeled as a **prediction**; confidence and evidence are
  shown from altitude and catalog data. The app does not claim a photo was
  star-matched or plate-solved. Optional photo analysis only detects bright
  points and says so.
- Your location is stored locally and is not sent to the server by Stargazer.

## Sounds and voice

The sound library now has 19 local sounds: the original giggle/robot palette
plus ten original CC0 synthesized mode sounds (`mode_eat_crunch`, `mode_sip`,
`mode_cheers_clink`, `mode_sleepy_yawn`, `mode_focus_pulse`,
`mode_appreciate_hum`, `mode_excited_pop`, `mode_dice_roll`,
`mode_bell_chime`, `mode_timer_done`). Per-sound cooldowns, the global gap,
speech-overlap blocking, enable/mute/volume and palette settings still apply.
The signature greeting giggle and genuine giggle variants are unchanged.

## Compatibility

- Works without optional LAN inference for offline/text features; chat-based
  helpers use the existing LAN worker routing and show the actual model/host.
- No Station inference fallback is added.
- Responsive down to 375 px wide and up; no horizontal overflow in the tested
  modes; safe-area insets respected; reduced-motion supported.
- Cardputer: only a documented read-only command protocol
  ([CARDPUTER_LIFE_MODES.md](CARDPUTER_LIFE_MODES.md)); no hardware is
  required and no firmware was flashed.
