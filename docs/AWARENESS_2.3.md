# Pocket Companion 2.3.0-rc2 — Smart Awareness, Props & Triggers

This is the concise behavior/trigger reference for Eric. Everything below is on
the isolated preview `:7476` until hands-on approval. Production `:7475` stays
on v2.2.3.

## What changed in the social modes

The main face stays big above a bottom control dock. Props draw on the **main
`#face` canvas** through the existing renderer — no preview widget or pop-up.
Bedtime and Date Night environments are unchanged; Kitchen, Study, Stargazer
and the other modes keep their content panels and corner companion.

### Full-face props (16) and how to trigger them

| Prop | Looks like | Manual trigger / mode trigger |
| --- | --- | --- |
| `burger` | Burger rises; each bite shrinks it with disappearing pieces and crumbs | Dining: **Take a bite**, reset/finish reactions; voice "bite"; Awareness panel **Hamburger bite**; awareness scene `food` |
| `sip` | Glass raises and tilts for a sip | Dining: **Take a sip**, voice "sip"; panel **Sip a drink**; awareness scene `drink` |
| `cheers` | Two glasses rise and clink with sparkle | Dining: **Raise a glass**, voice "cheers"/"toast"; panel **Clink glasses**; awareness scene `toast` |
| `popcorn` | Popcorn tub with kernels popping | Panel **Popcorn**; awareness scene `popcorn` |
| `yawn` | Big yawn with drifting "Y A W N" | Panel **Yawn**; sustained dim room in the late evening (local low-light cue) |
| `sleep` | Sleeping eyes, Zzz | Pet: **Nap**; panel **Sleep** |
| `cake` | Birthday cake with lit candles and sparkles | Party: **Birthday cake**, voice "birthday cake"/"cake"; panel **Birthday cake**; awareness scene `celebration` uses celebrate |
| `notes` | Floating musical notes | Party: music starts / demo / mic / file; panel **Musical notes**; awareness scene `instrument` |
| `pet` | Playful pet paw/snack/ball reaction | Pet: **Pet**, **Play**, **Treat**, **Feed**; panel **Playful pet**; awareness scene `pet` |
| `curious` | Curious look, question marks, peek | Panel **Curiosity** (and expression reactions use existing `curious` sound) |
| `surprise` | Surprised eyes, pop lines | Panel **Surprise** |
| `laugh` | Laughing face with bouncing "ha ha" | Party: punchline/joke reveal; panel **Laughter** |
| `celebrate` | Party hat, confetti, streamers | Dining: **Finish meal** / celebrate; Party: **Cheer**, group game done; panel **Celebration**; awareness celebration; gesture thumbs-up/victory |
| `read` | Open book with sparkles | Panel **Reading**; awareness scene `book` |
| `clap` | Clapping hands with sparkle | Party: correct trivia answer; panel **Clap** |
| `focus` | Focus ring / check-in | Panel **Focus check-in**; awareness scene `workspace` |

Every prop is also available in the **Awareness panel → Face props — animate
on the main face** (does not require the camera) and via
`KPC.triggerFaceProp(id, { force, silent, source })`.

### Gestures (existing gesture path)
- `thumbs_up` or `victory` → `celebrate` (when awareness is enabled and allowed).
- Other/unknown gestures are ignored; `wave` stays unmapped.

## Smart Awareness — opt-in only

### Turn it on
1. Click **Awareness** on the main screen (or Settings → Smart Awareness).
2. Tick **Smart Awareness (opt-in)**. The HUD appears: "Awareness on · camera
   off" with a **Stop** button. **The camera does not start automatically.**
3. Click **Turn camera on** in the panel (or **Look** / existing camera
   control). The HUD changes to "Awareness on · camera live"; the existing
   camera indicator shows on. **Stop** (HUD, panel, voice "stop awareness" /
   "smart awareness off", or Settings) immediately turns awareness off, cancels
   awareness props, stops timers and releases the camera.
4. Optional: tick **Use LAN vision worker for deeper scene reading** (default
   on when awareness is on) and **Add short spoken reactions** (default off;
   never speaks over you, in quiet hours or focus).

Enabling awareness persists (`awarenessEnabled`), but the camera never
auto-starts on reload; the HUD shows "camera off" until you turn it on.

### Scenes, thresholds and reactions
Local lightweight features always run while the camera is live; deep labels
come only from the LAN vision worker.

