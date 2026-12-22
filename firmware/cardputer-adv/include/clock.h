#pragma once

#include <stdint.h>

class Clock {
 public:
  virtual ~Clock() = default;
  virtual uint32_t millis() const = 0;
  virtual uint64_t nowMs() const = 0;
};
