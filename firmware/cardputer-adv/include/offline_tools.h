#pragma once

#include <stddef.h>
#include <stdint.h>

// Host-testable offline tools and recovery-safe bounded storage for Pocket Samwise.
// No Arduino dependencies: the firmware supplies an SD-backed FileBackend, tests use
// MemoryFileBackend.

struct FileEntry {
  char name[40] = {0};
  uint32_t size = 0;
};

class FileBackend {
 public:
  virtual ~FileBackend() = default;
  virtual bool exists(const char* path) = 0;
  virtual bool read(const char* path, char* out, size_t cap, size_t* len) = 0;
  // Atomic write: write temp, then rename over destination.
  virtual bool writeAtomic(const char* path, const char* data, size_t len) = 0;
  virtual bool remove(const char* path) = 0;
  virtual bool rename(const char* from, const char* to) = 0;
  virtual bool ensureDir(const char* dir) = 0;
  // List direct children of dir whose filename starts with prefix, up to max.
  virtual int list(const char* dir, const char* prefix, FileEntry* out, int max) = 0;
  // Total capacity in bytes; 0 means unknown/unbounded.
  virtual uint64_t capacityBytes() const { return 0; }
};

class MemoryFileBackend : public FileBackend {
 public:
  struct Entry {
    char path[96];
    char* data;
    size_t len;
  };
  static constexpr int kMaxEntries = 32;
  MemoryFileBackend();
  ~MemoryFileBackend() override;
  bool exists(const char* path) override;
  bool read(const char* path, char* out, size_t cap, size_t* len) override;
  bool writeAtomic(const char* path, const char* data, size_t len) override;
  bool remove(const char* path) override;
  bool rename(const char* from, const char* to) override;
  bool ensureDir(const char* dir) override;
  int list(const char* dir, const char* prefix, FileEntry* out, int max) override;
  uint64_t capacityBytes() const override { return capacity_; }
  void setCapacity(uint64_t bytes) { capacity_ = bytes; }
  // Test helper: write without atomic temp step (to simulate corruption).
  bool putRaw(const char* path, const char* data, size_t len);
  int count() const;

 private:
  Entry entries_[kMaxEntries];
  int count_ = 0;
  uint64_t capacity_ = 0;
  int find(const char* path) const;
  bool putInternal(const char* path, const char* data, size_t len);
};

// ---------- notes ----------
struct OfflineNote {
  uint32_t id = 0;
  uint64_t created = 0;
  char text[241] = {0};
};

// ---------- flashcards ----------
struct Flashcard {
  uint32_t id = 0;
  char front[81] = {0};
  char back[161] = {0};
  char subject[32] = {0};
  float ease = 2.5f;
  uint32_t intervalDays = 0;
  uint32_t reps = 0;
  uint32_t lapses = 0;
  uint64_t due = 0;
};

// ---------- queued voice notes ----------
struct VoiceNoteMeta {
  uint32_t id = 0;
  uint32_t bytes = 0;
  uint64_t created = 0;
  char label[32] = {0};
};

class OfflineStore {
 public:
  static constexpr int kMaxNotes = 16;
  static constexpr int kMaxCards = 32;
  static constexpr int kMaxVoiceNotes = 4;
  static constexpr uint32_t kMaxVoiceBytes = 32044;
  static constexpr uint32_t kMaxQueueBytes = 96000;

  bool begin(FileBackend* backend, const char* root = "/pocket");
  bool storageAvailable() const { return backend_ != nullptr; }
  bool recoveredOnBoot() const { return recovered_; }
  const char* lastError() const { return lastError_; }

  // notes
  int noteCount() const { return noteCount_; }
  const OfflineNote* notes() const { return notes_; }
  int addNote(const char* text, uint64_t now, uint32_t* outId = nullptr);
  bool deleteNote(uint32_t id);

  // flashcards
  int cardCount() const { return cardCount_; }
  const Flashcard* cards() const { return cards_; }
  int addCard(const char* front, const char* back, const char* subject, uint64_t now, uint32_t* outId = nullptr);
  bool deleteCard(uint32_t id);
  bool reviewCard(uint32_t id, int quality, uint64_t now, Flashcard* out = nullptr);
  int dueCards(uint64_t now, Flashcard* out, int max, const char* subject = nullptr) const;
  int exportCards(char* out, size_t cap) const;
  int importCards(const char* tsv, uint64_t now);
  void resetProgress();

  // queued voice notes (WAV payload, bounded, atomic index)
  int voiceQueueCount() const { return voiceCount_; }
  const VoiceNoteMeta* voiceQueue() const { return voice_; }
  uint32_t voiceQueueBytes() const;
  int queueVoiceNote(const char* label, const uint8_t* wav, size_t len, uint64_t now, uint32_t* outId = nullptr);
  bool readVoiceNote(uint32_t id, uint8_t* out, size_t cap, size_t* outLen) const;
  bool markVoiceNoteSynced(uint32_t id);
  uint32_t syncedVoiceNoteCount() const { return syncedVoiceCount_; }

 private:
  FileBackend* backend_ = nullptr;
  char root_[24] = {0};
  bool recovered_ = false;
  char lastError_[64] = {0};
  OfflineNote notes_[kMaxNotes];
  int noteCount_ = 0;
  Flashcard cards_[kMaxCards];
  int cardCount_ = 0;
  VoiceNoteMeta voice_[kMaxVoiceNotes];
  int voiceCount_ = 0;
  uint32_t syncedVoiceCount_ = 0;

  bool loadNotes();
  bool saveNotes();
  bool loadCards();
  bool saveCards();
  bool loadVoiceIndex();
  bool saveVoiceIndex();
  bool reconcileVoiceFiles();
  void path(const char* rel, char* out, size_t cap) const;
  void setError(const char* msg);
  void rebuildVoiceFromFiles();
};

// ---------- safe calculator ----------
bool calcEval(const char* expr, double* out, char* err, size_t errCap);
void formatNumber(double v, char* out, size_t cap);

// ---------- units ----------
bool convertUnits(double value, const char* from, const char* to, double* out);

// ---------- clock / timer ----------
void formatClock(uint64_t epochSec, int tzOffsetMin, char* out, size_t cap);
void formatDate(uint64_t epochSec, int tzOffsetMin, char* out, size_t cap);
void formatDuration(uint32_t seconds, char* out, size_t cap);

class CountdownTimer {
 public:
  void start(uint32_t nowMs, uint32_t durationSec);
  void stop();
  bool running() const { return running_; }
  bool expired() const;
  uint32_t remainingSec() const;
  uint32_t elapsedSec() const;
  void tick(uint32_t nowMs);
  uint32_t durationSec() const { return durationSec_; }

 private:
  bool running_ = false;
  bool expired_ = false;
  uint32_t startMs_ = 0;
  uint32_t durationSec_ = 0;
  uint32_t elapsedSec_ = 0;
  uint32_t remainingSec_ = 0;
};

// ---------- offline text game (original, deterministic) ----------
struct TextGame {
  static constexpr int kQuestions = 8;
  int index = 0;
  int score = 0;
  int streak = 0;
  int asked = 0;

  const char* prompt() const;
  // Returns true if answer is accepted; advances to next question.
  bool answer(const char* text, bool* correctOut, char* result, size_t cap);
  void reset();
};

// ---------- reference library ----------
struct ReferenceItem {
  const char* key;
  const char* title;
  const char* body;
};
int referenceCount();
const ReferenceItem* referenceAt(int index);
const ReferenceItem* referenceLookup(const char* query);