| Scene (aliases) | Prop | Min confidence | Cooldown | Priority | Notes |
| --- | --- | --- | --- | --- | --- |
| `food` (eating, meal, burger, snack, cooking, fruit) | `burger` | 0.72 | 45 s | 6 | |
| `drink` (coffee, tea, water, cup) | `sip` | 0.72 | 40 s | 6 | |
| `toast` (raised glass, cheers, wine) | `cheers` | 0.78 | 65 s | 8 | |
| `popcorn` | `popcorn` | 0.76 | 60 s | 7 | |
| `workspace` (desk, laptop, computer, office, working, study) | `focus` | 0.74 | 120 s | 3 | |
| `book` (reading, notebook, magazine) | `read` | 0.74 | 90 s | 4 | |
| `instrument` (music, guitar, piano, violin, ukulele) | `notes` | 0.76 | 60 s | 5 | |
| `pet` (cat, dog, animal, puppy, kitten) | `pet` | 0.76 | 60 s | 5 | Never identifies an individual animal/person |
| `celebration` (party, birthday, cake, festive) | `celebrate` | 0.80 | 100 s | 10 | |
| `low_light` (local luma only) | `yawn` | local cue | 180 s | 2 | Needs sustained dim sample; only late evening (20:00–05:59) unless allowed |

Rules that apply to all scenes:
- **Two stable samples** (default min 2, stable ≥1.2 s, evidence window 18 s)
  before any action. One glance is not enough.
- Confidence penalties: low light ×0.65, noisy background ×0.9, blurry ×0.72,
  uncertain ×0.8. If the result is below threshold: **no action**.
- **Global gap 6 s** between actions; priority resolves conflicts (higher
  wins). Same object/activity is blocked for the cooldown and up to 45 s after
  disappearing; a scene change (absent 14 s) resets stale evidence.
- **Gating:** quiet hours, focus mode, sleep, manual mode, speaking/listening
  conversation, room tagged `quiet`, activity override "mute" or "not now",
  and busy props deny or defer. Social mode props still work manually.
- **Unknown/unfamiliar**: no guessing, no scene-specific action; local
  low-light wind-down only when sustained and allowed.
- Offline LAN worker (503) or busy worker (429): show offline/busy status,
  keep local cues only, never invent a scene.

### Overrides and room learning
- **Override activity**: `automatic`, `Mute automatic actions`, or "Only treat
  as: <scene>". Applies until cleared or expiry; "Apply override". **Not now**
  pauses automatic actions for 10 minutes.
- **Learn a room**: panel → **1. Capture visual example** (camera must be on)
  → enter room name and optional tags (`kitchen`, `quiet`) → **2. Confirm &
  save room**. Repeat for a second confirmed example. Saved records show
  `no images stored`; you can **Rename**, **Clear examples**, or **Forget**.
- A room is recognized only when at least **2 confirmed examples** exist and
  the live signature matches (≥0.84 similarity; ≥0.90 in low light; room tags
  compatible). Unfamiliar rooms stay unnamed. **That's not this room** clears
  the current match/override so no assumption sticks. A room tagged `quiet`
  suppresses automatic actions.

### Privacy guarantees (implemented)
- No recording (`MediaRecorder` unused), no frame retention, no disk/persistent
  frames, no cloud upload, no Station inference (`inference_mode:
  remote-lan-only`, `station_inference: false` on scene endpoint).
- Room records contain only name, tags, numeric color/light/motion signature,
  example count and timestamps. No image/base64/raw frames; verified by tests.
- No person identification from appearance: prompt forbids it, identity fields
  and text are discarded; no face recognition; gestures use landmarks only.
- Camera awareness is visibly indicated (HUD + existing camera indicator) and
  instantly stoppable from HUD, panel, settings and voice; stopping releases the
  camera track and timer.

## Voice / panel quick reference
- Voice commands: "smart awareness on", "smart awareness off", "smart
  awareness stop" (does not start camera); Dining "bite", "sip", "cheers",
  "toast"; Party "cheer"/"celebrate", "birthday cake"/"cake"; Pet "pet",
  "play", "treat", "nap"; existing "open dining mode", "exit mode", etc.
- Panel buttons trigger all 16 props on the main face without the camera.
- HUD **Stop** is always visible while awareness is on.
