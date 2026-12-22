// Pocket Samwise Tricorder firmware for M5Stack Cardputer ADV.
// Compile-tested target; no hardware flashing in this pass.
// Modes: offline/mock fallback, or live LAN mode for typed/Ptt chat with the
// Pocket Companion Ultra server. Inference stays on the configured LAN host.

#include <HTTPClient.h>
#include <M5Cardputer.h>
#include <SD.h>
#include <SPI.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "clock.h"
#include "device_services.h"
#include "droid.h"
#include "fixtures.h"
#include "lan_api.h"
#include "mock_portable.h"
#include "motion.h"
#include "offline_tools.h"
#include "pocket_config.h"
#include "protocol.h"
#include "ui_model.h"

#ifndef POCKET_SAMWISE_TARGET_CARDPUTER_ADV
#error "This firmware is compiled for Cardputer ADV only"
#endif

namespace {

constexpr int kW = 240;
constexpr int kH = 135;
constexpr uint16_t kBlack = 0x0000;
constexpr uint16_t kWhite = 0xFFFF;
constexpr uint16_t kYellow = 0xFFE0;
constexpr uint16_t kGreen = 0x07E0;
constexpr uint16_t kCyan = 0x07FF;
constexpr uint16_t kRed = 0xF800;
constexpr uint16_t kBar = 0x0000;
constexpr uint16_t kInputBg = 0x0000;

// Cardputer ADV microSD pins from M5Cardputer examples (verify on hardware).
constexpr int kSdSck = 40;
constexpr int kSdMiso = 39;
constexpr int kSdMosi = 14;
constexpr int kSdCs = 12;

constexpr int kPttRate = 8000;
constexpr int kPttChunkSamples = 800;  // 100 ms
constexpr int kPttMaxSamples = 16000;  // 2 seconds, bounded (no PSRAM)
constexpr int kPttMinSamples = 800;
constexpr int kPttBufSize = 44 + kPttMaxSamples * 2;
constexpr size_t kEspMaxResponse = 84 * 1024 + 512;  // covers typical /api/speak WAV
static_assert(kPttBufSize <= 33000, "PTT audio buffer budget exceeded");
static_assert(kEspMaxResponse <= 90000, "HTTP response buffer budget exceeded");

enum class AppMode { Chat, Notes, Cards, Timer, Calc, Ref, Game, Queue };

const char* modeName(AppMode m) {
  switch (m) {
    case AppMode::Chat:
      return "CHAT";
    case AppMode::Notes:
      return "NOTES";
    case AppMode::Cards:
      return "CARDS";
    case AppMode::Timer:
      return "TIMER";
    case AppMode::Calc:
      return "CALC";
    case AppMode::Ref:
      return "REF";
    case AppMode::Game:
      return "GAME";
    case AppMode::Queue:
      return "QUEUE";
  }
  return "CHAT";
}

class DeviceClock : public Clock {
 public:
  uint32_t millis() const override { return ::millis(); }
  uint64_t nowMs() const override { return POCKET_CLOCK_BASE_EPOCH * 1000ULL + (uint64_t)::millis(); }
};

class CanvasDraw : public DrawTarget {
 public:
  explicit CanvasDraw(M5Canvas& canvas) : canvas_(canvas) {}
  void fillRect(int x, int y, int w, int h, uint16_t color) override {
    canvas_.fillRect(x, y, w, h, color);
  }

 private:
  M5Canvas& canvas_;
};

// ---------------- SD backend ----------------

class SdFileBackend : public FileBackend {
 public:
  static bool allowedPath(const char* path) {
    return StorageGuard::pathAllowed("/pocket", path, 96);
  }
  bool exists(const char* path) override { return allowedPath(path) && SD.exists(path); }

  bool read(const char* path, char* out, size_t cap, size_t* len) override {
    if (!allowedPath(path)) return false;
    File f = SD.open(path, FILE_READ);
    if (!f) return false;
    const size_t size = f.size();
    if (!StorageGuard::readAllowed((uint32_t)size, cap)) {
      f.close();
      return false;
    }
    const size_t n = f.read((uint8_t*)out, size);
    f.close();
    if (len) *len = n;
    return n == size;
  }

  bool writeAtomic(const char* path, const char* data, size_t len) override {
    if (!allowedPath(path) || !data) return false;
    const uint32_t partitionCap = gSdVoiceBytesCap > 0 ? gSdVoiceBytesCap : StorageGuard::kMaxWriteBytes;
    // Reserve free space; never fill or format the card.
    if (SD.totalBytes() > SD.usedBytes() &&
        SD.totalBytes() - SD.usedBytes() < (uint64_t)len + StorageGuard::kReserveBytes) {
      return false;
    }
    if (len > StorageGuard::kMaxWriteBytes) return false;
    (void)partitionCap;
    char tmp[96];
    snprintf(tmp, sizeof(tmp), "%s.tmp", path);
    File f = SD.open(tmp, FILE_WRITE);
    if (!f) return false;
    const size_t written = f.write((const uint8_t*)data, len);
    f.close();
    if (written != len) {
      SD.remove(tmp);
      return false;
    }
    if (SD.exists(path) && !SD.remove(path)) {
      SD.remove(tmp);
      return false;
    }
    if (!SD.rename(tmp, path)) {
      SD.remove(tmp);
      return false;
    }
    return true;
  }

  bool remove(const char* path) override { return allowedPath(path) && SD.remove(path); }
  bool rename(const char* from, const char* to) override {
    return allowedPath(from) && allowedPath(to) && SD.rename(from, to);
  }

  bool ensureDir(const char* dir) override {
    if (!allowedPath(dir)) return false;
    if (SD.exists(dir)) return true;
    return SD.mkdir(dir);
  }
  static uint32_t gSdVoiceBytesCap;

  int list(const char* dir, const char* prefix, FileEntry* out, int max) override {
    if (!out || max <= 0) return 0;
    if (!prefix) prefix = "";
    File root = SD.open(dir);
    if (!root || !root.isDirectory()) return 0;
    int n = 0;
    File entry = root.openNextFile();
    while (entry && n < max) {
      if (!entry.isDirectory()) {
        const char* rawName = entry.name();
        const char* slash = strrchr(rawName, '/');
        const char* name = slash ? slash + 1 : rawName;
        if (strncmp(name, prefix, strlen(prefix)) == 0) {
          strncpy(out[n].name, name, sizeof(out[n].name) - 1);
          out[n].name[sizeof(out[n].name) - 1] = 0;
          out[n].size = (uint32_t)entry.size();
          ++n;
        }
      }
      entry.close();
      entry = root.openNextFile();
    }
    root.close();
    return n;
  }

  uint64_t capacityBytes() const override {
    if (SD.cardType() == CARD_NONE) return 0;
    return SD.totalBytes();
  }
};

// ---------------- ESP32 HTTP(S) transport ----------------

class EspHttpTransport : public HttpTransport {
 public:
  uint8_t* buffer() { return buf_; }
  size_t bufferCapacity() const { return sizeof(buf_); }

