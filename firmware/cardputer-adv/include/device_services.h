#pragma once

#include <stddef.h>
#include <stdint.h>
#include <string.h>

// Host-testable device service policies for the Cardputer ADV firmware.
// These classes contain no Arduino dependencies so the host mock suite can
// exercise recovery, turn bounds, audio budgets, display diffing, storage
// safety and keyboard mapping deterministically.

// Bounded exponential reconnect/retry schedule (no unbounded spinning).
class RecoveryBackoff {
 public:
  RecoveryBackoff(uint32_t baseMs = 2000, uint32_t maxMs = 60000)
      : baseMs_(baseMs ? baseMs : 1), maxMs_(maxMs < baseMs ? baseMs : maxMs) {}

  void reset() {
    attempts_ = 0;
    nextAt_ = 0;
    scheduled_ = false;
  }
  // Record a failure at 'now'; schedules the next attempt.
  uint32_t onFailure(uint32_t now) {
    if (attempts_ < 30) ++attempts_;
    uint32_t delay = baseMs_;
    for (int i = 1; i < attempts_ && delay < maxMs_; ++i) delay *= 2;
    if (delay > maxMs_) delay = maxMs_;
    nextAt_ = now + delay;
    scheduled_ = true;
    lastDelay_ = delay;
    return delay;
  }
  void onSuccess() { reset(); lastDelay_ = 0; }
  bool due(uint32_t now) const { return !scheduled_ || (int32_t)(now - nextAt_) >= 0; }
  uint32_t delayMs() const { return lastDelay_; }
  int attempts() const { return attempts_; }
  bool scheduled() const { return scheduled_; }

 private:
  uint32_t baseMs_;
  uint32_t maxMs_;
  uint32_t nextAt_ = 0;
  uint32_t lastDelay_ = 0;
  int attempts_ = 0;
  bool scheduled_ = false;
};

// Single in-flight network turn guard with bounded timeout and cancellation.
// The ESP32 HTTP call itself is still bounded/blocking; this gate prevents a
// second turn from starting, tracks elapsed time and exposes timeout/cancel
// state so recovery paths never duplicate a chat turn.
enum class TurnState { Idle, InFlight, Completed, TimedOut, Cancelled };

class TurnGate {
 public:
  explicit TurnGate(uint32_t timeoutMs = 30000) : timeoutMs_(timeoutMs ? timeoutMs : 1) {}

  void setTimeoutMs(uint32_t ms) { timeoutMs_ = ms ? ms : 1; }
  uint32_t timeoutMs() const { return timeoutMs_; }
  bool busy() const { return state_ == TurnState::InFlight; }
  TurnState state() const { return state_; }
  uint32_t elapsedMs(uint32_t now) const { return busy() ? (uint32_t)(now - startedAt_) : lastElapsed_; }

  bool begin(uint32_t now) {
    if (busy()) return false;
    state_ = TurnState::InFlight;
    startedAt_ = now;
    lastElapsed_ = 0;
    return true;
  }
  // Advance the timeout clock. Returns the new state.
  TurnState tick(uint32_t now) {
    if (!busy()) return state_;
    lastElapsed_ = (uint32_t)(now - startedAt_);
    if (lastElapsed_ >= timeoutMs_) {
      state_ = TurnState::TimedOut;
    }
    return state_;
  }
  bool cancel(uint32_t now) {
    if (!busy()) return false;
    lastElapsed_ = (uint32_t)(now - startedAt_);
    state_ = TurnState::Cancelled;
    return true;
  }
  bool complete(uint32_t now) {
    if (!busy()) return false;
    lastElapsed_ = (uint32_t)(now - startedAt_);
    state_ = TurnState::Completed;
    return true;
  }
  void reset() {
    state_ = TurnState::Idle;
    startedAt_ = 0;
    lastElapsed_ = 0;
  }

 private:
  uint32_t timeoutMs_;
  TurnState state_ = TurnState::Idle;
  uint32_t startedAt_ = 0;
  uint32_t lastElapsed_ = 0;
};

