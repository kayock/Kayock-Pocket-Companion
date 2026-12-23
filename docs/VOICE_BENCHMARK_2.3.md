# Local JARVIS-style Voice Research and Benchmark — 2.3.0-rc3

Date: 2026-12-23 · Status: research/benchmark only; no runtime voice change.

## Scope and guardrails

- Eric's approved voice and the Comic Reader narration are **not replaced or
  altered** by this work.
- No new TTS model, model weights, desktop app or third-party voice code was
  added to Pocket in RC3.
- The goal is to evaluate local JARVIS-style voice options, including
  VoiceStudio, for licensing fit, hardware fit and integration cost, and to
  record an honest baseline for the current Pocket voice path.

## Current Pocket voice baseline (real LAN check)

Pocket uses the existing remote LAN TTS provider. The approved voice path,
browser fallback, voice settings, greeting/giggle and robot palette remain
unchanged in RC3.

Measured on preview `:7476` on 2026-12-23:

| Check | Result |
|---|---|
| Endpoint | `POST /api/speak` |
| Text | “Long days and pleasant nights, sai.” (6 words) |
| Provider | Portable LAN voice service `https://10.0.0.45:8766` |
| Response | HTTP 200, 98,348 bytes, RIFF WAVE, 16-bit mono PCM, 24 kHz |
| End-to-end time | 1.00 s (Station → Portable LAN → WAV response) |
| Output | Local LAN only; no cloud TTS call |

The existing synthetic timing benchmark also runs:
`node scripts/benchmark_voice_2_1.mjs` (prefetch/Stop, mic recovery, echo
calibration/scheduler; clearly synthetic, not a quality score).

## VoiceStudio evaluation

Sources reviewed:
`https://github.com/debpalash/VoiceStudio`,
`https://github.com/debpalash/VoiceStudio/blob/main/LICENSE-NOTICE.md`,
`https://voicestudio.sh/license`,
`https://github.com/debpalash/VoiceStudio/blob/main/docs/engines/omnivoice.md`,
`https://github.com/debpalash/VoiceStudio/blob/main/docs/licensing/model-inventory.md`.

| Question | Finding |
|---|---|
| What is it? | Local-first Electron desktop speech studio with speech generation, voice cloning/design, dubbing, narration and transcription; default engine is k2-fsa/OmniVoice. |
| App license | GNU AGPL-3.0. Commercial use of the app is allowed under AGPL terms; closed/proprietary embedding needs a separate commercial license. AGPL source obligations apply to distribution/modified network use. |
| Default model license | The vendored `omnivoice/` Python package is Apache-2.0, but the default `k2-fsa/OmniVoice` pretrained weights are **CC-BY-NC** (non-commercial), with separate audio-tokenizer terms. Model Manager tracks per-model terms, and the reviewed inventory has no cleared commercial-use record. |
| Hardware / footprint | Linux x86_64 desktop GUI; about 10 GB free disk for app, Python environment and weights; GPU path recommended with about 6 GB VRAM; CPU and GGUF options exist. |
| Fit with Pocket | Not a drop-in server API; it is a desktop app. Bundling or calling it as part of Pocket's distributed stack raises AGPL and non-commercial-weight questions, and adds a large desktop/runtime footprint to a lightweight companion. |
| Decision for RC3 | **Do not integrate or bundle.** Keep as a separate, operator-installed evaluation option only if Eric wants a workstation trial with properly licensed weights and consented voice references. |

## Benchmark method for a future approved trial

A fair quality/latency comparison needs the same hardware, text set and voice
references for every engine. RC3 records the baseline above and the compliance
review; it does **not** claim a VoiceStudio audio-quality score because
VoiceStudio was not installed or run for this release.

When a licensed trial is approved, use this protocol:

1. Same sentences: greeting, recipe step, long explanation, emotional line
   and one Mid-World phrase; record words, bytes, sample rate and wall time.
2. Measure first-byte/full-WAV latency on Station → Portable LAN and on the
   candidate local GPU/CPU host; run 5 repeats and report median/p95.
3. Score naturalness/prosody/pronunciation with a short blind listening sheet
   (1–5) from Eric; keep the approved voice as the control.
4. Verify no change to Comic Reader narration or its voice settings.
5. Review licenses for the app, model weights, voice reference and outputs
   before any distributed or production use.

## Recommendation

- Keep the approved LAN voice, signature greeting, real giggle and robot
  palette for RC3 and production v2.3.0.
- Do not bundle VoiceStudio or OmniVoice default weights: AGPL-3.0 plus
  CC-BY-NC default weights do not fit Pocket's MIT distribution and
  low-footprint companion goal without additional licensing.
- If Eric wants a JARVIS-style local voice later, run a separate licensed
  trial on a capable workstation, compare with the approved voice using the
  protocol above, and add an adapter only after license and quality approval.