  bool request(const HttpRequest& req, HttpResponse& resp) override {
    resp = HttpResponse{};
    if (WiFi.status() != WL_CONNECTED) return false;
    if (!req.path || req.path[0] != '/') return false;
    char base[128];
    strncpy(base, POCKET_API_BASE, sizeof(base) - 1);
    base[sizeof(base) - 1] = 0;
    size_t bl = strlen(base);
    while (bl > 0 && base[bl - 1] == '/') base[--bl] = 0;
    std::string url = std::string(base) + req.path;
    const bool isHttps = strncmp(base, "https://", 8) == 0;

    HTTPClient http;
    http.setTimeout(20000);
    http.setConnectTimeout(5000);
    WiFiClient plain;
    WiFiClientSecure secure;
    if (isHttps) {
      const char* ca = POCKET_API_CA_CERT;
      if (!ca || !ca[0]) return false;  // Never bypass TLS verification.
      secure.setCACert(ca);
      if (!http.begin(secure, String(url.c_str()))) return false;
    } else {
      if (!http.begin(plain, String(url.c_str()))) return false;
    }
    if (req.contentType && req.contentType[0]) http.addHeader("Content-Type", req.contentType);
    if (req.authHeader && req.authHeader[0]) http.addHeader("Authorization", req.authHeader);
    http.addHeader("X-Pocket-Device", "cardputer-adv");

    int code = 0;
    if (strcmp(req.method, "POST") == 0) {
      code = http.POST(const_cast<uint8_t*>(req.body), req.bodyLen);
    } else {
      code = http.GET();
    }
    if (code <= 0) {
      http.end();
      return false;
    }
    const int announced = http.getSize();
    if (announced > (int)(sizeof(buf_) - 1)) {
      resp.status = code;
      resp.overflow = true;
      http.end();
      return true;
    }
    WiFiClient* stream = http.getStreamPtr();
    size_t total = 0;
    const uint32_t deadline = millis() + 20000;
    while (stream && (http.connected() || stream->available()) && (int32_t)(deadline - millis()) > 0) {
      const int avail = stream->available();
      if (avail > 0) {
        size_t room = sizeof(buf_) - 1 - total;
        if (room == 0) {
          resp.overflow = true;
          break;
        }
        int take = avail;
        if ((size_t)take > room) take = (int)room;
        const int got = stream->read(buf_ + total, take);
        if (got > 0) total += (size_t)got;
      } else if (announced >= 0 && total >= (size_t)announced) {
        break;
      } else if (!http.connected()) {
        break;
      } else {
        delay(1);
      }
    }
    String ct = http.header("Content-Type");
    strncpy(ctype_, ct.c_str(), sizeof(ctype_) - 1);
    ctype_[sizeof(ctype_) - 1] = 0;
    if (total < sizeof(buf_)) buf_[total] = 0;
    resp.body = buf_;
    resp.bodyLen = total;
    resp.contentType = ctype_;
    resp.status = code;
    http.end();
    return true;
  }

