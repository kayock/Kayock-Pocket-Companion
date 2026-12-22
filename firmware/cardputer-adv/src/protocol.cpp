#include "protocol.h"

#include <stdio.h>
#include <string.h>

static void jsonEscape(const char* in, char* out, size_t cap) {
  size_t n = 0;
  for (const unsigned char* p = (const unsigned char*)in; *p && n + 2 < cap; ++p) {
    char c = (char)*p;
    if (c == '"' || c == '\\') {
      if (n + 3 >= cap) break;
      out[n++] = '\\';
      out[n++] = c;
    } else if ((unsigned char)c < 0x20) {
      continue;
    } else {
      out[n++] = c;
    }
  }
  out[n] = 0;
}

const char* askModeName(AskMode mode) { return mode == AskMode::Ptt ? "ptt" : "text"; }

const char* replyStatusName(ReplyStatus status) {
  switch (status) {
    case ReplyStatus::Timeout:
      return "timeout";
    case ReplyStatus::Error:
      return "error";
    default:
      return "ok";
  }
}

size_t encodeAsk(const Ask& ask, char* out, size_t cap) {
  char text[170];
  jsonEscape(ask.text, text, sizeof(text));
  int n = snprintf(out, cap,
                   "{\"v\":%d,\"type\":\"ask\",\"id\":\"%s\",\"ts\":%llu,\"mode\":\"%s\",\"text\":\"%s\"}",
                   ask.v, ask.id, (unsigned long long)ask.ts, askModeName(ask.mode), text);
  if (n < 0) {
    if (cap) out[0] = 0;
    return 0;
  }
  return (size_t)n < cap ? (size_t)n : cap - 1;
}

size_t encodeReply(const Reply& reply, char* out, size_t cap) {
  char text[490];
  jsonEscape(reply.text, text, sizeof(text));
  int n = snprintf(out, cap,
                   "{\"v\":%d,\"type\":\"reply\",\"id\":\"%s\",\"ts\":%llu,\"text\":\"%s\",\"status\":\"%s\"}",
                   reply.v, reply.id, (unsigned long long)reply.ts, text, replyStatusName(reply.status));
  if (n < 0) {
    if (cap) out[0] = 0;
    return 0;
  }
  return (size_t)n < cap ? (size_t)n : cap - 1;
}
