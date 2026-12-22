#include "clock.h"
#include "device_services.h"
#include "fixtures.h"
#include "lan_api.h"
#include "mock_portable.h"
#include "motion.h"
#include "offline_tools.h"
#include "protocol.h"
#include "ui_model.h"

#include <math.h>
#include <stdio.h>
#include <string.h>

class FakeClock : public Clock {
 public:
  uint32_t ms = 0;
  uint32_t millis() const override { return ms; }
  uint64_t nowMs() const override { return 1733960000000ULL + ms; }
  void advance(uint32_t d) { ms += d; }
};

static int gFails = 0;
static int gPasses = 0;

static void expect(bool cond, const char* name) {
  if (cond) {
    ++gPasses;
    printf("PASS  %s\n", name);
  } else {
    ++gFails;
    printf("FAIL  %s\n", name);
  }
}

static void pumpUntilReply(MockPortable& mock, FakeClock& clock, Reply& reply, uint32_t step = 50) {
  for (int i = 0; i < 200; ++i) {
    mock.tick();
    if (mock.takeReply(reply)) return;
    clock.advance(step);
  }
}

static void makeWav(unsigned char* wav, size_t len, unsigned char fill = 0x80) {
  memset(wav, 0, len);
  memcpy(wav, "RIFF", 4);
  uint32_t riffSize = (uint32_t)(len - 8);
  memcpy(wav + 4, &riffSize, 4);
  memcpy(wav + 8, "WAVE", 4);
  memcpy(wav + 12, "fmt ", 4);
  uint32_t fmtSize = 16;
  memcpy(wav + 16, &fmtSize, 4);
  uint16_t pcm = 1, ch = 1, block = 2, bits = 16;
  uint32_t rate = 8000, byteRate = 16000;
  memcpy(wav + 20, &pcm, 2);
  memcpy(wav + 22, &ch, 2);
  memcpy(wav + 24, &rate, 4);
  memcpy(wav + 28, &byteRate, 4);
  memcpy(wav + 32, &block, 2);
  memcpy(wav + 34, &bits, 2);
  memcpy(wav + 36, "data", 4);
  uint32_t dataSize = (uint32_t)(len - 44);
  memcpy(wav + 40, &dataSize, 4);
  if (len > 44) memset(wav + 44, fill, len - 44);
}