 private:
  uint8_t buf_[kEspMaxResponse];
  char ctype_[64] = {0};
};

uint32_t SdFileBackend::gSdVoiceBytesCap = 0;

DeviceClock gClock;
MockPortable* gMock = nullptr;
UiModel gUi;
M5Canvas gCanvas(&M5Cardputer.Display);
float gPace = 0;
int gBlink = 0;
uint32_t gLastAnim = 0;
bool gNeedDraw = true;
char gAskBuf[81];

MemoryFileBackend gRamFs;
SdFileBackend gSdFs;
OfflineStore gStore;
bool gSdMounted = false;
bool gStoreReady = false;
uint32_t gSdVoiceBytes = 0;

EspHttpTransport gTransport;
LanSession gLan;
bool gLiveMode = false;
bool gLiveConfigured = false;
bool gLiveOnline = false;
uint32_t gLastReconnectAttempt = 0;
uint32_t gLastLiveOk = 0;
bool gLiveEverConnected = false;
bool gTextOnly = false;
bool gRecording = false;
bool gPttChunkQueued = false;
uint32_t gPttChunkStartMs = 0;
int gPttCompletedSamples = 0;
bool gPttDownPrev = false;
bool gTimerAlerted = false;
RecoveryBackoff gNetBackoff(2000, 60000);
TurnGate gTurn(120000);
AudioBudget gAudio(kPttBufSize - 44, kEspMaxResponse);
DisplayDirty gDisplayDirty;
StorageDecision gStorageDecision;
uint32_t gLastFrameMs = 0;
uint32_t gRenderRows = 0;
uint32_t gRenderSkippedRows = 0;
AppMode gMode = AppMode::Chat;
CountdownTimer gTimer;
TextGame gGame;
MotionSettings gMotionSettings;
MotionDetector gMotion(gMotionSettings);

uint8_t gPttBuf[kPttBufSize];

void drawUi();
void drawForWait();

void setBody(const char* text) {
  gUi.setBody(text);
  gNeedDraw = true;
}

void setNotice(const char* text) {
  char msg[140];
  snprintf(msg, sizeof(msg), "[%s]\n%s", modeName(gMode), text);
  setBody(msg);
}

void updateLiveStatus() {
  if (!gLiveMode) return;
  StatusSnapshot snap{};
  snap.online = gLiveOnline;
  snap.stale = !gLiveOnline;
  snap.ts = gLiveOnline ? gClock.nowMs() : 0;
  snprintf(snap.label, sizeof(snap.label), "LAN");
  snprintf(snap.detail, sizeof(snap.detail), "%s", gLiveOnline ? "connected" : "stale");
  const bool wasStale = gUi.statusStale;
  gUi.applyStatus(snap);
  if (gLiveOnline && wasStale && gUi.state == DroidState::Offline) gUi.state = DroidState::Idle;
  if (!gLiveOnline && !wasStale) gUi.state = DroidState::Offline;
  gNeedDraw = true;
}

uint32_t epochNowSec() {
  if (gLiveMode && WiFi.status() == WL_CONNECTED) {
    const time_t t = time(nullptr);
    if (t > 1700000000) return (uint32_t)t;
  }
  return (uint32_t)(POCKET_CLOCK_BASE_EPOCH + (uint64_t)millis() / 1000ULL);
}

void writeWavHeader(uint8_t* buf, uint32_t dataBytes, uint32_t sampleRate) {
  memset(buf, 0, 44);
  memcpy(buf, "RIFF", 4);
  const uint32_t riffSize = 36 + dataBytes;
  memcpy(buf + 4, &riffSize, 4);
  memcpy(buf + 8, "WAVE", 4);
  memcpy(buf + 12, "fmt ", 4);
  const uint32_t fmtSize = 16;
  memcpy(buf + 16, &fmtSize, 4);
  const uint16_t pcm = 1, channels = 1, blockAlign = 2, bits = 16;
  const uint32_t byteRate = sampleRate * 2;
  memcpy(buf + 20, &pcm, 2);
  memcpy(buf + 22, &channels, 2);
  memcpy(buf + 24, &sampleRate, 4);
  memcpy(buf + 28, &byteRate, 4);
  memcpy(buf + 32, &blockAlign, 2);
  memcpy(buf + 34, &bits, 2);
  memcpy(buf + 36, "data", 4);
  memcpy(buf + 40, &dataBytes, 4);
}

void stopAudio() {
  M5Cardputer.Speaker.stop();
  gAudio.release();
  if (gRecording) {
    M5Cardputer.Mic.end();
    gRecording = false;
    gPttChunkQueued = false;
    gPttCompletedSamples = 0;
  }
}

void refreshModelUi() {
  if (gLiveMode && gLiveOnline) {
    gLan.refreshModel();
  }
  gNeedDraw = true;
}

void applyLiveChatResult(const LanChatResult& result, bool spoken) {
  gUi.state = DroidState::Replying;
  const char* r = result.reply;
  if (strstr(r, "not sure") || strstr(r, "uncertain") || strstr(r, "I don't know") || strstr(r, "?") != nullptr) {
    gUi.state = DroidState::Uncertain;
  } else if (strstr(r, "Great") || strstr(r, "Done!") || strstr(r, "happy") != nullptr) {
    gUi.state = DroidState::Happy;
  }
  char body[620];
  if (result.fromStt && result.transcript[0]) {
    snprintf(body, sizeof(body), "You: %s\n%s", result.transcript, r);
  } else {
    snprintf(body, sizeof(body), "%s", r);
  }
  setBody(body);
  gLastLiveOk = millis();
  gLiveOnline = true;
  updateLiveStatus();
  gUi.state = (strstr(r, "not sure") || strstr(r, "uncertain") || strstr(r, "I don't know") || strstr(r, "?") != nullptr)
                  ? DroidState::Uncertain
                  : (strstr(r, "Great") || strstr(r, "Done!") || strstr(r, "happy") != nullptr)
                        ? DroidState::Happy
                        : DroidState::Replying;
  (void)spoken;
}

void speakReply(const char* reply) {
  if (!gLiveMode || gTextOnly || !gLiveOnline || WiFi.status() != WL_CONNECTED) return;
  if (M5Cardputer.Speaker.isPlaying()) {
    M5Cardputer.Speaker.stop();
    gAudio.endPlayback();
  }
  const uint8_t* wav = nullptr;
  size_t wavLen = 0;
  if (gLan.speakFetch(reply, &wav, &wavLen) && wav && wavLen > 44) {
    // Bounded playback: reject a WAV larger than the fixed response budget.
    if (gAudio.beginPlayback(wavLen)) {
      M5Cardputer.Speaker.playWav(wav, wavLen);
    }
  }
}

void sendLiveText(const char* text) {
  if (!gLiveOnline) {
    setNotice("Offline. Use Notes/Cards locally or reconnect WiFi. Typed chat was not sent.");
    gUi.state = DroidState::Offline;
    gNeedDraw = true;
    return;
  }
  if (!gTurn.begin(millis())) {
    setBody("Busy: a previous turn is still in flight. Wait or press Esc.");
    return;
  }
  gUi.state = DroidState::Thinking;
  setBody("Thinking on LAN model...");
  drawForWait();
  LanChatResult result;
  const bool ok = gLan.askText(text, &result);
  gTurn.complete(millis());
  if (!ok) {
    char err[120];
    snprintf(err, sizeof(err), "Chat failed: %s", gLan.lastError());
    setBody(err);
    gUi.state = DroidState::Offline;
    if (WiFi.status() == WL_CONNECTED) {
      // Transport failure marks the live link stale without pretending the model replied.
      gLiveOnline = false;
      updateLiveStatus();
    }
    return;
  }
  gLiveOnline = true;
  applyLiveChatResult(result, !gTextOnly);
  speakReply(result.reply);
}

// Draw once before a blocking LAN call so the thinking/listening state is visible.
void drawForWait() {
  drawUi();
  gNeedDraw = false;
}

void startPtt() {
  if (gMode != AppMode::Chat) return;
  if (gRecording) return;
  if (M5Cardputer.Speaker.isPlaying()) M5Cardputer.Speaker.stop();
  if (!gLiveMode) {
    gUi.state = DroidState::Listening;
    setBody("Listening (mock PTT)... release BtnA to ask mock.");
    return;
  }
  if (!gLiveOnline || WiFi.status() != WL_CONNECTED) {
    setNotice("Offline. Cannot record PTT in live mode.");
    return;
  }
  memset(gPttBuf, 0, sizeof(gPttBuf));
  gPttCompletedSamples = 0;
  gPttChunkQueued = false;
  gAudio.release();
  gAudio.beginCapture((size_t)kPttChunkSamples * 2U);
  gRecording = true;
  gUi.state = DroidState::Listening;
  setBody("Listening... release BtnA to send.");
  int16_t* pcm = (int16_t*)(gPttBuf + 44);
  if (M5Cardputer.Mic.record(pcm, kPttChunkSamples, kPttRate, false)) {
    gPttChunkQueued = true;
    gPttChunkStartMs = millis();
  } else {
    gRecording = false;
    setBody("Mic did not start. Check microphone.");
  }
}

void queuePttChunk(int sampleOffset) {
  if (sampleOffset < 0 || sampleOffset + kPttChunkSamples > kPttMaxSamples) return;
  if (!gAudio.addChunk((size_t)kPttChunkSamples * 2U)) return;
  int16_t* pcm = (int16_t*)(gPttBuf + 44) + sampleOffset;
  if (M5Cardputer.Mic.record(pcm, kPttChunkSamples, kPttRate, false)) {
    gPttChunkQueued = true;
    gPttChunkStartMs = millis();
  }
}

void pollPttCapture() {
  if (!gRecording) return;
  const bool pressed = M5Cardputer.BtnA.isPressed();
  if (gPttChunkQueued) {
    // Wait for the queued 100 ms chunk to finish (guard against startup race).
    if (M5Cardputer.Mic.isRecording() == 0 && (uint32_t)(millis() - gPttChunkStartMs) >= 40U) {
      gPttChunkQueued = false;
      if (gPttCompletedSamples + kPttChunkSamples <= kPttMaxSamples) {
        gPttCompletedSamples += kPttChunkSamples;
      }
      if (gRecording && pressed && gPttCompletedSamples + kPttChunkSamples <= kPttMaxSamples) {
        queuePttChunk(gPttCompletedSamples);
      }
    }
  } else if (gRecording && pressed && gPttCompletedSamples + kPttChunkSamples <= kPttMaxSamples) {
    queuePttChunk(gPttCompletedSamples);
  }
}

void finishPtt() {
  if (!gRecording) return;
  M5Cardputer.Mic.end();
  gAudio.endCapture();
  gRecording = false;
  const int samples = gPttCompletedSamples;
  gPttChunkQueued = false;
  gPttCompletedSamples = 0;
  if (!gLiveMode) {
    gUi.state = DroidState::Thinking;
    setBody("Thinking (mock voice)...");
    if (gMock && !gMock->busy()) {
      gMock->beginAsk("voice note", AskMode::Ptt);
    }
    return;
  }
  if (samples < kPttMinSamples) {
    setBody("Too short. Hold BtnA while speaking.");
    gUi.state = DroidState::Idle;
    return;
  }
  if (!gTurn.begin(millis())) {
    setBody("Busy: a previous turn is still in flight. Wait or press Esc.");
    return;
  }
  const uint32_t dataBytes = (uint32_t)samples * 2U;
  writeWavHeader(gPttBuf, dataBytes, kPttRate);
  gUi.state = DroidState::Thinking;
  setBody("Transcribing and thinking...");
  drawForWait();
  LanChatResult result;
  const bool ok = gLan.askPtt(gPttBuf, 44 + dataBytes, &result);
  gTurn.complete(millis());
  if (ok) {
    gLiveOnline = true;
    applyLiveChatResult(result, !gTextOnly);
    speakReply(result.reply);
    return;
  }
  // Keep the WAV safely for later sync when possible.
  char err[120];
  snprintf(err, sizeof(err), "PTT failed: %s", gLan.lastError());
  if (gStoreReady) {
    uint32_t id = 0;
    gSdVoiceBytes = (uint32_t)44 + dataBytes;
    if (gStore.queueVoiceNote("ptt", gPttBuf, 44 + dataBytes, (uint64_t)epochNowSec(), &id) > 0) {
      char msg[160];
      snprintf(msg, sizeof(msg), "%s\nSaved voice note #%u (%d queued). Use QUEUE mode to sync.", err, (unsigned)id,
               gStore.voiceQueueCount());
      setBody(msg);
      gUi.state = DroidState::Offline;
      return;
    }
  }
  setBody(err);
  gUi.state = DroidState::Offline;
}

bool syncVoiceQueue(char* summary, size_t cap) {
  if (!gStoreReady) {
    snprintf(summary, cap, "No offline storage.");
    return false;
  }
  if (!gLiveMode || !gLiveOnline || WiFi.status() != WL_CONNECTED) {
    snprintf(summary, cap, "Offline. %d voice note(s) stay queued.", gStore.voiceQueueCount());
    return false;
  }
  int sent = 0;
  int pending = gStore.voiceQueueCount();
  uint32_t ids[OfflineStore::kMaxVoiceNotes];
  for (int i = 0; i < pending; ++i) ids[i] = gStore.voiceQueue()[i].id;
  for (int i = 0; i < pending; ++i) {
    size_t len = 0;
    if (!gStore.readVoiceNote(ids[i], gPttBuf, sizeof(gPttBuf), &len)) {
      snprintf(summary, cap, "Could not read voice note #%u.", (unsigned)ids[i]);
      return false;
    }
    LanChatResult result;
    if (!gLan.askPtt(gPttBuf, len, &result)) {
      snprintf(summary, cap, "Sync stopped at note #%u: %s\n%d sent, %d remain.", (unsigned)ids[i],
               gLan.lastError(), sent, gStore.voiceQueueCount());
      return false;
    }
    gStore.markVoiceNoteSynced(ids[i]);
    ++sent;
    if (i == pending - 1) {
      applyLiveChatResult(result, !gTextOnly);
      speakReply(result.reply);
    }
  }
  snprintf(summary, cap, "Synced %d voice note(s).", sent);
  gNeedDraw = true;
  return sent > 0;
}

void showHandoffCode() {
  char code[40] = {0};
  if (gLiveMode && gLan.handoffCode(code, sizeof(code))) {
    char msg[180];
    snprintf(msg, sizeof(msg), "Session code: %s\nType join CODE on another device (same profile).", code);
    setBody(msg);
  } else if (gLiveMode) {
    setBody("No session yet. Send one message first, then handoff.");
  } else {
    setBody("Handoff is available in live LAN mode. Configure WiFi in pocket_config.h.");
  }
}

void handleJoin(const char* arg) {
  if (!gLiveMode) {
    setBody("Join is available in live LAN mode only.");
    return;
  }
  char code[40];
  strncpy(code, arg, sizeof(code) - 1);
  code[sizeof(code) - 1] = 0;
  // Trim trailing spaces.
  size_t n = strlen(code);
  while (n > 0 && code[n - 1] == ' ') code[--n] = 0;
  if (!code[0]) {
    setBody("Usage: join <conversation-code>");
    return;
  }
  if (gLan.joinConversation(code)) {
    char msg[100];
    snprintf(msg, sizeof(msg), "Joined session %s. Next message continues there.", code);
    setBody(msg);
  } else {
    char msg[140];
    snprintf(msg, sizeof(msg), "Join failed: %s", gLan.lastError());
    setBody(msg);
  }
}

bool parseDuration(const char* s, uint32_t* out) {
  if (!s || !s[0] || !out) return false;
  char* end = nullptr;
  unsigned long v = strtoul(s, &end, 10);
  if (end == s) return false;
  char unit = *end;
  uint32_t mult = 1;
  if (unit == 'm' || unit == 'M') mult = 60;
  else if (unit == 'h' || unit == 'H') mult = 3600;
  else if (unit && unit != 's' && unit != 'S') return false;
  size_t used = (size_t)(end - s) + (unit ? 1 : 0);
  if (s[used] != 0 && s[used] != ' ') return false;
  if (v == 0 || v > 86400) return false;
  *out = (uint32_t)(v * mult);
  return true;
}

void runUnitOrCalc(const char* text) {
  const char* to = strstr(text, " to ");
  if (!to) {
    // Also accept "in" conversion syntax: 10 km in mi
    to = strstr(text, " in ");
  }
  if (to) {
    char lhs[40];
    size_t l = (size_t)(to - text);
    if (l >= sizeof(lhs)) l = sizeof(lhs) - 1;
    memcpy(lhs, text, l);
    lhs[l] = 0;
    char valStr[24], from[12], target[12];
    if (sscanf(lhs, "%23s %11s", valStr, from) == 2 && sscanf(to + 4, "%11s", target) == 1) {
      char* end = nullptr;
      double val = strtod(valStr, &end);
      if (end != valStr && *end == 0) {
        double out = 0;
        if (convertUnits(val, from, target, &out)) {
          char outStr[32], msg[100];
          formatNumber(out, outStr, sizeof(outStr));
          snprintf(msg, sizeof(msg), "%s %s = %s %s", valStr, from, outStr, target);
          setBody(msg);
          return;
        }
        setBody("Unknown unit. Examples: 10 km to mi, 72 f to c, 500 ml to cup.");
        return;
      }
    }
  }
  double out = 0;
  char err[32];
  if (calcEval(text, &out, err, sizeof(err))) {
    char outStr[32], msg[80];
    formatNumber(out, outStr, sizeof(outStr));
    snprintf(msg, sizeof(msg), "%s = %s", text, outStr);
    setBody(msg);
  } else {
    char msg[80];
    snprintf(msg, sizeof(msg), "Calc error: %s", err[0] ? err : "invalid expression");
    setBody(msg);
  }
}

void handleToolInput(AppMode mode, const char* text) {
  const char* t = text;
  while (*t == ' ') ++t;
  char msg[900];
  if (mode == AppMode::Notes) {
    if (!gStoreReady) {
      setBody("Offline storage unavailable.");
      return;
    }
    if (strncmp(t, "add ", 4) == 0) {
      int id = gStore.addNote(t + 4, (uint64_t)epochNowSec());
      if (id > 0) {
        snprintf(msg, sizeof(msg), "Note #%d saved (%d/%d).", id, gStore.noteCount(), OfflineStore::kMaxNotes);
      } else {
        snprintf(msg, sizeof(msg), "Could not save note: %s", gStore.lastError());
      }
      setBody(msg);
    } else if (strncmp(t, "del ", 4) == 0) {
      uint32_t id = (uint32_t)strtoul(t + 4, nullptr, 10);
      setBody(gStore.deleteNote(id) ? "Note deleted." : "Note not found.");
    } else {
      if (gStore.noteCount() == 0) {
        setBody("No notes. Type: add <text>. Then Enter.");
        return;
      }
      int off = snprintf(msg, sizeof(msg), "Notes (%d/%d, %s):", gStore.noteCount(), OfflineStore::kMaxNotes,
                         gSdMounted ? "SD" : "RAM session only");
      for (int i = 0; i < gStore.noteCount() && off + 260 < (int)sizeof(msg); ++i) {
        off += snprintf(msg + off, sizeof(msg) - (size_t)off, "\n%u. %s", (unsigned)gStore.notes()[i].id,
                        gStore.notes()[i].text);
      }
      setBody(msg);
    }
    return;
  }
  if (mode == AppMode::Cards) {
    if (!gStoreReady) {
      setBody("Offline storage unavailable.");
      return;
    }
    if (strncmp(t, "add ", 4) == 0) {
      const char* p = t + 4;
      const char* bar1 = strchr(p, '|');
      const char* bar2 = bar1 ? strchr(bar1 + 1, '|') : nullptr;
      if (!bar1) {
        setBody("Usage: add front | back | subject");
        return;
      }
      char front[81], back[161], subject[32] = "General";
      size_t fl = (size_t)(bar1 - p);
      if (fl >= sizeof(front)) fl = sizeof(front) - 1;
      memcpy(front, p, fl);
      front[fl] = 0;
      const char* bstart = bar1 + 1;
      const char* bend = bar2 ? bar2 : bstart + strlen(bstart);
      size_t bl = (size_t)(bend - bstart);
      if (bl >= sizeof(back)) bl = sizeof(back) - 1;
      memcpy(back, bstart, bl);
      back[bl] = 0;
      if (bar2) {
        strncpy(subject, bar2 + 1, sizeof(subject) - 1);
        subject[sizeof(subject) - 1] = 0;
      }
      int id = gStore.addCard(front, back, subject, (uint64_t)epochNowSec());
      if (id > 0) snprintf(msg, sizeof(msg), "Card #%d saved (%d/%d). Due now.", id, gStore.cardCount(), OfflineStore::kMaxCards);
      else snprintf(msg, sizeof(msg), "Could not save card: %s", gStore.lastError());
      setBody(msg);
    } else if (strncmp(t, "review ", 7) == 0) {
      unsigned id = 0;
      int q = -1;
      if (sscanf(t + 7, "%u %d", &id, &q) == 2 && q >= 0 && q <= 5) {
        Flashcard c;
        if (gStore.reviewCard(id, q, (uint64_t)epochNowSec(), &c)) {
          char dur[24];
          formatDuration(c.intervalDays * 86400U, dur, sizeof(dur));
          snprintf(msg, sizeof(msg), "Card %u reviewed. Next due in %s.", id, dur);
          gUi.state = q >= 4 ? DroidState::Happy : DroidState::Idle;
        } else {
          snprintf(msg, sizeof(msg), "Review failed. Usage: review ID 0-5");
        }
        setBody(msg);
      } else {
        setBody("Usage: review ID 0-5 (0 again, 5 easy)");
      }
    } else if (strncmp(t, "reveal ", 7) == 0) {
      unsigned id = (unsigned)strtoul(t + 7, nullptr, 10);
      if (id >= 1 && id <= (unsigned)gStore.cardCount()) {
        const Flashcard& c = gStore.cards()[id - 1];
        snprintf(msg, sizeof(msg), "#%u [%s]\n%s\n=> %s", id, c.subject, c.front, c.back);
        setBody(msg);
      } else {
        setBody("Card not found.");
      }
    } else if (strncmp(t, "del ", 4) == 0) {
      uint32_t id = (uint32_t)strtoul(t + 4, nullptr, 10);
      setBody(gStore.deleteCard(id) ? "Card deleted." : "Card not found.");
    } else if (strncmp(t, "import ", 7) == 0) {
      // Allow pipe-separated import from the keyboard: import front | back | subject
      const char* line = t + 7;
      char deck[512];
      snprintf(deck, sizeof(deck), "front\tback\tsubject\n%s\n", line);
      int n = gStore.importCards(deck, (uint64_t)epochNowSec());
      if (n > 0) snprintf(msg, sizeof(msg), "Imported %d card(s). Total %d.", n, gStore.cardCount());
      else snprintf(msg, sizeof(msg), "Import failed. Use: import front | back | subject");
      setBody(msg);
    } else if (strncmp(t, "export", 6) == 0) {
      char deck[1200];
      int n = gStore.exportCards(deck, sizeof(deck));
      if (n > 0) {
        char out[500];
        strncpy(out, deck, sizeof(out) - 1);
        out[sizeof(out) - 1] = 0;
        setBody(out);
      } else {
        setBody("Nothing to export or deck too large for screen.");
      }
    } else {
      Flashcard due[OfflineStore::kMaxCards];
      int dc = gStore.dueCards((uint64_t)epochNowSec(), due, 5);
      int off = snprintf(msg, sizeof(msg), "Cards %d/%d. Due now: %d%s", gStore.cardCount(),
                         OfflineStore::kMaxCards, dc, gSdMounted ? " [SD]" : " [RAM]");
      if (dc == 0) {
        off += snprintf(msg + off, sizeof(msg) - (size_t)off, "\nNo cards due. Add: add front | back | subject");
      } else {
        for (int i = 0; i < dc && off + 90 < (int)sizeof(msg); ++i) {
          off += snprintf(msg + off, sizeof(msg) - (size_t)off, "\n#%u %s = ?", (unsigned)due[i].id, due[i].front);
        }
        off += snprintf(msg + off, sizeof(msg) - (size_t)off, "\nreveal ID | review ID 0-5");
      }
      setBody(msg);
    }
    return;
  }
  if (mode == AppMode::Timer) {
    if (strncmp(t, "start ", 6) == 0) {
      uint32_t sec = 0;
      if (!parseDuration(t + 6, &sec)) {
        setBody("Usage: start 5 (seconds), start 5m, start 2h. Max 24h.");
        return;
      }
      gTimer.start(millis(), sec);
      gTimerAlerted = false;
      char dur[24];
      formatDuration(sec, dur, sizeof(dur));
      snprintf(msg, sizeof(msg), "Timer started for %s.", dur);
      setBody(msg);
    } else if (strncmp(t, "stop", 4) == 0) {
      gTimer.stop();
      setBody("Timer stopped.");
    } else {
      gTimer.tick(millis());
      char dur[24];
      formatDuration(gTimer.remainingSec(), dur, sizeof(dur));
      if (gTimer.running()) snprintf(msg, sizeof(msg), "Timer running: %s left. Type stop.", dur);
      else if (gTimer.expired()) setBody("Timer done! Type start 5 to set another.");
      else setBody("No timer. Type start 5 or start 5m.");
      if (gTimer.running()) setBody(msg);
    }
    return;
  }
  if (mode == AppMode::Calc) {
    if (!t[0]) {
      setBody("Type a sum (2+2*3), or units: 10 km to mi, 72 f to c.");
      return;
    }
    runUnitOrCalc(t);
    return;
  }
  if (mode == AppMode::Ref) {
    if (!t[0]) {
      int off = snprintf(msg, sizeof(msg), "Reference library (offline):");
      for (int i = 0; i < referenceCount() && off + 40 < (int)sizeof(msg); ++i) {
        off += snprintf(msg + off, sizeof(msg) - (size_t)off, "\n%s", referenceAt(i)->key);
      }
      off += snprintf(msg + off, sizeof(msg) - (size_t)off, "\nType a topic: cpr, wifi, battery, units, cable, timer");
      setBody(msg);
      return;
    }
    const ReferenceItem* item = referenceLookup(t);
    if (item) {
      snprintf(msg, sizeof(msg), "%s\n%s", item->title, item->body);
      setBody(msg);
    } else {
      setBody("Topic not found. Try cpr, wifi, battery, units, cable, timer.");
    }
    return;
  }
  if (mode == AppMode::Game) {
    if (!t[0]) {
      char p[120];
      snprintf(p, sizeof(p), "Offline quiz. Score %d, streak %d.\n%s", gGame.score, gGame.streak, gGame.prompt());
      setBody(p);
      return;
    }
    bool correct = false;
    char result[80];
    gGame.answer(t, &correct, result, sizeof(result));
    snprintf(msg, sizeof(msg), "%s\nNext: %s", result, gGame.prompt());
    gUi.state = correct ? DroidState::Happy : DroidState::Uncertain;
    setBody(msg);
    return;
  }
  if (mode == AppMode::Queue) {
    if (!gStoreReady) {
      setBody("Offline storage unavailable.");
      return;
    }
    if (!t[0] || strncmp(t, "list", 4) == 0) {
      if (gStore.voiceQueueCount() == 0) {
        char m[100];
        snprintf(m, sizeof(m), "Voice queue empty. Synced %u.", (unsigned)gStore.syncedVoiceNoteCount());
        setBody(m);
        return;
      }
      int off = snprintf(msg, sizeof(msg), "Voice queue %d (synced %u, %s):", gStore.voiceQueueCount(),
                         (unsigned)gStore.syncedVoiceNoteCount(), gSdMounted ? "SD" : "RAM");
      for (int i = 0; i < gStore.voiceQueueCount() && off + 60 < (int)sizeof(msg); ++i) {
        off += snprintf(msg + off, sizeof(msg) - (size_t)off, "\n#%u %s (%u B)", (unsigned)gStore.voiceQueue()[i].id,
                        gStore.voiceQueue()[i].label, (unsigned)gStore.voiceQueue()[i].bytes);
      }
      off += snprintf(msg + off, sizeof(msg) - (size_t)off, "\nType sync to send pending notes.");
      setBody(msg);
    } else if (strncmp(t, "sync", 4) == 0) {
      char summary[160];
      syncVoiceQueue(summary, sizeof(summary));
      setBody(summary);
    } else if (strncmp(t, "del ", 4) == 0) {
      uint32_t id = (uint32_t)strtoul(t + 4, nullptr, 10);
      setBody(gStore.markVoiceNoteSynced(id) ? "Queued voice note discarded." : "Voice note not found.");
    } else {
      setBody("Queue commands: list, sync, del ID");
    }
    return;
  }
  (void)msg;
}

void cycleMode() {
  switch (gMode) {
    case AppMode::Chat:
      gMode = AppMode::Notes;
      break;
    case AppMode::Notes:
      gMode = AppMode::Cards;
      break;
    case AppMode::Cards:
      gMode = AppMode::Timer;
      break;
    case AppMode::Timer:
      gMode = AppMode::Calc;
      break;
    case AppMode::Calc:
      gMode = AppMode::Ref;
      break;
    case AppMode::Ref:
      gMode = AppMode::Game;
      break;
    case AppMode::Game:
      gMode = AppMode::Queue;
      break;
    case AppMode::Queue:
      gMode = AppMode::Chat;
      break;
  }
  gUi.scroll = 0;
  gUi.state = DroidState::Idle;
  handleToolInput(gMode, "");
  if (gMode == AppMode::Chat) {
    setBody("Chat mode. Type a question or hold BtnA for PTT. Fn+4 cycles tools. Fn+3 live/mock. Fn+5 text-only. Fn+6 handoff.");
  }
  gNeedDraw = true;
}

void handleSubmit(const char* text) {
  if (gMode != AppMode::Chat) {
    handleToolInput(gMode, text);
    return;
  }
  if (strncmp(text, "join ", 5) == 0) {
    handleJoin(text + 5);
    return;
  }
  if (strcmp(text, "handoff") == 0 || strcmp(text, "session") == 0) {
    showHandoffCode();
    return;
  }
  if (gLiveMode) {
    sendLiveText(text);
  } else {
    if (!gMock || gMock->busy()) return;
    if (!gMock->beginAsk(text, AskMode::Text)) return;
    gUi.state = DroidState::Thinking;
    setBody("Thinking...");
  }
}

void attemptLiveConnect() {
  if (!gLiveConfigured) return;
  if (WiFi.status() != WL_CONNECTED) {
    gLiveOnline = false;
    gUi.state = DroidState::Offline;
    updateLiveStatus();
    return;
  }
  gLan.registerDevice();
  const bool ok = gLan.refreshModel() || gLan.health(nullptr, 0);
  gLiveOnline = ok;
  if (ok) {
    gNetBackoff.onSuccess();
    gLiveEverConnected = true;
    gLastLiveOk = millis();
    char msg[200];
    snprintf(msg, sizeof(msg), "LAN connected. Model: %s on %s (%s).\nType a question, hold BtnA for PTT, Fn+4 tools, Fn+6 handoff.",
             gLan.model().selected[0] ? gLan.model().selected : "unknown",
             gLan.model().host[0] ? gLan.model().host : "unknown",
             gLan.model().provider[0] ? gLan.model().provider : "unknown");
    setBody(msg);
  } else {
    const uint32_t retry = gNetBackoff.onFailure(millis());
    char msg[200];
    snprintf(msg, sizeof(msg), "LAN connected, but server probe failed: %s\nOffline tools still work. Retry in %us (Fn+2 now).",
             gLan.lastError(), (unsigned)(retry / 1000U));
    setBody(msg);
  }
  updateLiveStatus();
}

void startLiveMode() {
  if (!gLiveConfigured) {
    setNotice("Live LAN not configured. Set POCKET_WIFI_SSID in include/pocket_config.h.");
    return;
  }
  gLiveMode = true;
  gUi.state = DroidState::Thinking;
  setBody("Connecting to LAN...");
  drawForWait();
  WiFi.mode(WIFI_STA);
  WiFi.begin(POCKET_WIFI_SSID, POCKET_WIFI_PASS);
  uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED && (uint32_t)(millis() - start) < 8000U) {
    delay(100);
  }
  LanConfig cfg;
  uint8_t mac[6] = {0};
  WiFi.macAddress(mac);
  snprintf(cfg.deviceId, sizeof(cfg.deviceId), "cardputer-adv-%02x%02x%02x", mac[3], mac[4], mac[5]);
  strncpy(cfg.name, POCKET_DEVICE_NAME, sizeof(cfg.name) - 1);
  strncpy(cfg.profileId, POCKET_PROFILE_ID, sizeof(cfg.profileId) - 1);
  if (POCKET_API_TOKEN[0]) strncpy(cfg.token, POCKET_API_TOKEN, sizeof(cfg.token) - 1);
  gLan.setConfig(cfg);
  if (WiFi.status() == WL_CONNECTED) {
    configTime(0, 0, "pool.ntp.org");
    attemptLiveConnect();
  } else {
    gLiveOnline = false;
    gUi.state = DroidState::Offline;
    updateLiveStatus();
    setBody("WiFi connect failed. Offline tools still work. Check config and Fn+2 to retry.");
  }
  gNeedDraw = true;
}

