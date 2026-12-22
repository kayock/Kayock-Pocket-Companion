#include "fixtures.h"

#include <ctype.h>
#include <string.h>

static const Fixtures kFixtures = {
    {"All quiet. Standing by.", "Got it. On it.", "Heard. Short walk.", "Aye. Holding the line.",
     "Roger. Desk watch ok."},
    5,
    {
        {"status|ping|check", {"Link good. Mock online.", "Portable mock OK.", nullptr}, 2},
        {"hello|hi|hey", {"Hello, Eric.", "Here. Listening.", nullptr}, 2},
        {"help|what can",
         {"Type a short line, then Enter. Fn+; and Fn+. scroll the reply. Fn+1 marks the mock link "
          "offline. Fn+2 reconnects after a short settle. Stale status stays marked until fresh.",
          "Hold is unused this pass. Type, Enter.", nullptr},
         2},
        {"time|clock", {"Desk time ticks.", "Still on watch.", nullptr}, 2},
        {"offline|disconnect", {"Antenna droops then.", "Stale status stays.", nullptr}, 2},
    },
    5,
    "No reply. Timed out.",
    "Portable offline.",
    "Say something short.",
};

const Fixtures& defaultFixtures() { return kFixtures; }

static bool containsToken(const char* hay, const char* token) {
  const size_t n = strlen(token);
  if (!n) return false;
  for (const char* p = hay; *p; ++p) {
    size_t i = 0;
    while (i < n && p[i] && (char)tolower((unsigned char)p[i]) == (char)tolower((unsigned char)token[i])) {
      ++i;
    }
    if (i == n) return true;
  }
  return false;
}

static bool patternHits(const char* text, const char* match) {
  char buf[64];
  size_t n = 0;
  for (const char* p = match;; ++p) {
    if (*p == '|' || *p == 0) {
      buf[n] = 0;
      if (n && containsToken(text, buf)) return true;
      n = 0;
      if (*p == 0) break;
    } else if (n + 1 < sizeof(buf)) {
      buf[n++] = *p;
    }
  }
  return false;
}

const char* matchFixtureReply(const Fixtures& fixtures, const char* text, unsigned pick) {
  for (int i = 0; i < fixtures.patternCount; ++i) {
    const FixturePattern& rule = fixtures.patterns[i];
    if (patternHits(text, rule.match) && rule.replyCount > 0) {
      return rule.replies[pick % (unsigned)rule.replyCount];
    }
  }
  return fixtures.defaults[pick % (unsigned)fixtures.defaultCount];
}
