#include "ui_model.h"

#include <stdio.h>
#include <string.h>

static void copyClip(char* dst, size_t cap, const char* src) {
  if (!cap) return;
  if (!src) src = "";
  strncpy(dst, src, cap - 1);
  dst[cap - 1] = 0;
}

void wrapText(const char* text, int width, char lines[][UiModel::kLineBuf], int maxLines, int* count) {
  *count = 0;
  if (!text) text = "";
  if (width < 1) width = 1;
  if (width > UiModel::kLineBuf - 1) width = UiModel::kLineBuf - 1;

  char word[81];
  int wlen = 0;
  char cur[UiModel::kLineBuf];
  int clen = 0;
  cur[0] = 0;

  auto flushLine = [&]() {
    if (*count >= maxLines) return;
    cur[clen] = 0;
    copyClip(lines[*count], UiModel::kLineBuf, cur);
    (*count)++;
    clen = 0;
    cur[0] = 0;
  };

  auto emitWord = [&]() {
    if (!wlen) return;
    word[wlen] = 0;
    if (wlen > width) {
      if (clen) flushLine();
      int off = 0;
      while (off < wlen && *count < maxLines) {
        int take = width;
        if (off + take > wlen) take = wlen - off;
        memcpy(cur, word + off, (size_t)take);
        clen = take;
        flushLine();
        off += take;
      }
      wlen = 0;
      return;
    }
    if (!clen) {
      memcpy(cur, word, (size_t)wlen);
      clen = wlen;
      cur[clen] = 0;
    } else if (clen + 1 + wlen <= width) {
      cur[clen++] = ' ';
      memcpy(cur + clen, word, (size_t)wlen);
      clen += wlen;
      cur[clen] = 0;
    } else {
      flushLine();
      memcpy(cur, word, (size_t)wlen);
      clen = wlen;
      cur[clen] = 0;
    }
    wlen = 0;
  };

  for (const char* p = text;; ++p) {
    const char c = *p;
    if (c == 0 || c == ' ' || c == '\n') {
      emitWord();
      if (c == '\n' && clen) flushLine();
      if (c == 0) break;
    } else if (wlen + 1 < (int)sizeof(word)) {
      word[wlen++] = c;
    }
  }
  if (clen) flushLine();
  if (*count == 0) {
    lines[0][0] = 0;
    *count = 1;
  }
}

void UiModel::setBody(const char* text) {
  copyClip(body, sizeof(body), text);
  wrapText(body, kLineChars, lines, kMaxLines, &lineCount);
  scroll = 0;
}

void UiModel::applyStatus(const StatusSnapshot& snap) {
  const bool freshLive = snap.online && !snap.stale;
  statusOnline = freshLive;
  statusStale = !freshLive;
  statusTs = snap.ts;
  copyClip(statusLabel, sizeof(statusLabel), snap.label);
  copyClip(statusDetail, sizeof(statusDetail), snap.detail);
  if (!freshLive) {
    state = DroidState::Offline;
  } else if (state == DroidState::Offline) {
    state = DroidState::Idle;
  }
}

void UiModel::typeChar(char c) {
  const int n = (int)strlen(input);
  if (n >= kMaxInput) return;
  if ((unsigned char)c < 32 || (unsigned char)c > 126) return;
  input[n] = c;
  input[n + 1] = 0;
}

void UiModel::backspace() {
  const int n = (int)strlen(input);
  if (n <= 0) return;
  input[n - 1] = 0;
}

void UiModel::clearInput() { input[0] = 0; }

bool UiModel::takeInput(char* out, int cap) {
  // trim
  char* start = input;
  while (*start == ' ') ++start;
  if (!*start) return false;
  copyClip(out, (size_t)cap, start);
  int n = (int)strlen(out);
  while (n > 0 && out[n - 1] == ' ') out[--n] = 0;
  clearInput();
  return n > 0;
}

int UiModel::maxScroll() const {
  const int extra = lineCount - kVisibleLines;
  return extra > 0 ? extra : 0;
}

void UiModel::scrollBy(int delta) {
  scroll += delta;
  if (scroll < 0) scroll = 0;
  const int mx = maxScroll();
  if (scroll > mx) scroll = mx;
}

const char* UiModel::visibleLine(int row) const {
  const int idx = scroll + row;
  if (row < 0 || row >= kVisibleLines || idx < 0 || idx >= lineCount) return "";
  return lines[idx];
}

const char* UiModel::statusBanner(char* out, int cap) const {
  if (statusStale || !statusOnline) {
    snprintf(out, (size_t)cap, "STALE %s", statusLabel[0] ? statusLabel : "Portable");
  } else {
    snprintf(out, (size_t)cap, "ONLINE %s", statusLabel[0] ? statusLabel : "ready");
  }
  return out;
}
