#pragma once

struct FixturePattern {
  const char* match;  // simple substring tokens separated by '|', case-insensitive
  const char* replies[3];
  int replyCount;
};

struct Fixtures {
  const char* defaults[5];
  int defaultCount;
  FixturePattern patterns[5];
  int patternCount;
  const char* timeoutText;
  const char* offlineText;
  const char* emptyText;
};

const Fixtures& defaultFixtures();
const char* matchFixtureReply(const Fixtures& fixtures, const char* text, unsigned pick);