void handleKeys() {
  // Physical PTT button is polled separately so it works while typing state is idle.
  const bool pttDown = M5Cardputer.BtnA.isPressed();
  if (pttDown && !gPttDownPrev) startPtt();
  if (!pttDown && gPttDownPrev) finishPtt();
  gPttDownPrev = pttDown;

  if (!M5Cardputer.Keyboard.isChange() || !M5Cardputer.Keyboard.isPressed()) return;
  auto st = M5Cardputer.Keyboard.keysState();

  KeyFlags kf;
  kf.fn = st.fn;
  kf.ctrl = st.ctrl;
  kf.esc = st.esc;
  kf.backspace = st.backspace;
  kf.del = st.del;
  kf.up = st.up;
  kf.down = st.down;
  kf.left = st.left;
  kf.right = st.right;
  const KeyAction act = decodeKeyAction(kf);
  if (act != KeyAction::None) {
    if (act == KeyAction::ScrollTop) gUi.scroll = 0;
    else if (act == KeyAction::ScrollBottom) gUi.scroll = gUi.maxScroll();
    else if (act == KeyAction::ScrollUp) gUi.scrollBy(-1);
    else if (act == KeyAction::ScrollDown) gUi.scrollBy(1);
    else if (act == KeyAction::ClearInput) gUi.clearInput();
    else if (act == KeyAction::DeleteWord) {
      int n = (int)strlen(gUi.input);
      while (n > 0 && gUi.input[n - 1] == ' ') --n;
      while (n > 0 && gUi.input[n - 1] != ' ') --n;
      gUi.input[n] = 0;
    }
    gNeedDraw = true;
    if (act == KeyAction::ScrollTop || act == KeyAction::ScrollBottom ||
        act == KeyAction::ScrollUp || act == KeyAction::ScrollDown) return;
  }
  if (st.fn && st.f8) {
    setBody("Keys: Enter send, BtnA PTT, Esc stop/clear. Fn+up/down jump scroll, Fn+left/right line scroll, Fn+Backspace clear input, Ctrl+Backspace delete word. Fn+1/2 WiFi off/on, Fn+3 live/mock, Fn+4 modes, Fn+5 text-only, Fn+6 handoff, Fn+7 model check.");
    return;
  }
  if (st.fn && st.f1) {
    if (gLiveMode) {
      WiFi.disconnect();
      gLiveOnline = false;
      gUi.state = DroidState::Offline;
      updateLiveStatus();
      setBody("WiFi disconnected. Stale status stays marked.");
    } else {
      gMock->setOnline(false);
    }
    gNeedDraw = true;
    return;
  }
  if (st.fn && st.f2) {
    if (gLiveMode) {
      setBody("Reconnecting WiFi...");
      drawForWait();
      WiFi.reconnect();
      uint32_t start = millis();
      while (WiFi.status() != WL_CONNECTED && (uint32_t)(millis() - start) < 5000U) delay(100);
      if (WiFi.status() == WL_CONNECTED) attemptLiveConnect();
      else setBody("Reconnect failed. Stale status remains.");
    } else {
      gMock->setOnline(true);
    }
    gNeedDraw = true;
    return;
  }
  if (st.fn && st.f3) {
    if (!gLiveConfigured) {
      setNotice("Set POCKET_WIFI_SSID in include/pocket_config.h to enable live LAN.");
    } else if (gLiveMode) {
      gLiveMode = false;
      WiFi.disconnect(true);
      gLiveOnline = false;
      gUi.state = DroidState::Idle;
      gUi.applyStatus(gMock->getStatus());
      setBody("Mock mode restored. Fn+3 returns to live LAN.");
    } else {
      startLiveMode();
    }
    gNeedDraw = true;
    return;
  }
  if (st.fn && st.f4) {
    cycleMode();
    return;
  }
  if (st.fn && st.f5) {
    gTextOnly = !gTextOnly;
    if (gTextOnly) M5Cardputer.Speaker.stop();
    char msg[80];
    snprintf(msg, sizeof(msg), "Text-only mode %s (spoken replies %s).", gTextOnly ? "ON" : "OFF",
             gTextOnly ? "off" : "on");
    setBody(msg);
    return;
  }
  if (st.fn && st.f6) {
    showHandoffCode();
    return;
  }
  if (st.fn && st.f7) {
    if (gLiveMode) {
      if (WiFi.status() == WL_CONNECTED) {
        refreshModelUi();
        char msg[140];
        snprintf(msg, sizeof(msg), "Model check: %s on %s (%s).",
                 gLan.model().selected[0] ? gLan.model().selected : "unknown",
                 gLan.model().host[0] ? gLan.model().host : "unknown",
                 gLan.model().state[0] ? gLan.model().state : "unknown");
        setBody(msg);
      } else {
        setBody("Offline; cannot refresh model status.");
      }
    } else {
      setBody("Mock mode: no remote model. Fn+3 enables live LAN if configured.");
    }
    return;
  }
  if (st.esc) {
    if (gRecording || M5Cardputer.Speaker.isPlaying()) {
      stopAudio();
      gTurn.cancel(millis());
      setBody("Stopped.");
      return;
    }
    gUi.clearInput();
    gUi.scroll = 0;
    gNeedDraw = true;
    return;
  }
  if (st.backspace || st.del) {
    gUi.backspace();
    gNeedDraw = true;
  }
  for (auto c : st.word) {
    if (c >= 32 && c < 127) gUi.typeChar(c);
    gNeedDraw = true;
  }
  if (st.enter) {
    char typed[81];
    if (gUi.takeInput(typed, sizeof(typed))) {
      strncpy(gAskBuf, typed, 80);
      gAskBuf[80] = 0;
      handleSubmit(gAskBuf);
    }
    gNeedDraw = true;
  }
}