static void testOfflineStore() {
  MemoryFileBackend fs;
  OfflineStore store;
  expect(store.begin(&fs, "/pocket"), "offline store begins on empty volume");
  expect(!store.recoveredOnBoot(), "clean volume not marked recovered");

  // Bounded notes + persistence + reload.
  expect(store.addNote("Buy milk", 1000) == 1, "add note");
  expect(store.addNote("Test cable A", 1001) == 2, "add second note");
  expect(store.noteCount() == 2, "note count 2");
  OfflineStore store2;
  expect(store2.begin(&fs, "/pocket") && store2.noteCount() == 2, "notes survive reload");
  expect(strcmp(store2.notes()[1].text, "Test cable A") == 0, "note text persisted");
  expect(store2.deleteNote(1) && store2.noteCount() == 1, "delete note");
  expect(store2.notes()[0].id == 2 && strcmp(store2.notes()[0].text, "Test cable A") == 0, "delete keeps other note");
  // Capacity rejection does not silently drop notes.
  for (int i = 0; i < OfflineStore::kMaxNotes; ++i) store.addNote("filler", (uint64_t)2000 + i);
  expect(store.noteCount() == OfflineStore::kMaxNotes, "notes capped at max");
  expect(store.addNote("overflow", 9999) < 0, "overflow note rejected");
  expect(store.noteCount() == OfflineStore::kMaxNotes, "rejected note not counted");

  // Flashcards + spaced repetition + subject filter + import/export.
  MemoryFileBackend fs2;
  OfflineStore cards;
  cards.begin(&fs2, "/cards");
  uint32_t cid = 0;
  expect(cards.addCard("Capital of France", "Paris", "Geography", 100, &cid) == 1, "add flashcard");
  expect(cards.addCard("2+2", "4", "Math", 100) == 2, "add second card");
  expect(cards.addCard("", "no front", "Math", 100) < 0, "empty front rejected");
  Flashcard due[4];
  expect(cards.dueCards(100, due, 4) == 2, "both new cards due");
  Flashcard updated;
  expect(cards.reviewCard(cid, 5, 100, &updated) && updated.reps == 1 && updated.intervalDays == 1, "review good schedules 1 day");
  expect(updated.due == 100 + 86400, "review due timestamp");
  expect(cards.dueCards(100, due, 4) == 1, "reviewed card not due immediately");
  expect(cards.dueCards(100 + 86400, due, 4) == 2, "card due next day");
  expect(cards.reviewCard(cid, 1, 100 + 86400, &updated) && updated.lapses == 1 && updated.reps == 0, "lapse resets repetition");
  expect(cards.dueCards(100 + 86400, due, 4, "Math") == 1 && strcmp(due[0].subject, "Math") == 0, "subject filter");
  char exported[2048];
  int exLen = cards.exportCards(exported, sizeof(exported));
  expect(exLen > 20 && strstr(exported, "Capital of France\tParis") != nullptr, "export includes cards");
  MemoryFileBackend fs3;
  OfflineStore imported;
  imported.begin(&fs3, "/imp");
  int n = imported.importCards("front\tback\tsubject\nAlpha\tOne\tGreek\nBeta\tTwo\tGreek\n", 500);
  expect(n == 2 && imported.cardCount() == 2, "import TSV cards");
  expect(imported.importCards("Gamma | Three | Greek\n", 500) == 1, "import pipe cards");
  expect(imported.cards()[0].due == 500, "imported cards due now");

  // Voice note queue bounds + recovery-safe sync.
  MemoryFileBackend fs4;
  OfflineStore voice;
  voice.begin(&fs4, "/v");
  unsigned char wav[500];
  makeWav(wav, sizeof(wav));
  uint32_t vid1 = 0, vid2 = 0;
  expect(voice.queueVoiceNote("first", wav, sizeof(wav), 1000, &vid1) == 1, "queue voice note");
  expect(voice.voiceQueueCount() == 1 && voice.voiceQueueBytes() == sizeof(wav), "queue index metadata");
  expect(voice.queueVoiceNote("bad", wav, 20, 1000) < 0, "tiny wav rejected");
  unsigned char* big = new unsigned char[OfflineStore::kMaxVoiceBytes + 1];
  makeWav(big, OfflineStore::kMaxVoiceBytes + 1);
  expect(voice.queueVoiceNote("big", big, OfflineStore::kMaxVoiceBytes + 1, 1000) < 0, "oversize wav rejected");
  delete[] big;
  // Simulate crash leftover temp file and orphan wav recovery.
  fs4.putRaw("/v/voice/v3.wav.tmp", "junk", 4);
  fs4.putRaw("/v/voice/v2.wav", (const char*)wav, sizeof(wav));
  OfflineStore recovered;
  expect(recovered.begin(&fs4, "/v") && recovered.recoveredOnBoot(), "recovery cleans leftover tmp");
  expect(recovered.voiceQueueCount() == 2, "orphan wav recovered into index");
  expect(!fs4.exists("/v/voice/v3.wav.tmp"), "leftover tmp removed");
  unsigned char readBack[600];
  size_t got = 0;
  expect(recovered.readVoiceNote(1, readBack, sizeof(readBack), &got) && got == sizeof(wav), "read voice wav");
  expect(memcmp(readBack, wav, sizeof(wav)) == 0, "voice wav bytes preserved");
  expect(recovered.markVoiceNoteSynced(1) && recovered.voiceQueueCount() == 1, "mark voice note synced");
  expect(!fs4.exists("/v/voice/v1.wav"), "synced wav removed");
  expect(recovered.syncedVoiceNoteCount() == 1, "synced counter kept");
  OfflineStore reloaded;
  reloaded.begin(&fs4, "/v");
  expect(reloaded.voiceQueueCount() == 1 && reloaded.voiceQueue()[0].id == 2, "voice index persists after sync");
  (void)vid1;
  (void)vid2;

  // Corrupt index line is skipped and marked recovered, bad data not fatal.
  MemoryFileBackend fs5;
  fs5.putRaw("/bad/notes.tsv", "garbage\n1\t100\tGood note\n", 24);
  OfflineStore bad;
  expect(bad.begin(&fs5, "/bad") && bad.recoveredOnBoot() && bad.noteCount() == 1, "corrupt note row skipped");
  expect(strcmp(bad.notes()[0].text, "Good note") == 0, "valid note row survives recovery");
  // Simulated write failure does not claim success.
  MemoryFileBackend fs6;
  fs6.setCapacity(20);
  OfflineStore tiny;
  tiny.begin(&fs6, "/tiny");
  expect(tiny.addNote("this note is larger than capacity", 1) < 0, "write failure rejected");
  expect(tiny.noteCount() == 0, "failed write not kept in memory");
}

