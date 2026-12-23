# Behavior & Animation Research Notes — 2.3.0-rc2

Short research basis for the full-face prop director and opt-in Smart Awareness
behavior engine. This is design rationale, not a claim of user-study validation
on Pocket itself; physical evaluation remains open.

## Sources reviewed

1. **RoboFaceMaker: Designing Understandable Facial Expressions to Communicate
   Robot Intentions** — Leusmann, Weber, Kriebel, Wang, Mayer (2026).
   https://sven-mayer.com/wp-content/uploads/2026/08/leusmann2026robofacemaker.pdf
   - Open-source keyframe system for screen-based robot faces; usability,
     expert design and validation studies.
   - Finding used here: clear, somewhat stylized/non-anthropomorphic
     expressions read better than over-literal human mimicry. Props keep the
     robot palette and simple readable silhouettes rather than photo-real art.

2. **Animation Techniques in Human–Robot Interaction User Studies: A
   Systematic Literature Review** — Schulz, Torresen, Herstad, ACM THRI 8(2),
   2019. https://dl.acm.org/doi/10.1145/3317325
   - Reviews 27 HRI studies; animation improves perceived qualities,
     intention understanding and state/emotion legibility.
   - Principles applied: anticipation (prop rises/telegraphs before bite/sip),
     staging (single focused prop on the face), squash/stretch and follow-
     through (sparkles, crumbs, notes trail after the main action), timing
     (short 1.4–3 s clips, ease in/out).

3. **Expressing thought: forethought and reaction in HRI** — Read & Belpaeme,
   HRI 2011. https://dl.acm.org/doi/10.1145/1957656.1957674
   - Showing forethought before an action and a reaction to the outcome makes
     robot behavior more readable and predictable.
   - Applied as prop anticipation + follow-through (e.g. glance/raise, then
     action, then a short reaction/sound), and priority-based behavior choice.

4. **A Pattern Approach to Comprehensible and Pleasant Human–Robot
   Interaction** — MDPI MTI 5(9):49, 2021. https://www.mdpi.com/2414-4088/5/9/49
   and the **Robot Behavior Pattern Wiki** (Fraunhofer IAO):
   https://pattern-wiki.iao.fraunhofer.de/ and
   https://pattern-wiki.iao.fraunhofer.de/pattern-infos/lively
   - Design-pattern language for social robot behavior; "Lively" pattern:
     subtle context-matched idle movements communicate "I am alive" without
     demanding attention.
   - Applied as non-repetitive, low-priority idle-friendly reactions, cooldowns,
     quiet/focus gating and the familiar full-face props.

5. **Design and Evaluation of a Peripheral Robotic Conversation Companion
   (Kip1)** — Hoffman et al., HRI 2015. https://dl.acm.org/doi/10.1145/2696454.2696495
   - Peripheral companion reacts to conversation context with subtle gestures
     and stays in the background; supports non-interruptive awareness.
   - Applied as the opt-in peripheral HUD, conversation gating, "no action" as
     a valid outcome, and short non-blocking props. Spoken reactions off by
     default.

6. **Production of Character Animation in a Home Robot: A Case Study of
   LOVOT** — Springer IJSR, 2021. https://link.springer.com/article/10.1007/s12369-021-00746-0
   - Home-companion movement built on traditional animation principles through
     iterative prototyping; reinforces short, legible, repeatable clips.

7. **The practice of animation in robotics** — Ribeiro & Paiva, 2020.
   https://www.tiagoribeiro.pt/files/publications/ribeiro-2020-chapter-practice-of-animation-in-robotics.pdf
   - Adapts the 12 character-animation principles for interactive robots;
     supports layering props over the existing face renderer rather than
     replacing the face.

## Design implications implemented in RC2

- **Face stays the actor.** Props are drawn on the existing main face canvas
  after the base render; they layer on top of eyes/mouth without replacing the
  signature face or palette. No pop-up widgets or duplicate previews.
- **Readable silhouettes, original drawing.** 16 vector props, deterministic
  particles (crumbs, kernels, notes, sparkles, confetti, Zzz), no images or
  third-party assets. Short durations (≈1.4–3 s) and ease in/out.
- **Quiet by default.** Awareness off, deep vision on LAN worker only, spoken
  reactions off; visible HUD; Stop releases camera and timer; no cloud, no
  recording, no frame retention, no person ID.
- **Evidence over reflex.** 2 stable samples, scene thresholds, confidence
  penalties for low light/noise/blur/uncertainty, cooldowns, repeated-object
  blocking, priority and "no action" when unsure. One glance never triggers.
- **Context manners.** Quiet hours, focus/manual modes, sleep, conversation
  (including speech interruption and resume), room `quiet` tag, overrides and
  "Not now" are all hard gates before a trigger; responses are logged for
  inspection.
- **Room memory with evidence.** Two confirmed examples and similarity gate
  matching; numeric signature only; labels/tags editable/forgettable; no
  assumption for unfamiliar rooms.

## Residual risks / open questions
- Real LAN vision worker label accuracy, latency and false positives under
  messy real kitchens/living rooms need physical testing.
- Tabletop prop placement at phone/tablet aspect ratios looks clear in
  synthetic screenshots but should be checked on Eric's actual devices.
- Whether users find prop frequency "lively" vs. distracting is a hands-on
  tuning question (cooldowns/thresholds are centralized in `DEFAULT_CONFIG`
  and `SCENES`).