void drawUi() {
  gCanvas.fillSprite(kBlack);
  bool rowDirty[UiModel::kVisibleLines] = {false};
  const char* visible[UiModel::kVisibleLines];
  for (int row = 0; row < UiModel::kVisibleLines; ++row) visible[row] = gUi.visibleLine(row);
  DirtyStats dstat;
  gDisplayDirty.compare(visible, UiModel::kVisibleLines, rowDirty, &dstat);
  gRenderRows += (uint32_t)dstat.changedRows;
  gRenderSkippedRows += (uint32_t)dstat.unchangedRows;

  // Top status bar. Stale is never painted as live; model/host are actual reported values.
  gCanvas.fillRect(0, 0, kW, 16, kBar);
  char top[48];
  if (gLiveMode) {
    if (gUi.statusStale || !gLiveOnline) {
      snprintf(top, sizeof(top), "STALE LAN");
    } else {
      const char* m = gLan.model().selected[0] ? gLan.model().selected : "model?";
      const char* h = gLan.model().host[0] ? gLan.model().host : "host?";
      snprintf(top, sizeof(top), "ONLINE %.14s@%.8s", m, h);
    }
  } else {
    snprintf(top, sizeof(top), "ONLINE mock@local");
    if (gUi.statusStale || !gUi.statusOnline) snprintf(top, sizeof(top), "STALE mock");
  }
  gCanvas.setTextSize(1);
  gCanvas.setTextDatum(top_left);
  gCanvas.setTextColor(gUi.statusStale ? kYellow : kWhite, kBlack);
  gCanvas.drawString(top, 3, 4);

  // WiFi + battery indicators on the right.
  const bool wifiOk = gLiveMode ? (WiFi.status() == WL_CONNECTED && gLiveOnline) : true;
  gCanvas.fillRect(184, 5, 5, 5, wifiOk ? kGreen : kRed);
  gCanvas.drawRect(183, 4, 7, 7, kWhite);
  const int batt = M5Cardputer.Power.getBatteryLevel();
  const int battPct = batt < 0 ? 0 : batt > 100 ? 100 : batt;
  gCanvas.drawRect(226, 4, 12, 8, kWhite);
  gCanvas.fillRect(238, 6, 2, 3, kWhite);
  gCanvas.fillRect(228, 6, (battPct * 8) / 100, 4, battPct < 20 ? kRed : kGreen);
  char battTxt[8];
  snprintf(battTxt, sizeof(battTxt), "%d%%", battPct);
  gCanvas.drawString(battTxt, 200, 4);

  // Compact Pixel Bot / droid.
  gCanvas.fillRect(0, 18, 56, 98, kBlack);
  CanvasDraw draw(gCanvas);
  const float t = millis() / 1000.0f;
  drawSamwise(draw, 4, 48, gUi.state, t, gPace, gBlink);

  // Reply pane (incremental: only rows whose text changed are redrawn).
  gCanvas.drawRect(56, 18, 182, 96, kWhite);
  gCanvas.setTextColor(kWhite, kBlack);
  gCanvas.setTextSize(1);
  char tag[24];
  if (gMode == AppMode::Chat) {
    const char* stateTag = "IDLE";
    switch (gUi.state) {
      case DroidState::Listening:
        stateTag = "LISTEN";
        break;
      case DroidState::Thinking:
        stateTag = "THINK";
        break;
      case DroidState::Replying:
        stateTag = "REPLY";
        break;
      case DroidState::Offline:
        stateTag = "OFFLINE";
        break;
      case DroidState::Happy:
        stateTag = "HAPPY";
        break;
      case DroidState::Uncertain:
        stateTag = "THINK?";
        break;
      default:
        break;
    }
    snprintf(tag, sizeof(tag), "%s%s", stateTag, gTextOnly ? " TXT" : "");
  } else {
    snprintf(tag, sizeof(tag), "%s%s", modeName(gMode), gTextOnly ? " TXT" : "");
  }
  gCanvas.fillRect(58, 20, 178, 12, kBlack);
  gCanvas.drawString(tag, 60, 21);
  if (gUi.maxScroll() > 0) {
    char sc[16];
    snprintf(sc, sizeof(sc), "%d/%d", gUi.scroll + 1, gUi.maxScroll() + 1);
    gCanvas.drawString(sc, 210, 21);
  }
  gCanvas.setTextSize(2);
  gCanvas.setTextColor(kWhite, kBlack);
  for (int row = 0; row < UiModel::kVisibleLines; ++row) {
    if (!rowDirty[row]) continue;
    gCanvas.fillRect(57, 33 + row * 16, 180, 15, kBlack);
    gCanvas.drawString(visible[row], 60, 34 + row * 16);
  }
  gCanvas.setTextSize(1);

  // Input line (tail-scroll for long text).
  gCanvas.fillRect(0, 116, kW, 19, kInputBg);
  gCanvas.drawFastHLine(0, 116, kW, kWhite);
  gCanvas.setTextColor(kWhite, kBlack);
  gCanvas.setTextSize(2);
  char line[24];
  const char* src = gUi.input;
  const int len = (int)strlen(src);
  const int vis = 17;
  if (len > vis) src = src + (len - vis);
  snprintf(line, sizeof(line), ">%s_", src);
  gCanvas.drawString(line, 3, 118);
  gCanvas.setTextSize(1);

  gCanvas.pushSprite(0, 0);
  gLastFrameMs = millis();
}

