#pragma once

#include "clock.h"
#include "fixtures.h"
#include "protocol.h"

struct MockOptions {
  uint32_t askTimeoutMs = 4000;
  uint32_t thinkMinMs = 900;
  uint32_t thinkMaxMs = 1600;
  uint32_t heartbeatMs = 2000;
  uint32_t reconnectMs = 800;
  bool deterministic = false;  // tests: fixed think time + first fixture reply
};

class MockPortable {
 public:
  MockPortable(Clock& clock, const Fixtures& fixtures, MockOptions opts = {});

  StatusSnapshot getStatus() const;
  void setOnline(bool online);
  void tick();

  // Non-blocking ask. Returns false if another ask is already in flight.
  bool beginAsk(const char* text, AskMode mode);
  bool busy() const { return pending_; }
  bool takeReply(Reply& out);

  const Ask& lastAsk() const { return lastAsk_; }

 private:
  Clock& clock_;
  Fixtures fixtures_;
  MockOptions opts_;

  bool online_ = true;
  bool reconnecting_ = false;
  uint32_t reconnectAtMs_ = 0;
  uint32_t lastHeartbeatMs_ = 0;

  StatusSnapshot lastLive_{};

  bool pending_ = false;
  bool replyReady_ = false;
  uint32_t replyDueMs_ = 0;
  uint32_t askDeadlineMs_ = 0;
  Ask inflight_{};
  Ask lastAsk_{};
  Reply ready_{};

  unsigned pick_ = 1;
  unsigned askSeq_ = 1;

  void refreshLive(const char* detail);
  void finishReply(const char* text, ReplyStatus status);
  uint32_t thinkDelayMs();
  void makeAskId(char* out, size_t cap);
};
