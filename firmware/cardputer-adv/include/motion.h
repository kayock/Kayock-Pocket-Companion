#pragma once

#include <stdint.h>

// Optional motion gestures for Cardputer ADV (BMI270 via M5Unified IMU).
// All gestures are off by default and must be explicitly enabled in settings.
// Host-testable with synthetic accelerometer samples.

enum class MotionEvent { None, PickupWake, TiltUp, TiltDown, ShakeCancel };

struct MotionSettings {
  bool pickupWake = false;
  bool tiltScroll = false;
  bool shakeCancel = false;
};

class MotionDetector {
 public:
  explicit MotionDetector(const MotionSettings& settings = MotionSettings{}) : settings_(settings) {}

  void configure(const MotionSettings& settings) {
    settings_ = settings;
    initialized_ = false;
  }
  const MotionSettings& settings() const { return settings_; }

  // accel in g (x right, y forward/up, z out of screen). Returns an event when
  // a gated gesture crosses its threshold with debounce.
  MotionEvent update(uint32_t nowMs, float ax, float ay, float az);

  bool imuAvailable() const { return imuAvailable_; }
  void setImuAvailable(bool available) { imuAvailable_ = available; }

 private:
  MotionSettings settings_;
  bool initialized_ = false;
  bool imuAvailable_ = true;
  float baselineZ_ = 0;
  float prevY_ = 0;
  float prevX_ = 0;
  uint32_t lastEventMs_ = 0;
  uint32_t lastTiltMs_ = 0;
  uint32_t startMs_ = 0;
  bool wasShaking_ = false;

  bool debounce(uint32_t nowMs, uint32_t windowMs) const {
    return !initialized_ || (uint32_t)(nowMs - lastEventMs_) >= windowMs;
  }
};