void setupStorage() {
  SPI.begin(kSdSck, kSdMiso, kSdMosi, kSdCs);
  bool mountOk = false;
  int cardType = 0;
  uint64_t total = 0;
  uint64_t freeBytes = 0;
  if (SD.begin(kSdCs, SPI, 25000000)) {
    cardType = (int)SD.cardType();
    if (cardType != CARD_NONE) {
      mountOk = true;
      total = SD.totalBytes();
      const uint64_t used = SD.usedBytes();
      freeBytes = used <= total ? total - used : 0;
    }
  }
  // Safe policy: never format; unusable or tiny/full cards fall back to RAM.
  gStorageDecision = StorageGuard::choose(mountOk, cardType, total, freeBytes);
  if (gStorageDecision.kind == StorageKind::Sd) {
    gSdMounted = true;
    gStoreReady = gStore.begin(&gSdFs, "/pocket");
    if (gStoreReady) {
      if (!SD.exists("/pocket/voice")) SD.mkdir("/pocket/voice");
    }
    if (!gStoreReady) {
      gStorageDecision = {StorageKind::Ram, "index open failed", false};
      gSdMounted = false;
    }
  }
  if (!gSdMounted) {
    // RAM-only session storage fallback; honest indicator in Notes/Cards/Queue.
    gStoreReady = gStore.begin(&gRamFs, "/pocket");
  }
}

}  // namespace

