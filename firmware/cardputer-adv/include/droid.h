#pragma once

#include "ui_model.h"

class DrawTarget {
 public:
  virtual ~DrawTarget() = default;
  virtual void fillRect(int x, int y, int w, int h, uint16_t color) = 0;
};

void drawSamwise(DrawTarget& g, int x, int y, DroidState state, float t, float pace, int blink);