static void testOfflineTools() {
  double out = 0;
  char err[32];
  expect(calcEval("2 + 3 * 4", &out, err, sizeof(err)) && out == 14, "calculator precedence");
  expect(calcEval("(2+3)*4", &out, err, sizeof(err)) && out == 20, "calculator parentheses");
  expect(calcEval("-5 + 2.5", &out, err, sizeof(err)) && out == -2.5, "calculator unary decimal");
  expect(calcEval("7 % 4", &out, err, sizeof(err)) && out == 3, "calculator modulo");
  expect(!calcEval("1 / 0", &out, err, sizeof(err)), "calculator divide zero rejected");
  expect(!calcEval("2 +", &out, err, sizeof(err)), "calculator incomplete rejected");
  expect(!calcEval("system('x')", &out, err, sizeof(err)), "calculator arbitrary input rejected");
  char num[32];
  formatNumber(3.5, num, sizeof(num));
  expect(strcmp(num, "3.5") == 0, "number formatting");

  expect(convertUnits(1000, "m", "km", &out) && fabs(out - 1.0) < 1e-9, "meters to km");
  expect(convertUnits(10, "km", "mi", &out) && fabs(out - 6.21371) < 0.001, "km to miles");
  expect(convertUnits(100, "c", "f", &out) && fabs(out - 212.0) < 1e-9, "C to F");
  expect(convertUnits(32, "f", "c", &out) && fabs(out) < 1e-9, "F to C");
  expect(convertUnits(1, "kg", "lb", &out) && fabs(out - 2.20462) < 0.001, "kg to lb");
  expect(convertUnits(1, "cup", "ml", &out) && fabs(out - 236.588) < 0.01, "cups to ml");
  expect(!convertUnits(1, "m", "kg", &out), "mixed categories rejected");

  char clockBuf[16];
  formatClock(0, 0, clockBuf, sizeof(clockBuf));
  expect(strcmp(clockBuf, "00:00") == 0, "clock epoch");
  formatClock(3661, -420, clockBuf, sizeof(clockBuf));
  expect(strcmp(clockBuf, "18:01") == 0, "clock timezone offset and wrap");
  char dateBuf[16];
  formatDate(0, 0, dateBuf, sizeof(dateBuf));
  expect(strcmp(dateBuf, "1970-01-01") == 0, "date epoch");
  formatDuration(125, clockBuf, sizeof(clockBuf));
  expect(strcmp(clockBuf, "2m05s") == 0, "duration format");

  CountdownTimer timer;
  timer.start(1000, 5);
  expect(timer.running() && timer.remainingSec() == 5, "timer starts");
  timer.tick(3500);
  expect(timer.running() && timer.remainingSec() == 3, "timer counts down");
  timer.tick(6000);
  expect(!timer.running() && timer.expired() && timer.remainingSec() == 0, "timer expires");
  CountdownTimer wrap;
  wrap.start(0xFFFFFF00U, 2);
  wrap.tick(0x00000700U);
  expect(wrap.expired(), "timer survives millis wrap");

  TextGame game;
  bool correct = false;
  char msg[80];
  game.answer("keyboard", &correct, msg, sizeof(msg));
  expect(correct && game.score == 1 && game.streak == 1, "offline game accepts answer");
  game.answer("wrong", &correct, msg, sizeof(msg));
  expect(!correct && game.score == 1 && game.streak == 0, "offline game rejects wrong answer");
  expect(referenceCount() >= 5, "reference library populated");
  expect(referenceLookup("cpr") != nullptr, "reference lookup by key");
  expect(referenceLookup("nonexistent-term-xyz") == nullptr, "unknown reference not found");
}