// Bounded capture/playback byte accounting. Rejects overflow rather than
// overrunning fixed buffers; release() clears state on Stop/Esc.
class AudioBudget {
 public:
  AudioBudget(size_t captureCap, size_t playbackCap)
      : captureCap_(captureCap), playbackCap_(playbackCap) {}

  bool beginCapture(size_t chunkBytes) {
    if (capturing_) return false;
    if (chunkBytes == 0 || chunkBytes > captureCap_) return false;
    capturing_ = true;
    captureBytes_ = chunkBytes;
    captureChunks_ = 1;
    captureRejected_ = 0;
    return true;
  }
  // Add a completed chunk. Returns true only when it fit in the bound.
  bool addChunk(size_t chunkBytes) {
    if (!capturing_ || chunkBytes == 0) return false;
    if (captureBytes_ + chunkBytes > captureCap_) {
      ++captureRejected_;
      return false;
    }
    captureBytes_ += chunkBytes;
    ++captureChunks_;
    return true;
  }
  void endCapture() { capturing_ = false; }
  void release() {
    capturing_ = false;
    playing_ = false;
    captureBytes_ = 0;
    playbackBytes_ = 0;
    captureChunks_ = 0;
    captureRejected_ = 0;
  }
  bool capturing() const { return capturing_; }
  size_t captureBytes() const { return captureBytes_; }
  int captureChunks() const { return captureChunks_; }
  int captureRejected() const { return captureRejected_; }
  size_t captureCap() const { return captureCap_; }

  bool beginPlayback(size_t bytes) {
    if (bytes == 0 || bytes > playbackCap_) return false;
    playing_ = true;
    playbackBytes_ = bytes;
    return true;
  }
  void endPlayback() { playing_ = false; }
  bool playing() const { return playing_; }
  size_t playbackBytes() const { return playbackBytes_; }
  size_t playbackCap() const { return playbackCap_; }

 private:
  size_t captureCap_;
  size_t playbackCap_;
  bool capturing_ = false;
  bool playing_ = false;
  size_t captureBytes_ = 0;
  size_t playbackBytes_ = 0;
  int captureChunks_ = 0;
  int captureRejected_ = 0;
};

// Reply-pane line diffing for incremental display updates. drawUi() still
// pushes one canvas sprite, but only changed reply rows are re-rendered.
struct DirtyStats {
  int changedRows;
  int unchangedRows;
  bool fullRedraw;
  DirtyStats(int changed = 0, int unchanged = 0, bool full = false)
      : changedRows(changed), unchangedRows(unchanged), fullRedraw(full) {}
};

class DisplayDirty {
 public:
  static constexpr int kMaxLines = 24;
  static constexpr int kMaxText = 32;
  void reset() {
    valid_ = false;
    count_ = 0;
    for (int i = 0; i < kMaxLines; ++i) cache_[i][0] = 0;
  }
  // Compare visible reply lines; marks which rows need redraw.
  void compare(const char* const* lines, int count, bool* dirtyMask, DirtyStats* stats) {
    if (count < 0) count = 0;
    if (count > kMaxLines) count = kMaxLines;
    DirtyStats st{};
    if (!valid_) {
      st.fullRedraw = true;
      st.changedRows = count;
      for (int i = 0; i < count; ++i) {
        if (dirtyMask) dirtyMask[i] = true;
        copyLine(cache_[i], lines && lines[i] ? lines[i] : "");
      }
      count_ = count;
      valid_ = true;
      if (stats) *stats = st;
      return;
    }
    if (count != count_) st.fullRedraw = true;
    for (int i = 0; i < count; ++i) {
      const char* cur = lines && lines[i] ? lines[i] : "";
      const bool changed = st.fullRedraw || strneq(cache_[i], cur);
      if (dirtyMask) dirtyMask[i] = changed;
      if (changed) {
        ++st.changedRows;
        copyLine(cache_[i], cur);
      } else {
        ++st.unchangedRows;
      }
    }
    count_ = count;
    if (stats) *stats = st;
  }
  // Frame pacing: true when the minimum interval since the last frame elapsed.
  bool due(uint32_t now, uint32_t minIntervalMs) {
    if (!hasDrawn_ || (uint32_t)(now - lastMs_) >= minIntervalMs) {
      lastMs_ = now;
      hasDrawn_ = true;
      return true;
    }
    return false;
  }
  void invalidate() { valid_ = false; }

