#include "motion.h"

#include <math.h>

MotionEvent MotionDetector::update(uint32_t nowMs, float ax, float ay, float az) {
  if (!settings_.pickupWake && !settings_.tiltScroll && !settings_.shakeCancel) {
    initialized_ = false;
    return MotionEvent::None;
  }
  if (!imuAvailable_) return MotionEvent::None;

  const float mag = sqrtf(ax * ax + ay * ay + az * az);
  if (!initialized_) {
    baselineZ_ = az;
    prevY_ = ay;
    prevX_ = ax;
    startMs_ = nowMs;
    initialized_ = true;
    lastEventMs_ = nowMs - 60000U;  // allow first gesture promptly
    lastTiltMs_ = nowMs - 1000U;
    return MotionEvent::None;
  }

  // Shake: large magnitude spikes while moving; cancel when threshold is clearly
  // exceeded, then re-arm once motion settles.
  if (settings_.shakeCancel) {
    if (mag > 2.6f && !wasShaking_) {
      wasShaking_ = true;
      if (debounce(nowMs, 700)) {
        lastEventMs_ = nowMs;
        return MotionEvent::ShakeCancel;
      }
    } else if (mag < 1.4f) {
      wasShaking_ = false;
    }
  }

  // Tilt scroll: forward/back tilt (ay) crosses a threshold, with directional
  // debounce so continuous tilt yields one scroll step each 450 ms.
  if (settings_.tiltScroll) {
    const float threshold = 0.45f;
    if ((uint32_t)(nowMs - lastTiltMs_) >= 450U) {
      if (ay > threshold && prevY_ <= threshold) {
        lastTiltMs_ = nowMs;
        return MotionEvent::TiltDown;
      }
      if (ay < -threshold && prevY_ >= -threshold) {
        lastTiltMs_ = nowMs;
        return MotionEvent::TiltUp;
      }
    }
  }

  // Pick-up wake: device was lying flat (z near 1g) and rises/tilts away from flat.
  if (settings_.pickupWake) {
    const bool wasFlat = baselineZ_ > 0.75f;
    const float delta = fabsf(az - baselineZ_) + fabsf(ay) + fabsf(ax);
    if (wasFlat && delta > 0.55f) {
      if ((uint32_t)(nowMs - startMs_) >= 250U && debounce(nowMs, 1200)) {
        baselineZ_ = az * 0.3f + baselineZ_ * 0.7f;
        lastEventMs_ = nowMs;
        prevY_ = ay;
        prevX_ = ax;
        return MotionEvent::PickupWake;
      }
    } else if (mag > 0.7f && mag < 1.3f && delta < 0.2f) {
      baselineZ_ = baselineZ_ * 0.98f + az * 0.02f;
    }
  }

  prevY_ = ay;
  prevX_ = ax;
  return MotionEvent::None;
}