static void testLanApi() {
  MockLanTransport mock;
  LanConfig cfg;
  strcpy(cfg.deviceId, "cardputer-adv-test");
  strcpy(cfg.token, "secret-token");
  cfg.conversationId[0] = 0;
  LanSession session(&mock, cfg);

  expect(session.registerDevice(), "device register succeeds");
  expect(mock.lastBodyContains("\"deviceId\":\"cardputer-adv-test\""), "register uses camelCase deviceId");
  expect(mock.lastBodyContains("\"capabilities\""), "register includes capabilities");
  expect(mock.lastAuthEquals("Bearer secret-token"), "auth header forwarded");

  expect(session.refreshModel(), "model refresh succeeds");
  expect(strcmp(session.model().selected, "als-bryce-q4km") == 0, "model identity selected");
  expect(strcmp(session.model().host, "Portable") == 0, "model host Portable");
  expect(strcmp(session.model().provider, "llama_cpp") == 0, "model provider llama_cpp");
  expect(session.model().ready(), "model ready state");

  LanChatResult chat;
  expect(session.askText("status check", &chat), "typed chat succeeds");
  expect(strstr(chat.reply, "Pocket mock LAN reply") != nullptr, "chat reply parsed");
  expect(strcmp(chat.model, "als-bryce-q4km") == 0, "chat model metadata");
  expect(strcmp(chat.host, "Portable") == 0, "chat host metadata");
  expect(strcmp(chat.provider, "llama_cpp") == 0, "chat provider metadata");
  expect(strcmp(session.conversationId(), "conv-mock-001") == 0, "conversation id stored");
  expect(mock.lastBodyContains("\"stream\":false"), "chat requests non-stream JSON");
  expect(mock.lastBodyContains("\"profile_id\":\"default\""), "profile boundary sent");
  expect(!mock.lastBodyContains("secret-token"), "token not placed in body");

  // PTT: WAV upload multipart then chat with transcript.
  unsigned char wav[300];
  makeWav(wav, sizeof(wav));
  mock.setSttText("hello from ptt");
  LanChatResult ptt;
  expect(session.askPtt(wav, sizeof(wav), &ptt), "PTT STT and chat succeeds");
  expect(ptt.fromStt && strcmp(ptt.transcript, "hello from ptt") == 0, "PTT transcript preserved");
  expect(strstr(ptt.reply, "hello from ptt") != nullptr, "chat received transcript");
  expect(mock.requestCount() >= 2, "PTT sent STT and chat requests");
  // Inspect STT request shape by running a fresh PTT and capturing last STT via failure? Use speak check instead.
  expect(session.askPtt(wav, 20, &ptt) == false, "tiny PTT wav rejected");
  expect(!session.askPtt(wav, kPocketMaxWavBytes + 1, &ptt), "oversize PTT rejected");

  // Speak returns WAV bytes.
  unsigned char outWav[128];
  size_t outLen = 0;
  expect(session.speak("hello", outWav, sizeof(outWav), &outLen) && outLen == 44, "speak WAV parsed");
  expect(memcmp(outWav, "RIFF", 4) == 0 && memcmp(outWav + 8, "WAVE", 4) == 0, "speak WAV header");
  expect(!session.speak("hello", outWav, 10, &outLen), "small speak buffer rejected");

  // Models: busy / offline / explicit no fallback.
  mock.setServerBusy(true);
  LanChatResult busy;
  expect(!session.askText("hello", &busy), "busy chat rejected");
  expect(strstr(session.lastError(), "busy") != nullptr, "busy error explicit");
  mock.setServerBusy(false);
  mock.setModel("offline", "als-bryce-q4km", "llama_cpp", "Portable");
  expect(session.refreshModel() && !session.model().ready(), "offline model not shown ready");
  mock.setModel("ready", "als-bryce-q4km", "llama_cpp", "Portable");
  session.refreshModel();
  mock.failNext("/api/chat", 503);
  expect(!session.askText("hello", &busy), "503 rejected");
  expect(strstr(session.lastError(), "unavailable") != nullptr, "503 reports unavailable");
  mock.setOffline(true);
  expect(!session.askText("hello", &busy), "offline transport rejected");
  expect(!session.refreshModel(), "offline model refresh rejected");
  mock.setOffline(false);
  char version[16] = {0};
  expect(session.health(version, sizeof(version)) && strcmp(version, "2.1.0") == 0, "health version parsed");

  // Handoff: code is existing conversation id; join validates profile/existence.
  char code[40] = {0};
  expect(session.handoffCode(code, sizeof(code)) && strcmp(code, "conv-mock-001") == 0, "handoff code available");
  LanSession other(&mock, cfg);
  expect(other.joinConversation("conv-shared-9"), "join valid conversation code");
  expect(strcmp(other.conversationId(), "conv-shared-9") == 0, "join adopts conversation");
  expect(!other.joinConversation("missing"), "missing conversation rejected");
  expect(strstr(other.lastError(), "not found") != nullptr, "missing conversation error");
  expect(!other.joinConversation(""), "empty conversation code rejected");

  // URL/profile encoding for join.
  LanConfig profCfg = cfg;
  strcpy(profCfg.profileId, "profile two");
  LanSession prof(&mock, profCfg);
  expect(prof.joinConversation("conv-42"), "join with spaced profile succeeds");
  expect(strstr(mock.lastRequest().path, "profile_id=profile%20two") != nullptr, "profile id URL encoded");

  // Custom SSE response parser.
  class SseTransport : public HttpTransport {
   public:
    bool request(const HttpRequest&, HttpResponse& resp) override {
      static const char* body =
          "data: {\"type\":\"start\",\"conversation_id\":\"conv-sse\"}\n\n"
          "data: {\"type\":\"delta\",\"text\":\"Hi \"}\n\n"
          "data: {\"type\":\"done\",\"reply\":\"Hi there\",\"conversation_id\":\"conv-sse\",\"model\":\"als-bryce-q4km\",\"provider\":\"llama_cpp\",\"host\":\"Portable\",\"source\":\"local-llm\"}\n\n";
      resp = HttpResponse{};
      resp.status = 200;
      resp.body = (const uint8_t*)body;
      resp.bodyLen = strlen(body);
      return true;
    }
  } sseTransport;
  LanSession sse(&sseTransport, cfg);
  LanChatResult sseResult;
  expect(sse.askText("hello", &sseResult), "SSE done event parsed");
  expect(strcmp(sseResult.reply, "Hi there") == 0, "SSE reply text");
  expect(strcmp(sseResult.conversationId, "conv-sse") == 0, "SSE conversation id");

  // Multipart shape helper.
  char mp[1024];
  size_t mpLen = LanSession::buildSttMultipart(wav, sizeof(wav), mp, sizeof(mp));
  expect(mpLen > 300 && strstr(mp, "filename=\"ptt.wav\"") != nullptr, "multipart has filename");
  expect(strstr(mp, "Content-Type: audio/wav") != nullptr, "multipart audio content type");
  auto bytesContain = [](const char* hay, size_t len, const char* needle) {
    size_t nlen = strlen(needle);
    for (size_t i = 0; i + nlen <= len; ++i) {
      if (memcmp(hay + i, needle, nlen) == 0) return true;
    }
    return false;
  };
  expect(bytesContain(mp, mpLen, "name=\"language\""), "multipart language field");
  expect(bytesContain(mp, mpLen, "RIFF"), "multipart carries WAV bytes");
}

