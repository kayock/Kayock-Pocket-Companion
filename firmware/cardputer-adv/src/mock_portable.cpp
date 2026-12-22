#include "mock_portable.h"

#include <stdio.h>
#include <string.h>

static void copyClip(char* dst, size_t cap, const char* src) {
  if (!cap) return;
  if (!src) src = "";
  strncpy(dst, src, cap - 1);
  dst[cap - 1] = 0;
}

MockPortable::MockPortable(Clock& clock, const Fixtures& fixtures, MockOptions opts)
    : clock_(clock), fixtures_(fixtures), opts_(opts) {
  refreshLive("mock fixture link");
  lastHeartbeatMs_ = clock_.millis();
}

void MockPortable::refreshLive(const char* detail) {
  lastLive_.online = true;
  lastLive_.stale = false;
  lastLive_.ts = clock_.nowMs();
  copyClip(lastLive_.label, sizeof(lastLive_.label), "Portable ready");
  copyClip(lastLive_.detail, sizeof(lastLive_.detail), detail);
}

StatusSnapshot MockPortable::getStatus() const {
  if (online_ && !reconnecting_) {
    StatusSnapshot snap = lastLive_;
    snap.online = true;
    snap.stale = false;
    return snap;
  }

  StatusSnapshot snap = lastLive_;
  snap.online = false;
  snap.stale = true;
  copyClip(snap.label, sizeof(snap.label), lastLive_.label);
  if (reconnecting_) {
    copyClip(snap.detail, sizeof(snap.detail), "stale · reconnecting");
  } else {
    const uint64_t now = clock_.nowMs();
    const uint32_t ageS = now > lastLive_.ts ? (uint32_t)((now - lastLive_.ts) / 1000ULL) : 0;
    snprintf(snap.detail, sizeof(snap.detail), "stale · %us ago", (unsigned)ageS);
  }
  return snap;
}

void MockPortable::setOnline(bool online) {
  if (online == online_ && !(online && reconnecting_)) return;
  if (!online) {
    online_ = false;
    reconnecting_ = false;
    return;
  }
  // Coming back: keep last live fields, but do not present them as fresh.
  online_ = true;
  reconnecting_ = true;
  reconnectAtMs_ = clock_.millis() + opts_.reconnectMs;
}

void MockPortable::tick() {
  const uint32_t now = clock_.millis();

  if (reconnecting_ && (int32_t)(now - reconnectAtMs_) >= 0) {
    reconnecting_ = false;
    refreshLive("mock fixture link");
    lastHeartbeatMs_ = now;
  }

  if (online_ && !reconnecting_ && (uint32_t)(now - lastHeartbeatMs_) >= opts_.heartbeatMs) {
    lastLive_.ts = clock_.nowMs();
    lastLive_.online = true;
    lastLive_.stale = false;
    lastHeartbeatMs_ = now;
  }

  if (!pending_ || replyReady_) return;

  if ((int32_t)(now - askDeadlineMs_) >= 0) {
    finishReply(fixtures_.timeoutText, ReplyStatus::Timeout);
    return;
  }
  if ((int32_t)(now - replyDueMs_) >= 0) {
    if (!online_ || reconnecting_) {
      finishReply(fixtures_.offlineText, ReplyStatus::Error);
      return;
    }
    const char* text = matchFixtureReply(fixtures_, inflight_.text, pick_++);
    finishReply(text, ReplyStatus::Ok);
  }
}

bool MockPortable::beginAsk(const char* text, AskMode mode) {
  if (pending_) return false;

  inflight_ = Ask{};
  inflight_.v = 1;
  inflight_.type = "ask";
  makeAskId(inflight_.id, sizeof(inflight_.id));
  inflight_.ts = clock_.nowMs();
  inflight_.mode = mode;
  copyClip(inflight_.text, sizeof(inflight_.text), text ? text : "");
  lastAsk_ = inflight_;

  pending_ = true;
  replyReady_ = false;
  askDeadlineMs_ = clock_.millis() + opts_.askTimeoutMs;

  char trimmed[81];
  copyClip(trimmed, sizeof(trimmed), inflight_.text);
  // trim
  char* start = trimmed;
  while (*start == ' ') ++start;
  char* end = start + strlen(start);
  while (end > start && end[-1] == ' ') --end;
  *end = 0;

  if (!online_ || reconnecting_) {
    finishReply(fixtures_.offlineText, ReplyStatus::Error);
    return true;
  }
  if (!start[0]) {
    finishReply(fixtures_.emptyText, ReplyStatus::Ok);
    return true;
  }

  replyDueMs_ = clock_.millis() + thinkDelayMs();
  return true;
}

bool MockPortable::takeReply(Reply& out) {
  if (!replyReady_) return false;
  out = ready_;
  replyReady_ = false;
  pending_ = false;
  return true;
}

void MockPortable::finishReply(const char* text, ReplyStatus status) {
  ready_ = Reply{};
  ready_.v = 1;
  ready_.type = "reply";
  copyClip(ready_.id, sizeof(ready_.id), inflight_.id);
  ready_.ts = clock_.nowMs();
  copyClip(ready_.text, sizeof(ready_.text), text);
  ready_.status = status;
  ready_.ask = inflight_;
  replyReady_ = true;
}

uint32_t MockPortable::thinkDelayMs() {
  if (opts_.deterministic || opts_.thinkMaxMs <= opts_.thinkMinMs) return opts_.thinkMinMs;
  const uint32_t span = opts_.thinkMaxMs - opts_.thinkMinMs + 1;
  return opts_.thinkMinMs + (clock_.millis() % span);
}

void MockPortable::makeAskId(char* out, size_t cap) {
  snprintf(out, cap, "ask-%03u", askSeq_++);
}
