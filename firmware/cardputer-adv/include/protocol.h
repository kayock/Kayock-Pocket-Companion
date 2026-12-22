#pragma once

#include <stddef.h>
#include <stdint.h>

// Pocket Samwise ↔ Portable mock protocol v1. See docs/PROTOCOL.md.

enum class AskMode { Text, Ptt };
enum class ReplyStatus { Ok, Timeout, Error };

struct Ask {
  int v = 1;
  const char* type = "ask";
  char id[24] = {0};
  uint64_t ts = 0;
  AskMode mode = AskMode::Text;
  char text[81] = {0};
};

struct Reply {
  int v = 1;
  const char* type = "reply";
  char id[24] = {0};
  uint64_t ts = 0;
  char text[241] = {0};
  ReplyStatus status = ReplyStatus::Ok;
  Ask ask{};
};

struct StatusSnapshot {
  bool online = false;
  bool stale = true;
  uint64_t ts = 0;
  char label[29] = {0};
  char detail[40] = {0};
};

// Returns bytes written, excluding NUL. Truncates to cap-1.
size_t encodeAsk(const Ask& ask, char* out, size_t cap);
size_t encodeReply(const Reply& reply, char* out, size_t cap);

const char* askModeName(AskMode mode);
const char* replyStatusName(ReplyStatus status);