static void testMotion() {
  MotionDetector disabled;
  expect(disabled.update(0, 0, 0, 1) == MotionEvent::None, "motion disabled by default");
  expect(disabled.update(1000, 2, 2, 2) == MotionEvent::None, "motion disabled ignores shaking");
  MotionSettings s;
  s.shakeCancel = true;
  MotionDetector shake(s);
  shake.update(0, 0, 0, 1);
  expect(shake.update(100, 3.0f, 0, 0) == MotionEvent::ShakeCancel, "shake cancel triggers");
  expect(shake.update(200, 3.0f, 0, 0) == MotionEvent::None, "shake debounced");
  expect(shake.update(500, 0, 0, 1) == MotionEvent::None, "shake re-arms after settle");
  expect(shake.update(900, 3.0f, 0, 0) == MotionEvent::ShakeCancel, "second shake after re-arm");

  MotionSettings tiltSettings;
  tiltSettings.tiltScroll = true;
  MotionDetector tilt(tiltSettings);
  tilt.update(0, 0, 0, 1);
  expect(tilt.update(100, 0, 0.8f, 0.5f) == MotionEvent::TiltDown, "tilt down triggers");
  expect(tilt.update(200, 0, 0.9f, 0.5f) == MotionEvent::None, "tilt down debounced");
  expect(tilt.update(700, 0, -0.8f, 0.5f) == MotionEvent::TiltUp, "tilt up triggers");

  MotionSettings wakeSettings;
  wakeSettings.pickupWake = true;
  MotionDetector wake(wakeSettings);
  wake.update(0, 0, 0, 1);
  wake.update(400, 0, 0, 1);
  expect(wake.update(600, 0.4f, 0.5f, 0.6f) == MotionEvent::PickupWake, "pick-up wake triggers");
  expect(wake.update(700, 0.4f, 0.5f, 0.6f) == MotionEvent::None, "pick-up debounced");

  MotionSettings all;
  all.pickupWake = all.tiltScroll = all.shakeCancel = true;
  MotionDetector unavailable(all);
  unavailable.setImuAvailable(false);
  expect(unavailable.update(0, 0, 0, 1) == MotionEvent::None, "unavailable IMU produces no gestures");
  expect(unavailable.update(100, 3, 0, 0) == MotionEvent::None, "unavailable IMU ignores shake");
}