void setup() {
  auto cfg = M5.config();
  cfg.internal_spk = true;
  cfg.internal_mic = true;
  M5Cardputer.begin(cfg, true);

  M5Cardputer.Display.setRotation(0);
  if (M5Cardputer.Display.width() != kW || M5Cardputer.Display.height() != kH) {
    M5Cardputer.Display.setRotation(1);
  }
  M5Cardputer.Display.setBrightness(80);
  M5Cardputer.Display.fillScreen(kBlack);

  // 8-bit canvas is 32.4 KB (240x135) instead of 64.8 KB, leaving heap for Wi-Fi/TLS.
  gCanvas.setColorDepth(8);
  gCanvas.createSprite(kW, kH);
  gCanvas.setFont(&fonts::Font0);
  gCanvas.setTextWrap(false);

  static MockPortable mock(gClock, defaultFixtures());
  gMock = &mock;
  gUi.applyStatus(gMock->getStatus());

  setupStorage();
  MotionSettings ms;
  ms.pickupWake = POCKET_ENABLE_PICKUP_WAKE != 0;
  ms.tiltScroll = POCKET_ENABLE_TILT_SCROLL != 0;
  ms.shakeCancel = POCKET_ENABLE_SHAKE_CANCEL != 0;
  gMotion.configure(ms);

  gLiveConfigured = POCKET_WIFI_SSID[0] != 0;
  gTextOnly = false;
  gMode = AppMode::Chat;
  if (gLiveConfigured) {
    startLiveMode();
  } else {
    char msg[260];
    snprintf(msg, sizeof(msg),
             "Offline/mock mode. Storage: %s. Type a question, or Fn+4 for Notes/Cards/Timer/Calc/Ref/Game/Queue. "
             "Set WiFi in pocket_config.h for live LAN. Config: Fn+3 live/mock, Fn+5 text-only, Fn+6 handoff.",
             gSdMounted ? "microSD" : (gStorageDecision.reason ? gStorageDecision.reason : "RAM only"));
    setBody(msg);
  }
  drawUi();
  gNeedDraw = false;
}