 private:
  static bool strneq(const char* a, const char* b) {
    return a == b ? false : strcmp(a, b) != 0;
  }
  static void copyLine(char* dst, const char* src) {
    size_t n = 0;
    while (src && src[n] && n + 1 < kMaxText) {
      dst[n] = src[n];
      ++n;
    }
    dst[n] = 0;
  }
  bool valid_ = false;
  bool hasDrawn_ = false;
  uint32_t lastMs_ = 0;
  int count_ = 0;
  char cache_[kMaxLines][kMaxText];
};

// Safe microSD/ram-fallback policy. Never formats; rejects tiny/unknown cards,
// paths outside the store root or with traversal, and oversized writes.
enum class StorageKind { None, Sd, Ram };

struct StorageDecision {
  StorageKind kind;
  const char* reason;
  bool allowed;
  StorageDecision(StorageKind k = StorageKind::None, const char* r = "", bool a = false)
      : kind(k), reason(r), allowed(a) {}
};

class StorageGuard {
 public:
  static constexpr uint32_t kMinCardBytes = 16U * 1024U * 1024U;  // 16 MB minimum
  static constexpr uint32_t kMaxFileBytes = 65536U;
  static constexpr uint32_t kMaxWriteBytes = 32768U;
  static constexpr uint32_t kReserveBytes = 16U * 1024U;

  // cardType: 0 = none/failed, 1 = MMC, 2 = SD, 3 = SDHC, 4 = SDXC (or other >0).
  static StorageDecision choose(bool mountOk, int cardType, uint64_t totalBytes, uint64_t freeBytes) {
    if (!mountOk) return {StorageKind::Ram, "mount failed", false};
    if (cardType <= 0) return {StorageKind::Ram, "no card type", false};
    if (totalBytes < kMinCardBytes) return {StorageKind::Ram, "card too small", false};
    if (freeBytes < kReserveBytes) return {StorageKind::Ram, "card full", false};
    return {StorageKind::Sd, "ok", true};
  }
  static bool pathAllowed(const char* root, const char* path, size_t maxLen) {
    if (!root || !root[0] || !path || !path[0] || !maxLen) return false;
    const size_t rl = strlen(root);
    if (strncmp(path, root, rl) != 0) return false;
    // root must end or next char must be '/'
    if (path[rl] != 0 && path[rl] != '/') return false;
    if (strstr(path, "..") != nullptr) return false;
    if (strlen(path) >= maxLen) return false;
    return true;
  }
  // Check a write against file limit, partition limit and overall cap.
  static bool writeAllowed(uint32_t existingBytes, uint32_t len, uint32_t partitionCap) {
    if (len == 0 || len > kMaxWriteBytes || existingBytes > kMaxFileBytes) return false;
    if (existingBytes + len > kMaxFileBytes) return false;
    if (existingBytes + len > partitionCap) return false;
    return true;
  }
  static bool readAllowed(uint32_t fileSize, size_t outCap) {
    return fileSize > 0 && fileSize <= kMaxFileBytes && (size_t)fileSize <= outCap;
  }
};

// Physical keyboard action mapping (host-testable).
enum class KeyAction { None, ScrollUp, ScrollDown, ScrollTop, ScrollBottom, ClearInput, DeleteWord, Help };

struct KeyFlags {
  bool fn;
  bool ctrl;
  bool esc;
  bool backspace;
  bool del;
  bool up;
  bool down;
  bool left;
  bool right;
  KeyFlags()
      : fn(false), ctrl(false), esc(false), backspace(false), del(false),
        up(false), down(false), left(false), right(false) {}
};

KeyAction decodeKeyAction(const KeyFlags& f);
const char* keyActionName(KeyAction a);