static void testDeviceServices() {
  // Backoff is bounded and resets on success.
  RecoveryBackoff bo(2000, 60000);
  expect(bo.due(0), "backoff due initially");
  expect(bo.onFailure(1000) == 2000, "first backoff delay 2s");
  expect(!bo.due(2999), "backoff waits before retry");
  expect(bo.due(3000), "backoff due at deadline");
  expect(bo.onFailure(3000) == 4000, "second backoff delay 4s");
  expect(bo.onFailure(7000) == 8000, "third backoff delay 8s");
  for (int i = 0; i < 10; ++i) bo.onFailure(100000);
  expect(bo.delayMs() == 60000, "backoff capped at max 60s");
  bo.onSuccess();
  expect(bo.attempts() == 0 && bo.due(1), "backoff resets after success");

  // Single in-flight turn guard + timeout + cancellation.
  TurnGate gate(1000);
  expect(!gate.busy() && gate.state() == TurnState::Idle, "turn gate idle");
  expect(gate.begin(100), "turn gate begins");
  expect(!gate.begin(150), "second concurrent turn rejected");
  expect(gate.tick(600) == TurnState::InFlight && gate.elapsedMs(600) == 500, "turn elapsed tracked");
  expect(gate.cancel(700) && gate.state() == TurnState::Cancelled, "turn cancel");
  expect(!gate.cancel(800), "cancel when not busy is ignored");
  gate.reset();
  expect(gate.begin(1000) && gate.tick(1999) == TurnState::InFlight, "turn in flight before timeout");
  expect(gate.tick(2000) == TurnState::TimedOut, "turn times out at bound");
  expect(!gate.complete(2100), "complete after timeout rejected");
  gate.reset();
  expect(gate.begin(3000) && gate.complete(3500) && gate.state() == TurnState::Completed &&
             gate.elapsedMs(4000) == 500, "turn completes with elapsed");

  // Audio capture/playback accounting stays within fixed buffers.
  AudioBudget ab(44 + 16000 * 2, 87000);
  expect(!ab.beginCapture(0), "zero-byte capture rejected");
  expect(!ab.beginCapture(44 + 16000 * 2 + 1), "oversize capture rejected");
  expect(ab.beginCapture(1600), "capture begins");
  expect(ab.addChunk(1600), "capture chunk fits");
  expect(!ab.beginCapture(1600), "double capture begin rejected");
  int added = 2;
  while (ab.addChunk(3200) && added < 200) ++added;
  expect(ab.captureRejected() > 0 && ab.captureBytes() <= ab.captureCap(), "capture overflow rejected not overrun");
  ab.endCapture();
  expect(!ab.capturing(), "capture ended");
  ab.release();
  expect(ab.captureBytes() == 0 && ab.captureChunks() == 0, "audio release clears state");
  expect(!ab.beginPlayback(0), "empty playback rejected");
  expect(!ab.beginPlayback(ab.playbackCap() + 1), "oversize playback rejected");
  expect(ab.beginPlayback(4400) && ab.playing() && ab.playbackBytes() == 4400, "bounded playback accepted");
  ab.endPlayback();
  expect(!ab.playing(), "playback ended");

  // Incremental display diff redraws only changed rows.
  DisplayDirty dd;
  const char* lines1[5] = {"one", "two", "three", "four", "five"};
  bool mask[5] = {false};
  DirtyStats st;
  dd.compare(lines1, 5, mask, &st);
  expect(st.fullRedraw && st.changedRows == 5, "first display frame draws all rows");
  dd.compare(lines1, 5, mask, &st);
  expect(!st.fullRedraw && st.changedRows == 0 && st.unchangedRows == 5, "identical frame skips all rows");
  const char* lines2[5] = {"one", "TWO", "three", "four", "five"};
  dd.compare(lines2, 5, mask, &st);
  expect(st.changedRows == 1 && mask[1] && !mask[0] && !mask[2], "only changed row is dirty");
  expect(dd.due(100, 33), "first paced frame due");
  expect(!dd.due(120, 33), "frame pacing blocks rapid redraw");
  expect(dd.due(133, 33), "frame pacing allows next interval");
  dd.invalidate();
  dd.compare(lines2, 5, mask, &st);
  expect(st.fullRedraw && st.changedRows == 5, "invalidate forces full redraw");

  // Storage policy: mount/type/size/full fallback to RAM; bounded paths/writes.
  StorageDecision d0 = StorageGuard::choose(false, 2, 64ULL << 20, 32ULL << 20);
  expect(d0.kind == StorageKind::Ram && strstr(d0.reason, "mount") != nullptr, "mount failure falls back to RAM");
  expect(StorageGuard::choose(true, 0, 64ULL << 20, 32ULL << 20).kind == StorageKind::Ram, "no card type falls back");
  expect(StorageGuard::choose(true, 3, 8ULL << 20, 4ULL << 20).kind == StorageKind::Ram, "tiny card falls back");
  expect(StorageGuard::choose(true, 3, 64ULL << 20, 1024).kind == StorageKind::Ram, "full card falls back");
  StorageDecision ok = StorageGuard::choose(true, 3, 64ULL << 20, 32ULL << 20);
  expect(ok.kind == StorageKind::Sd && ok.allowed && strcmp(ok.reason, "ok") == 0, "valid card uses microSD");
  expect(StorageGuard::pathAllowed("/pocket", "/pocket/notes.dat", 96), "path inside root allowed");
  expect(StorageGuard::pathAllowed("/pocket", "/pocket", 96), "root path allowed");
  expect(!StorageGuard::pathAllowed("/pocket", "/pocket/../etc/passwd", 96), "path traversal rejected");
  expect(!StorageGuard::pathAllowed("/pocket", "/other/x", 96), "path outside root rejected");
  expect(!StorageGuard::pathAllowed("/pocket", "/pocket2/x", 96), "prefix sibling path rejected");
  expect(!StorageGuard::pathAllowed("/pocket", "/pocket/notes.dat", 8), "overlong path rejected");
  expect(StorageGuard::writeAllowed(100, 1024, 32768), "bounded write allowed");
  expect(!StorageGuard::writeAllowed(100, 0, 32768), "empty write rejected");
  expect(!StorageGuard::writeAllowed(100, StorageGuard::kMaxWriteBytes + 1, 1U << 30), "oversize write rejected");
  expect(!StorageGuard::writeAllowed(StorageGuard::kMaxFileBytes, 1, 1U << 30), "write past file cap rejected");
  expect(!StorageGuard::writeAllowed(100, 1024, 512), "write past partition cap rejected");
  expect(StorageGuard::readAllowed(100, 128), "bounded read allowed");
  expect(!StorageGuard::readAllowed(200, 128), "read larger than buffer rejected");
  expect(!StorageGuard::readAllowed(0, 128), "zero-size read rejected");

  // Keyboard actions.
  KeyFlags kf;
  kf.fn = true; kf.up = true;
  expect(decodeKeyAction(kf) == KeyAction::ScrollTop, "fn+up jumps to top");
  kf = KeyFlags{}; kf.fn = true; kf.down = true;
  expect(decodeKeyAction(kf) == KeyAction::ScrollBottom, "fn+down jumps to bottom");
  kf = KeyFlags{}; kf.fn = true; kf.backspace = true;
  expect(decodeKeyAction(kf) == KeyAction::ClearInput, "fn+backspace clears input");
  kf = KeyFlags{}; kf.ctrl = true; kf.backspace = true;
  expect(decodeKeyAction(kf) == KeyAction::DeleteWord, "ctrl+backspace deletes word");
  kf = KeyFlags{}; kf.fn = true; kf.left = true;
  expect(decodeKeyAction(kf) == KeyAction::ScrollUp, "fn+left scrolls up");
  kf = KeyFlags{}; kf.fn = true; kf.right = true;
  expect(decodeKeyAction(kf) == KeyAction::ScrollDown, "fn+right scrolls down");
  kf = KeyFlags{};
  expect(decodeKeyAction(kf) == KeyAction::None && strcmp(keyActionName(KeyAction::ClearInput), "clear_input") == 0,
         "unmapped key is none");

  // Offline library additions + bounded field truncation.
  expect(referenceLookup("recovery") != nullptr, "reference has connection recovery");
  expect(referenceLookup("storage") != nullptr, "reference has storage safety");
  expect(referenceLookup("keys") != nullptr, "reference has keyboard help");
  MemoryFileBackend fs;
  OfflineStore store;
  expect(store.begin(&fs, "/pocket"), "offline store begins for bound tests");
  char big[400];
  memset(big, 'A', sizeof(big) - 1);
  big[sizeof(big) - 1] = 0;
  expect(store.addNote(big, 1000) == 1 && strlen(store.notes()[0].text) == 240, "long note truncated to bound");
  uint32_t cid = 0;
  expect(store.addCard(big, big, big, 1000, &cid) == 1, "long flashcard accepted truncated");
  const Flashcard* card = store.cards();
  expect(strlen(card->front) == 80 && strlen(card->back) == 160 && strlen(card->subject) == 31,
         "flashcard fields truncated to bounds");
}