void loop() {
  M5Cardputer.update();
  handleKeys();
  pollPttCapture();
  if (gTimer.running()) {
    gTimer.tick(millis());
    if (gTimer.expired() && !gTimerAlerted) {
      gTimerAlerted = true;
      gUi.state = DroidState::Happy;
      setBody("Timer done! Type start 5 for another, or Fn+4 to cycle modes.");
      M5Cardputer.Speaker.tone(880, 200);
    }
  }

  if (!gLiveMode) {
    gMock->tick();
    const StatusSnapshot snap = gMock->getStatus();
    const bool staleNow = !snap.online || snap.stale;
    if (staleNow != gUi.statusStale || snap.ts != gUi.statusTs || strcmp(snap.label, gUi.statusLabel) != 0) {
      const bool wasStale = gUi.statusStale;
      gUi.applyStatus(snap);
      if (staleNow && !wasStale && gUi.state == DroidState::Offline && !gMock->busy()) {
        setBody("Antenna drooped. Last status is stale.");
      }
      if (!staleNow && wasStale && !gMock->busy()) {
        setBody("Link back. Ready.");
      }
      gNeedDraw = true;
    }
    Reply reply;
    if (gMock->takeReply(reply)) {
      gUi.state = (reply.status == ReplyStatus::Error) ? DroidState::Offline : DroidState::Replying;
      setBody(reply.text);
      if (reply.status == ReplyStatus::Ok && strstr(reply.text, "?") != nullptr) {
        gUi.state = DroidState::Uncertain;
      }
      gNeedDraw = true;
    }
  } else {
    // WiFi supervision without periodic model inference calls.
    if (gLiveConfigured && WiFi.status() != WL_CONNECTED) {
      if (gLiveOnline) {
        gLiveOnline = false;
        gUi.state = DroidState::Offline;
        updateLiveStatus();
      }
      if (gNetBackoff.due(millis())) {
        gLastReconnectAttempt = millis();
        gNetBackoff.onFailure(millis());
        WiFi.reconnect();
      }
    } else if (gLiveConfigured && WiFi.status() == WL_CONNECTED && !gLiveOnline) {
      if (gNetBackoff.due(millis())) {
        gLastReconnectAttempt = millis();
        attemptLiveConnect();
      }
    }
  }

  // Optional motion gestures (off by default; gated by settings).
  const MotionSettings& ms = gMotion.settings();
  if (ms.pickupWake || ms.tiltScroll || ms.shakeCancel) {
    float ax = 0, ay = 0, az = 1;
    if (M5.Imu.getAccel(&ax, &ay, &az)) {
      MotionEvent ev = gMotion.update(millis(), ax, ay, az);
      if (ev == MotionEvent::TiltUp) {
        gUi.scrollBy(-1);
        gNeedDraw = true;
      } else if (ev == MotionEvent::TiltDown) {
        gUi.scrollBy(1);
        gNeedDraw = true;
      } else if (ev == MotionEvent::ShakeCancel) {
        if (gRecording || M5Cardputer.Speaker.isPlaying()) {
          stopAudio();
          setBody("Stopped by shake.");
        }
      } else if (ev == MotionEvent::PickupWake) {
        M5Cardputer.Display.setBrightness(80);
      }
    }
  }

  const uint32_t now = millis();
  if (now - gLastAnim >= 80) {
    gLastAnim = now;
    if (gUi.state == DroidState::Thinking || gUi.state == DroidState::Replying ||
        gUi.state == DroidState::Listening) {
      gPace += 0.18f;
    } else {
      gPace *= 0.9f;
    }
    if ((now / 80) % 37 == 0) gBlink = 3;
    if (gBlink > 0) gBlink--;
    gNeedDraw = true;
  }

  if (gNeedDraw && gDisplayDirty.due(now, 33)) {
    drawUi();
    gNeedDraw = false;
  }
}
