#include "droid.h"

#include <math.h>
#include <stdint.h>

// RGB565 high-contrast-friendly droid palette.
static constexpr uint16_t C_BODY = 0xDEFB;
static constexpr uint16_t C_BODY_DARK = 0x8C51;
static constexpr uint16_t C_BODY_LIGHT = 0xEF7D;
static constexpr uint16_t C_EYE = 0x0000;
static constexpr uint16_t C_EYE_GLOW = 0x07FF;
static constexpr uint16_t C_MOUTH = 0x4208;
static constexpr uint16_t C_ANTENNA = 0xC618;
static constexpr uint16_t C_TIP_ON = 0x07E0;
static constexpr uint16_t C_TIP_OFF = 0x8410;
static constexpr uint16_t C_ACCENT = 0xFD20;
static constexpr uint16_t C_SHADOW = 0x1082;

void drawSamwise(DrawTarget& g, int x, int y, DroidState state, float t, float pace, int blink) {
  const bool offline = state == DroidState::Offline;
  const bool listening = state == DroidState::Listening;
  const bool thinking = state == DroidState::Thinking;
  const bool replying = state == DroidState::Replying;
  const bool happy = state == DroidState::Happy;
  const bool uncertain = state == DroidState::Uncertain;

  g.fillRect(x + 6, y + 28, 36, 3, C_SHADOW);

  const float footPhase = sinf(pace);
  const int liftL = (thinking || replying) ? (footPhase > 0 ? 2 : 0) : 0;
  const int liftR = (thinking || replying) ? (footPhase < 0 ? 2 : 0) : 0;
  g.fillRect(x + 10, y + 26 - liftL, 8, 4, C_BODY_DARK);
  g.fillRect(x + 26, y + 26 - liftR, 8, 4, C_BODY_DARK);
  g.fillRect(x + 10, y + 28 - liftL, 8, 2, C_ACCENT);
  g.fillRect(x + 26, y + 28 - liftR, 8, 2, C_ACCENT);

  g.fillRect(x + 12, y + 18, 5, 10 - liftL, C_BODY);
  g.fillRect(x + 28, y + 18, 5, 10 - liftR, C_BODY);

  g.fillRect(x + 6, y + 2, 36, 18, C_BODY);
  g.fillRect(x + 8, y + 4, 32, 4, C_BODY_LIGHT);
  g.fillRect(x + 14, y + 10, 20, 8, C_BODY_DARK);
  uint16_t chest = listening ? C_EYE_GLOW : thinking ? C_ACCENT : happy ? C_TIP_ON : C_TIP_ON;
  if (offline) chest = C_TIP_OFF;
  if (uncertain) chest = C_ACCENT;
  g.fillRect(x + 18, y + 12, 12, 4, chest);

  const int armSwing = (int)lroundf(sinf(pace) * ((thinking || replying) ? 2 : 0));
  g.fillRect(x + 1, y + 6 + armSwing, 5, 12, C_BODY);
  g.fillRect(x + 42, y + 6 - armSwing, 5, 12, C_BODY);

  g.fillRect(x + 10, y - 18, 28, 20, C_BODY_LIGHT);
  g.fillRect(x + 12, y - 16, 24, 16, C_BODY);

  if (blink > 0) {
    g.fillRect(x + 15, y - 8, 6, 2, C_EYE);
    g.fillRect(x + 27, y - 8, 6, 2, C_EYE);
  } else if (happy) {
    // Original Pixel Bot joy: arched eyes and bright cheeks.
    g.fillRect(x + 15, y - 8, 6, 2, C_EYE);
    g.fillRect(x + 14, y - 10, 2, 2, C_EYE);
    g.fillRect(x + 20, y - 10, 2, 2, C_EYE);
    g.fillRect(x + 27, y - 8, 6, 2, C_EYE);
    g.fillRect(x + 26, y - 10, 2, 2, C_EYE);
    g.fillRect(x + 32, y - 10, 2, 2, C_EYE);
    g.fillRect(x + 12, y - 4, 3, 2, C_ACCENT);
    g.fillRect(x + 33, y - 4, 3, 2, C_ACCENT);
  } else if (uncertain) {
    // Original Pixel Bot uncertainty: one raised brow, one squinting eye.
    g.fillRect(x + 15, y - 10, 6, 3, C_EYE);
    g.fillRect(x + 27, y - 8, 6, 2, C_EYE);
    g.fillRect(x + 14, y - 12, 7, 1, C_BODY_DARK);
  } else if (offline) {
    g.fillRect(x + 15, y - 10, 2, 2, C_EYE);
    g.fillRect(x + 19, y - 6, 2, 2, C_EYE);
    g.fillRect(x + 15, y - 6, 2, 2, C_EYE);
    g.fillRect(x + 19, y - 10, 2, 2, C_EYE);
    g.fillRect(x + 27, y - 10, 2, 2, C_EYE);
    g.fillRect(x + 31, y - 6, 2, 2, C_EYE);
    g.fillRect(x + 27, y - 6, 2, 2, C_EYE);
    g.fillRect(x + 31, y - 10, 2, 2, C_EYE);
  } else {
    const uint16_t eye = listening ? C_EYE_GLOW : C_EYE;
    g.fillRect(x + 15, y - 10, 6, 6, eye);
    g.fillRect(x + 27, y - 10, 6, 6, eye);
    g.fillRect(x + 16, y - 9, 2, 2, C_BODY_LIGHT);
    g.fillRect(x + 28, y - 9, 2, 2, C_BODY_LIGHT);
  }

  if (replying) {
    const int open = ((int)(t * 8.0f)) % 2;
    g.fillRect(x + 20, y - 2, 8, 2 + open * 2, C_MOUTH);
  } else if (happy) {
    g.fillRect(x + 17, y - 2, 3, 2, C_MOUTH);
    g.fillRect(x + 20, y - 1, 8, 2, C_MOUTH);
    g.fillRect(x + 28, y - 2, 3, 2, C_MOUTH);
  } else if (uncertain) {
    g.fillRect(x + 19, y - 1, 5, 2, C_MOUTH);
    g.fillRect(x + 25, y - 2, 4, 2, C_MOUTH);
  } else if (listening) {
    g.fillRect(x + 18, y - 1, 12, 2, C_MOUTH);
  } else {
    g.fillRect(x + 20, y - 1, 8, 2, C_MOUTH);
  }

  if (offline) {
    g.fillRect(x + 28, y - 22, 2, 6, C_ANTENNA);
    g.fillRect(x + 30, y - 18, 10, 2, C_ANTENNA);
    g.fillRect(x + 38, y - 16, 2, 6, C_ANTENNA);
    g.fillRect(x + 36, y - 10, 5, 5, C_TIP_OFF);
  } else {
    const int wiggle = listening ? (int)lroundf(sinf(t * 10.0f)) : 0;
    g.fillRect(x + 22 + wiggle, y - 28, 2, 10, C_ANTENNA);
    g.fillRect(x + 21 + wiggle, y - 31, 4, 4, thinking ? C_ACCENT : C_TIP_ON);
  }
}