int main() {
  FakeClock clock;
  MockOptions opts;
  opts.deterministic = true;
  opts.thinkMinMs = 900;
  opts.thinkMaxMs = 900;
  MockPortable mock(clock, defaultFixtures(), opts);
  UiModel ui;
  ui.applyStatus(mock.getStatus());

  // 1. Typed question -> reply
  expect(mock.getStatus().online && !mock.getStatus().stale, "boot status is live");
  expect(mock.beginAsk("status check", AskMode::Text), "typed ask accepted");
  expect(strcmp(mock.lastAsk().type, "ask") == 0, "ask envelope type");
  expect(mock.lastAsk().v == 1, "ask protocol version");
  expect(mock.lastAsk().mode == AskMode::Text, "ask mode text");
  expect(strcmp(mock.lastAsk().text, "status check") == 0, "ask carries typed text");

  char askJson[256];
  encodeAsk(mock.lastAsk(), askJson, sizeof(askJson));
  expect(strstr(askJson, "\"type\":\"ask\"") != nullptr, "ask json type");
  expect(strstr(askJson, "\"mode\":\"text\"") != nullptr, "ask json mode");
  expect(strstr(askJson, "status check") != nullptr, "ask json text");

  Reply reply{};
  clock.advance(200);
  mock.tick();
  expect(!mock.takeReply(reply), "no reply before think delay");
  pumpUntilReply(mock, clock, reply);
  expect(strcmp(reply.id, mock.lastAsk().id) == 0, "reply echoes ask id");
  expect(reply.status == ReplyStatus::Ok, "reply status ok");
  expect(strstr(reply.text, "Mock") != nullptr || strstr(reply.text, "mock") != nullptr ||
             strstr(reply.text, "Link good") != nullptr,
         "fixture reply for status check");
  char replyJson[320];
  encodeReply(reply, replyJson, sizeof(replyJson));
  expect(strstr(replyJson, "\"type\":\"reply\"") != nullptr, "reply json type");
  expect(strstr(replyJson, reply.id) != nullptr, "reply json id");

  ui.setBody(reply.text);
  ui.applyStatus(mock.getStatus());
  expect(ui.statusStale == false, "ui live after reply");

  // Long reply can scroll
  mock.beginAsk("help", AskMode::Text);
  pumpUntilReply(mock, clock, reply);
  ui.setBody(reply.text);
  expect(ui.lineCount > UiModel::kVisibleLines, "long reply wraps past one screen");
  const char* first = ui.visibleLine(0);
  ui.scrollBy(1);
  expect(ui.scroll == 1, "scroll advances");
  expect(strcmp(first, ui.visibleLine(0)) != 0, "scrolled view shows later text");
  ui.scrollBy(99);
  expect(ui.scroll == ui.maxScroll(), "scroll clamps at end");

  // 2. Offline: last status kept, marked stale, not fresh
  const StatusSnapshot liveBefore = mock.getStatus();
  mock.setOnline(false);
  mock.tick();
  StatusSnapshot offline = mock.getStatus();
  expect(!offline.online, "offline flag");
  expect(offline.stale, "offline status is stale");
  expect(strcmp(offline.label, liveBefore.label) == 0, "offline keeps last live label");
  expect(offline.ts == liveBefore.ts, "offline freezes last live timestamp");
  ui.applyStatus(offline);
  char banner[48];
  ui.statusBanner(banner, sizeof(banner));
  expect(strncmp(banner, "STALE ", 6) == 0, "ui banner marks STALE");
  expect(strstr(banner, "ONLINE") == nullptr, "stale banner is not painted as ONLINE");
  expect(ui.state == DroidState::Offline, "droid offline");

  mock.beginAsk("ping", AskMode::Text);
  expect(mock.takeReply(reply), "offline ask completes immediately");
  expect(reply.status == ReplyStatus::Error, "offline ask is error");
  expect(strcmp(reply.text, "Portable offline.") == 0, "offline fixture text");

  clock.advance(2500);
  mock.tick();
  StatusSnapshot still = mock.getStatus();
  expect(still.stale && still.ts == liveBefore.ts, "heartbeat does not refresh while offline");

  // 3. Reconnect must not show stale status as fresh
  mock.setOnline(true);
  mock.tick();
  StatusSnapshot mid = mock.getStatus();
  expect(mid.stale, "reconnect settle still stale");
  expect(!mid.online, "reconnect settle not yet online");
  expect(mid.ts == liveBefore.ts, "reconnect settle keeps old timestamp");
  ui.applyStatus(mid);
  ui.statusBanner(banner, sizeof(banner));
  expect(strncmp(banner, "STALE ", 6) == 0, "ui stays STALE during reconnect settle");
  expect(strstr(banner, "ONLINE") == nullptr, "old status not shown as fresh ONLINE");

  clock.advance(799);
  mock.tick();
  mid = mock.getStatus();
  expect(mid.stale, "still stale just before reconnect settle");

  clock.advance(1);
  mock.tick();
  StatusSnapshot fresh = mock.getStatus();
  expect(fresh.online && !fresh.stale, "fresh live status after settle");
  expect(fresh.ts > liveBefore.ts, "fresh timestamp after reconnect");
  ui.applyStatus(fresh);
  ui.statusBanner(banner, sizeof(banner));
  expect(strncmp(banner, "ONLINE ", 7) == 0, "ui ONLINE only after fresh status");

  mock.beginAsk("hello", AskMode::Text);
  pumpUntilReply(mock, clock, reply);
  expect(reply.status == ReplyStatus::Ok, "ask works after reconnect");
  expect(strstr(reply.text, "Hello") != nullptr || strstr(reply.text, "Listening") != nullptr,
         "hello fixture after reconnect");

  printf("\n--- Ultra 2.1 portable module tests ---\n");
  testOfflineStore();
  testOfflineTools();
  testLanApi();
  testMotion();
  testDeviceServices();

  printf("\n%d passed, %d failed\n", gPasses, gFails);
  return gFails ? 1 : 0;
}
