#pragma once

#include "protocol.h"

enum class DroidState { Idle, Listening, Thinking, Replying, Offline, Happy, Uncertain };

struct UiModel {
  static constexpr int kMaxLines = 24;
  static constexpr int kLineChars = 15;  // size-2 6x8 glyphs in the reply pane
  static constexpr int kLineBuf = 23;
  static constexpr int kVisibleLines = 5;
  static constexpr int kMaxInput = 80;

  DroidState state = DroidState::Idle;
  char input[kMaxInput + 1] = {0};
  char body[241] = {0};
  char lines[kMaxLines][kLineBuf] = {{0}};
  int lineCount = 0;
  int scroll = 0;
  char statusLabel[29] = {0};
  char statusDetail[40] = {0};
  bool statusStale = false;
  bool statusOnline = true;
  uint64_t statusTs = 0;

  void setBody(const char* text);
  void applyStatus(const StatusSnapshot& snap);
  void typeChar(char c);
  void backspace();
  void clearInput();
  bool takeInput(char* out, int cap);
  void scrollBy(int delta);
  int maxScroll() const;
  const char* visibleLine(int row) const;
  const char* statusBanner(char* out, int cap) const;
};

void wrapText(const char* text, int width, char lines[][UiModel::kLineBuf], int maxLines, int* count);
