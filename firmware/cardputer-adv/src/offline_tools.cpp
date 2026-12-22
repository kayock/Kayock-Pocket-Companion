#include "offline_tools.h"

#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

namespace {

void copyClip(char* dst, size_t cap, const char* src) {
  if (!cap) return;
  if (!src) src = "";
  strncpy(dst, src, cap - 1);
  dst[cap - 1] = 0;
}

void sanitizeField(char* dst, size_t cap, const char* src) {
  if (!cap) return;
  size_t n = 0;
  if (src) {
    for (; *src && n + 1 < cap; ++src) {
      char c = *src;
      if (c == '\t' || c == '\n' || c == '\r') c = ' ';
      dst[n++] = c;
    }
  }
  while (n > 0 && dst[n - 1] == ' ') --n;
  dst[n] = 0;
}

int parseCsvLine(const char* line, char fields[][161], int fieldCount, int maxFieldCount) {
  int nf = 0;
  const char* p = line;
  for (int f = 0; f < maxFieldCount; ++f) {
    size_t n = 0;
    while (*p && *p != '\t' && *p != '\n' && *p != '\r') {
      if (n + 1 < (size_t)fieldCount) fields[f][n++] = *p;
      ++p;
    }
    fields[f][n] = 0;
    ++nf;
    if (*p != '\t') break;
    ++p;
  }
  return nf;
}

}  // namespace

// ---------------- MemoryFileBackend ----------------

MemoryFileBackend::MemoryFileBackend() {
  for (auto& e : entries_) {
    e.path[0] = 0;
    e.data = nullptr;
    e.len = 0;
  }
}

MemoryFileBackend::~MemoryFileBackend() {
  for (auto& e : entries_) {
    delete[] e.data;
    e.data = nullptr;
  }
}

int MemoryFileBackend::find(const char* path) const {
  for (int i = 0; i < count_; ++i) {
    if (strcmp(entries_[i].path, path) == 0) return i;
  }
  return -1;
}

int MemoryFileBackend::count() const { return count_; }

bool MemoryFileBackend::exists(const char* path) { return find(path) >= 0; }

bool MemoryFileBackend::read(const char* path, char* out, size_t cap, size_t* len) {
  const int i = find(path);
  if (i < 0) return false;
  if (out == nullptr || cap < entries_[i].len) return false;
  memcpy(out, entries_[i].data, entries_[i].len);
  if (len) *len = entries_[i].len;
  return true;
}

bool MemoryFileBackend::putInternal(const char* path, const char* data, size_t len) {
  if (!path || !path[0] || strlen(path) >= sizeof(entries_[0].path)) return false;
  int i = find(path);
  if (i < 0) {
    if (count_ >= kMaxEntries) return false;
    i = count_++;
    copyClip(entries_[i].path, sizeof(entries_[i].path), path);
    entries_[i].data = nullptr;
    entries_[i].len = 0;
  }
  if (capacity_ > 0) {
    uint64_t used = 0;
    for (int j = 0; j < count_; ++j) {
      if (j != i) used += entries_[j].len;
    }
    if (used + len > capacity_) return false;
  }
  char* copy = new char[len + 1];
  if (!copy) return false;
  if (len) memcpy(copy, data, len);
  copy[len] = 0;
  delete[] entries_[i].data;
  entries_[i].data = copy;
  entries_[i].len = len;
  return true;
}

bool MemoryFileBackend::putRaw(const char* path, const char* data, size_t len) {
  return putInternal(path, data, len);
}

bool MemoryFileBackend::writeAtomic(const char* path, const char* data, size_t len) {
  char tmp[96];
  snprintf(tmp, sizeof(tmp), "%s.tmp", path);
  if (strlen(tmp) >= sizeof(entries_[0].path)) return false;
  if (!putInternal(tmp, data, len)) return false;
  if (exists(path) && !remove(path)) {
    remove(tmp);
    return false;
  }
  return rename(tmp, path);
}

bool MemoryFileBackend::remove(const char* path) {
  const int i = find(path);
  if (i < 0) return false;
  delete[] entries_[i].data;
  entries_[i].data = nullptr;
  entries_[i].len = 0;
  entries_[i].path[0] = 0;
  for (int j = i; j + 1 < count_; ++j) entries_[j] = entries_[j + 1];
  --count_;
  entries_[count_].path[0] = 0;
  entries_[count_].data = nullptr;
  entries_[count_].len = 0;
  return true;
}

bool MemoryFileBackend::rename(const char* from, const char* to) {
  const int i = find(from);
  if (i < 0) return false;
  if (exists(to)) return false;
  copyClip(entries_[i].path, sizeof(entries_[i].path), to);
  return true;
}

bool MemoryFileBackend::ensureDir(const char* dir) {
  (void)dir;
  return true;
}

int MemoryFileBackend::list(const char* dir, const char* prefix, FileEntry* out, int max) {
  int n = 0;
  if (!out || max <= 0) return 0;
  const size_t dirLen = strlen(dir);
  if (!prefix) prefix = "";
  for (int i = 0; i < count_ && n < max; ++i) {
    const char* p = entries_[i].path;
    if (strncmp(p, dir, dirLen) != 0) continue;
    const char* rest = p + dirLen;
    if (*rest == '/') ++rest;
    if (*rest == 0 || strchr(rest, '/')) continue;
    if (strncmp(rest, prefix, strlen(prefix)) != 0) continue;
    copyClip(out[n].name, sizeof(out[n].name), rest);
    out[n].size = (uint32_t)entries_[i].len;
    ++n;
  }
  return n;
}

// ---------------- OfflineStore ----------------

static constexpr const char* kCardsHeader = "front\tback\tsubject\tease\tinterval\treps\tlapses\tdue\n";

void OfflineStore::setError(const char* msg) { copyClip(lastError_, sizeof(lastError_), msg); }

void OfflineStore::path(const char* rel, char* out, size_t cap) const {
  snprintf(out, cap, "%s/%s", root_, rel);
}

bool OfflineStore::begin(FileBackend* backend, const char* root) {
  backend_ = backend;
  noteCount_ = 0;
  cardCount_ = 0;
  voiceCount_ = 0;
  syncedVoiceCount_ = 0;
  recovered_ = false;
  lastError_[0] = 0;
  copyClip(root_, sizeof(root_), root ? root : "/pocket");
  if (!backend_) {
    setError("no storage backend");
    return false;
  }
  if (!backend_->ensureDir(root_)) {
    setError("storage directory unavailable");
    return false;
  }
  char vdir[40];
  path("voice", vdir, sizeof(vdir));
  backend_->ensureDir(vdir);

  // Recover leftover temp files after an interrupted write.
  const char* dirs[] = {root_, vdir};
  for (const char* d : dirs) {
    FileEntry entries[32];
    int n = backend_->list(d, "", entries, 32);
    for (int i = 0; i < n; ++i) {
      const size_t l = strlen(entries[i].name);
      if (l > 4 && strcmp(entries[i].name + l - 4, ".tmp") == 0) {
        char p[96];
        if (d == root_) path(entries[i].name, p, sizeof(p));
        else snprintf(p, sizeof(p), "%s/%s", d, entries[i].name);
        backend_->remove(p);
        recovered_ = true;
      }
    }
  }

  loadNotes();
  loadCards();
  loadVoiceIndex();
  reconcileVoiceFiles();
  return true;
}

bool OfflineStore::loadNotes() {
  noteCount_ = 0;
  char p[64];
  path("notes.tsv", p, sizeof(p));
  size_t need = 0;
  if (!backend_->exists(p)) return true;
  char* buf = new char[16384];
  if (!buf) return false;
  if (!backend_->read(p, buf, 16384, &need)) {
    delete[] buf;
    setError("notes index unreadable");
    return false;
  }
  buf[need] = 0;
  char* save = nullptr;
  for (char* line = strtok_r(buf, "\n", &save); line; line = strtok_r(nullptr, "\n", &save)) {
    if (line[0] == 0 || strncmp(line, "id\t", 3) == 0) continue;
    char fields[3][161];
    if (parseCsvLine(line, fields, 161, 3) < 3) {
      recovered_ = true;
      continue;
    }
    if (noteCount_ >= kMaxNotes) {
      recovered_ = true;
      break;
    }
    OfflineNote& n = notes_[noteCount_];
    n.id = (uint32_t)strtoul(fields[0], nullptr, 10);
    n.created = strtoull(fields[1], nullptr, 10);
    sanitizeField(n.text, sizeof(n.text), fields[2]);
    if (n.id == 0 || n.text[0] == 0) {
      recovered_ = true;
      continue;
    }
    ++noteCount_;
  }
  delete[] buf;
  return true;
}

bool OfflineStore::saveNotes() {
  if (!backend_) return false;
  char* buf = new char[16384];
  if (!buf) return false;
  size_t off = 0;
  off += (size_t)snprintf(buf + off, 16384 - off, "id\tcreated\ttext\n");
  for (int i = 0; i < noteCount_ && off + 300 < 16384; ++i) {
    off += (size_t)snprintf(buf + off, 16384 - off, "%u\t%llu\t%s\n", (unsigned)notes_[i].id,
                            (unsigned long long)notes_[i].created, notes_[i].text);
  }
  char p[64];
  path("notes.tsv", p, sizeof(p));
  bool ok = backend_->writeAtomic(p, buf, off);
  delete[] buf;
  if (!ok) setError("notes write failed");
  return ok;
}

int OfflineStore::addNote(const char* text, uint64_t now, uint32_t* outId) {
  if (!backend_) return -1;
  char clean[241];
  sanitizeField(clean, sizeof(clean), text);
  if (!clean[0]) return -2;
  if (noteCount_ >= kMaxNotes) {
    setError("notes full");
    return -3;
  }
  bool used[kMaxNotes + 2] = {false};
  uint32_t maxId = 0;
  for (int i = 0; i < noteCount_; ++i) {
    if (notes_[i].id <= kMaxNotes) used[notes_[i].id] = true;
    if (notes_[i].id > maxId) maxId = notes_[i].id;
  }
  uint32_t id = 1;
  while (id <= (uint32_t)kMaxNotes && used[id]) ++id;
  if (id > (uint32_t)kMaxNotes) id = maxId + 1;
  OfflineNote& n = notes_[noteCount_];
  n.id = id;
  n.created = now;
  copyClip(n.text, sizeof(n.text), clean);
  ++noteCount_;
  if (!saveNotes()) {
    --noteCount_;
    return -4;
  }
  if (outId) *outId = id;
  return (int)id;
}

bool OfflineStore::deleteNote(uint32_t id) {
  for (int i = 0; i < noteCount_; ++i) {
    if (notes_[i].id != id) continue;
    for (int j = i; j + 1 < noteCount_; ++j) notes_[j] = notes_[j + 1];
    --noteCount_;
    return saveNotes();
  }
  return false;
}

bool OfflineStore::loadCards() {
  cardCount_ = 0;
  char p[64];
  path("cards.tsv", p, sizeof(p));
  if (!backend_->exists(p)) return true;
  size_t need = 0;
  char* buf = new char[32768];
  if (!buf) return false;
  if (!backend_->read(p, buf, 32768, &need)) {
    delete[] buf;
    setError("cards index unreadable");
    return false;
  }
  buf[need] = 0;
  char* save = nullptr;
  for (char* line = strtok_r(buf, "\n", &save); line; line = strtok_r(nullptr, "\n", &save)) {
    if (line[0] == 0 || strncmp(line, "front\t", 6) == 0) continue;
    char fields[8][161];
    int nf = parseCsvLine(line, fields, 161, 8);
    if (nf < 3) {
      recovered_ = true;
      continue;
    }
    if (cardCount_ >= kMaxCards) {
      recovered_ = true;
      break;
    }
    Flashcard& c = cards_[cardCount_];
    c = Flashcard{};
    sanitizeField(c.front, sizeof(c.front), fields[0]);
    sanitizeField(c.back, sizeof(c.back), fields[1]);
    sanitizeField(c.subject, sizeof(c.subject), nf > 2 && fields[2][0] ? fields[2] : "General");
    c.ease = nf > 3 ? (float)atof(fields[3]) : 2.5f;
    if (c.ease < 1.3f || c.ease > 3.0f) c.ease = 2.5f;
    c.intervalDays = nf > 4 ? (uint32_t)strtoul(fields[4], nullptr, 10) : 0;
    c.reps = nf > 5 ? (uint32_t)strtoul(fields[5], nullptr, 10) : 0;
    c.lapses = nf > 6 ? (uint32_t)strtoul(fields[6], nullptr, 10) : 0;
    c.due = nf > 7 ? strtoull(fields[7], nullptr, 10) : 0;
    c.id = (uint32_t)(cardCount_ + 1);
    if (!c.front[0] || !c.back[0]) {
      recovered_ = true;
      continue;
    }
    ++cardCount_;
  }
  delete[] buf;
  return true;
}

bool OfflineStore::saveCards() {
  if (!backend_) return false;
  char* buf = new char[32768];
  if (!buf) return false;
  size_t off = 0;
  off += (size_t)snprintf(buf + off, 32768 - off, "%s", kCardsHeader);
  for (int i = 0; i < cardCount_ && off + 400 < 32768; ++i) {
    const Flashcard& c = cards_[i];
    off += (size_t)snprintf(buf + off, 32768 - off, "%s\t%s\t%s\t%.2f\t%u\t%u\t%u\t%llu\n", c.front,
                            c.back, c.subject, c.ease, (unsigned)c.intervalDays, (unsigned)c.reps,
                            (unsigned)c.lapses, (unsigned long long)c.due);
  }
  char p[64];
  path("cards.tsv", p, sizeof(p));
  bool ok = backend_->writeAtomic(p, buf, off);
  delete[] buf;
  if (!ok) setError("cards write failed");
  return ok;
}

int OfflineStore::addCard(const char* front, const char* back, const char* subject, uint64_t now, uint32_t* outId) {
  if (!backend_) return -1;
  char f[81], b[161], s[32];
  sanitizeField(f, sizeof(f), front);
  sanitizeField(b, sizeof(b), back);
  sanitizeField(s, sizeof(s), subject && subject[0] ? subject : "General");
  if (!f[0] || !b[0]) return -2;
  if (cardCount_ >= kMaxCards) {
    setError("cards full");
    return -3;
  }
  Flashcard& c = cards_[cardCount_];
  c = Flashcard{};
  copyClip(c.front, sizeof(c.front), f);
  copyClip(c.back, sizeof(c.back), b);
  copyClip(c.subject, sizeof(c.subject), s);
  c.ease = 2.5f;
  c.due = now;
  c.id = (uint32_t)(cardCount_ + 1);
  ++cardCount_;
  if (!saveCards()) {
    --cardCount_;
    return -4;
  }
  if (outId) *outId = c.id;
  return (int)c.id;
}

bool OfflineStore::deleteCard(uint32_t id) {
  if (id == 0 || id > (uint32_t)cardCount_) return false;
  for (int i = (int)id - 1; i + 1 < cardCount_; ++i) cards_[i] = cards_[i + 1];
  --cardCount_;
  for (int i = 0; i < cardCount_; ++i) cards_[i].id = (uint32_t)i + 1;
  return saveCards();
}

bool OfflineStore::reviewCard(uint32_t id, int quality, uint64_t now, Flashcard* out) {
  if (id == 0 || id > (uint32_t)cardCount_ || quality < 0 || quality > 5) return false;
  Flashcard& c = cards_[id - 1];
  if (quality < 3) {
    c.reps = 0;
    c.intervalDays = 0;
    c.lapses++;
    c.ease = fmaxf(1.3f, c.ease - 0.2f);
    c.due = now;
  } else {
    c.ease = fminf(2.8f, fmaxf(1.3f, c.ease + (0.1f - (5 - quality) * (0.08f + (5 - quality) * 0.02f))));
    c.reps++;
    if (c.reps == 1) c.intervalDays = 1;
    else if (c.reps == 2) c.intervalDays = 3;
    else {
      uint32_t next = (uint32_t)lroundf(c.intervalDays * c.ease);
      c.intervalDays = next < 1 ? 1 : next > 3650 ? 3650 : next;
    }
    c.due = now + (uint64_t)c.intervalDays * 86400ULL;
  }
  if (!saveCards()) return false;
  if (out) *out = c;
  return true;
}

int OfflineStore::dueCards(uint64_t now, Flashcard* out, int max, const char* subject) const {
  if (!out || max <= 0) return 0;
  int n = 0;
  // Deterministic earliest-due first.
  bool used[kMaxCards] = {false};
  while (n < max) {
    int best = -1;
    for (int i = 0; i < cardCount_; ++i) {
      if (used[i]) continue;
      if (cards_[i].due > now) continue;
      if (subject && subject[0] && strcmp(cards_[i].subject, subject) != 0) continue;
      if (best < 0 || cards_[i].due < cards_[best].due) best = i;
    }
    if (best < 0) break;
    used[best] = true;
    out[n++] = cards_[best];
  }
  return n;
}

int OfflineStore::exportCards(char* out, size_t cap) const {
  if (!out || cap == 0) return -1;
  int n = snprintf(out, cap, "%s", kCardsHeader);
  if (n < 0 || (size_t)n >= cap) return -1;
  for (int i = 0; i < cardCount_; ++i) {
    const Flashcard& c = cards_[i];
    int wrote = snprintf(out + n, cap - (size_t)n, "%s\t%s\t%s\t%.2f\t%u\t%u\t%u\t%llu\n", c.front, c.back,
                         c.subject, c.ease, (unsigned)c.intervalDays, (unsigned)c.reps, (unsigned)c.lapses,
                         (unsigned long long)c.due);
    if (wrote < 0 || (size_t)wrote >= cap - (size_t)n) return -1;
    n += wrote;
  }
  return n;
}

int OfflineStore::importCards(const char* tsv, uint64_t now) {
  if (!tsv || !backend_) return -1;
  char* copy = new char[16384];
  if (!copy) return -1;
  copyClip(copy, 16384, tsv);
  int imported = 0;
  bool rejected = false;
  char* save = nullptr;
  for (char* line = strtok_r(copy, "\n", &save); line; line = strtok_r(nullptr, "\n", &save)) {
    if (line[0] == 0 || strncmp(line, "front\t", 6) == 0) continue;
    if (cardCount_ >= kMaxCards) {
      rejected = true;
      break;
    }
    char fields[3][161] = {{0}};
    int nf = parseCsvLine(line, fields, 161, 3);
    // Also accept pipe-separated user-created decks: front | back | subject.
    if (nf < 2 && strchr(line, '|')) {
      int part = 0;
      size_t n = 0;
      for (const char* p = line; part < 3; ++p) {
        if (*p == '|' || *p == 0) {
          fields[part][n] = 0;
          ++part;
          n = 0;
          if (*p == 0) break;
        } else if (n + 1 < 161) {
          fields[part][n++] = *p;
        }
      }
      nf = part;
    }
    if (nf < 2) {
      rejected = true;
      continue;
    }
    char f[81], b[161], s[32];
    sanitizeField(f, sizeof(f), fields[0]);
    sanitizeField(b, sizeof(b), fields[1]);
    sanitizeField(s, sizeof(s), nf > 2 && fields[2][0] ? fields[2] : "Imported");
    if (!f[0] || !b[0]) {
      rejected = true;
      continue;
    }
    Flashcard& c = cards_[cardCount_];
    c = Flashcard{};
    copyClip(c.front, sizeof(c.front), f);
    copyClip(c.back, sizeof(c.back), b);
    copyClip(c.subject, sizeof(c.subject), s);
    c.ease = 2.5f;
    c.due = now;
    c.id = (uint32_t)(cardCount_ + 1);
    ++cardCount_;
    ++imported;
  }
  delete[] copy;
  if (imported > 0 && !saveCards()) {
    return -2;
  }
  if (rejected) recovered_ = true;
  return imported;
}

void OfflineStore::resetProgress() {
  for (int i = 0; i < cardCount_; ++i) {
    cards_[i].ease = 2.5f;
    cards_[i].intervalDays = 0;
    cards_[i].reps = 0;
    cards_[i].lapses = 0;
    cards_[i].due = 0;
  }
  saveCards();
}

// ---------------- voice queue ----------------

bool OfflineStore::loadVoiceIndex() {
  voiceCount_ = 0;
  syncedVoiceCount_ = 0;
  char p[64];
  path("voice/index.tsv", p, sizeof(p));
  if (!backend_->exists(p)) return true;
  size_t need = 0;
  char* buf = new char[4096];
  if (!buf) return false;
  if (!backend_->read(p, buf, 4096, &need)) {
    delete[] buf;
    recovered_ = true;
    return false;
  }
  buf[need] = 0;
  char* save = nullptr;
  for (char* line = strtok_r(buf, "\n", &save); line; line = strtok_r(nullptr, "\n", &save)) {
    if (line[0] == 0 || strncmp(line, "id\t", 3) == 0) continue;
    char fields[4][161];
    if (parseCsvLine(line, fields, 161, 4) < 4) {
      recovered_ = true;
      continue;
    }
    if (voiceCount_ >= kMaxVoiceNotes) {
      recovered_ = true;
      break;
    }
    VoiceNoteMeta& v = voice_[voiceCount_];
    v.id = (uint32_t)strtoul(fields[0], nullptr, 10);
    v.bytes = (uint32_t)strtoul(fields[1], nullptr, 10);
    v.created = strtoull(fields[2], nullptr, 10);
    sanitizeField(v.label, sizeof(v.label), fields[3]);
    if (v.id == 0 || v.bytes == 0 || v.bytes > kMaxVoiceBytes) {
      recovered_ = true;
      continue;
    }
    ++voiceCount_;
  }
  // Optional synced counter stored as special line "synced\tN". Parsed separately.
  char* sp = strstr(buf, "synced\t");
  if (sp) syncedVoiceCount_ = (uint32_t)strtoul(sp + 7, nullptr, 10);
  delete[] buf;
  return true;
}

bool OfflineStore::saveVoiceIndex() {
  if (!backend_) return false;
  char* buf = new char[4096];
  if (!buf) return false;
  size_t off = 0;
  off += (size_t)snprintf(buf + off, 4096 - off, "id\tbytes\tcreated\tlabel\n");
  for (int i = 0; i < voiceCount_ && off + 160 < 4096; ++i) {
    off += (size_t)snprintf(buf + off, 4096 - off, "%u\t%u\t%llu\t%s\n", (unsigned)voice_[i].id,
                            (unsigned)voice_[i].bytes, (unsigned long long)voice_[i].created, voice_[i].label);
  }
  if (off + 32 < 4096) {
    off += (size_t)snprintf(buf + off, 4096 - off, "synced\t%u\n", (unsigned)syncedVoiceCount_);
  }
  char p[64];
  path("voice/index.tsv", p, sizeof(p));
  bool ok = backend_->writeAtomic(p, buf, off);
  delete[] buf;
  if (!ok) setError("voice index write failed");
  return ok;
}

bool OfflineStore::reconcileVoiceFiles() {
  bool changed = false;
  char vdir[40];
  path("voice", vdir, sizeof(vdir));
  FileEntry files[32];
  int n = backend_->list(vdir, "v", files, 32);
  bool haveFile[kMaxVoiceNotes + 1] = {false};
  for (int i = 0; i < n; ++i) {
    unsigned id = 0;
    if (sscanf(files[i].name, "v%u.wav", &id) == 1 && id >= 1 && id <= (uint32_t)kMaxVoiceNotes) {
      haveFile[id] = true;
    }
  }
  // Drop index entries whose file vanished.
  for (int i = 0; i < voiceCount_;) {
    if (!haveFile[voice_[i].id]) {
      recovered_ = true;
      changed = true;
      for (int j = i; j + 1 < voiceCount_; ++j) voice_[j] = voice_[j + 1];
      --voiceCount_;
    } else {
      haveFile[voice_[i].id] = false;  // matched
      ++i;
    }
  }
  // Recover orphan wav files as queued voice notes.
  for (unsigned id = 1; id <= (uint32_t)kMaxVoiceNotes; ++id) {
    if (!haveFile[id]) continue;
    if (voiceCount_ >= kMaxVoiceNotes) break;
    char p[64];
    path("voice", p, sizeof(p));
    char fp[80];
    snprintf(fp, sizeof(fp), "%s/v%u.wav", p, id);
    size_t len = 0;
    // We only need the size; use read with a small probe? Backend lacks stat.
    // list() gave size earlier.
    for (int i = 0; i < n; ++i) {
      char name[32];
      snprintf(name, sizeof(name), "v%u.wav", id);
      if (strcmp(files[i].name, name) == 0) len = files[i].size;
    }
    if (len == 0 || len > kMaxVoiceBytes) {
      backend_->remove(fp);
      recovered_ = true;
      continue;
    }
    VoiceNoteMeta& v = voice_[voiceCount_];
    v.id = id;
    v.bytes = (uint32_t)len;
    v.created = 0;
    copyClip(v.label, sizeof(v.label), "recovered");
    ++voiceCount_;
    changed = true;
    recovered_ = true;
  }
  if (changed) saveVoiceIndex();
  return true;
}

uint32_t OfflineStore::voiceQueueBytes() const {
  uint32_t total = 0;
  for (int i = 0; i < voiceCount_; ++i) total += voice_[i].bytes;
  return total;
}

int OfflineStore::queueVoiceNote(const char* label, const uint8_t* wav, size_t len, uint64_t now, uint32_t* outId) {
  if (!backend_) return -1;
  if (!wav || len < 44 || len > kMaxVoiceBytes) {
    setError("voice note too large or empty");
    return -2;
  }
  if (voiceCount_ >= kMaxVoiceNotes) {
    setError("voice queue full");
    return -3;
  }
  if (voiceQueueBytes() + len > kMaxQueueBytes) {
    setError("voice queue bytes full");
    return -4;
  }
  bool used[kMaxVoiceNotes + 1] = {false};
  for (int i = 0; i < voiceCount_; ++i) {
    if (voice_[i].id >= 1 && voice_[i].id <= (uint32_t)kMaxVoiceNotes) used[voice_[i].id] = true;
  }
  uint32_t id = 1;
  while (id <= (uint32_t)kMaxVoiceNotes && used[id]) ++id;
  if (id > (uint32_t)kMaxVoiceNotes) {
    setError("voice queue full");
    return -3;
  }
  char vdir[40], fp[80];
  path("voice", vdir, sizeof(vdir));
  snprintf(fp, sizeof(fp), "%s/v%u.wav", vdir, id);
  if (!backend_->writeAtomic(fp, (const char*)wav, len)) {
    setError("voice write failed");
    return -5;
  }
  VoiceNoteMeta& v = voice_[voiceCount_];
  v.id = id;
  v.bytes = (uint32_t)len;
  v.created = now;
  sanitizeField(v.label, sizeof(v.label), label && label[0] ? label : "voice");
  ++voiceCount_;
  if (!saveVoiceIndex()) {
    --voiceCount_;
    backend_->remove(fp);
    return -5;
  }
  if (outId) *outId = id;
  return (int)id;
}

bool OfflineStore::readVoiceNote(uint32_t id, uint8_t* out, size_t cap, size_t* outLen) const {
  for (int i = 0; i < voiceCount_; ++i) {
    if (voice_[i].id != id) continue;
    if (!out || cap < voice_[i].bytes) return false;
    char vdir[40], fp[80];
    path("voice", vdir, sizeof(vdir));
    snprintf(fp, sizeof(fp), "%s/v%u.wav", vdir, id);
    size_t need = 0;
    if (!backend_->read(fp, (char*)out, cap, &need)) return false;
    if (outLen) *outLen = need;
    return true;
  }
  return false;
}

bool OfflineStore::markVoiceNoteSynced(uint32_t id) {
  for (int i = 0; i < voiceCount_; ++i) {
    if (voice_[i].id != id) continue;
    char vdir[40], fp[80];
    path("voice", vdir, sizeof(vdir));
    snprintf(fp, sizeof(fp), "%s/v%u.wav", vdir, id);
    backend_->remove(fp);
    for (int j = i; j + 1 < voiceCount_; ++j) voice_[j] = voice_[j + 1];
    --voiceCount_;
    syncedVoiceCount_++;
    return saveVoiceIndex();
  }
  return false;
}

// ---------------- calculator ----------------

namespace {
struct CalcParser {
  const char* p;
  bool ok;
  int depth;
  void skip() {
    while (*p == ' ' || *p == '\t') ++p;
  }
  double parseExpr() {
    double v = parseTerm();
    for (;;) {
      skip();
      if (*p == '+') {
        ++p;
        v += parseTerm();
      } else if (*p == '-') {
        ++p;
        v -= parseTerm();
      } else {
        return v;
      }
    }
  }
  double parseTerm() {
    double v = parseFactor();
    for (;;) {
      skip();
      if (*p == '*' || *p == '/' || *p == '%') {
        char op = *p++;
        double r = parseFactor();
        if (!ok) return 0;
        if ((op == '/' || op == '%') && r == 0) {
          ok = false;
          return 0;
        }
        if (op == '*') v *= r;
        else if (op == '/') v /= r;
        else v = fmod(v, r);
      } else {
        return v;
      }
    }
  }
  double parseFactor() {
    skip();
    if (++depth > 8) {
      ok = false;
      return 0;
    }
    double v = 0;
    if (*p == '+') {
      ++p;
      v = parseFactor();
    } else if (*p == '-') {
      ++p;
      v = -parseFactor();
    } else if (*p == '(') {
      ++p;
      v = parseExpr();
      skip();
      if (*p != ')') ok = false;
      else ++p;
    } else if (isdigit((unsigned char)*p) || *p == '.') {
      char* end = nullptr;
      v = strtod(p, &end);
      if (end == p) {
        ok = false;
        return 0;
      }
      p = end;
    } else {
      ok = false;
      return 0;
    }
    --depth;
    return v;
  }
};
}  // namespace

bool calcEval(const char* expr, double* out, char* err, size_t errCap) {
  if (err && errCap) err[0] = 0;
  if (!expr || !out) return false;
  while (*expr == ' ') ++expr;
  size_t len = strlen(expr);
  if (len == 0 || len > 48) {
    if (err) copyClip(err, errCap, "expression length");
    return false;
  }
  CalcParser parser{expr, true, 0};
  double v = parser.parseExpr();
  parser.skip();
  if (!parser.ok || *parser.p != 0 || !isfinite(v)) {
    if (err) copyClip(err, errCap, "invalid expression");
    return false;
  }
  *out = v;
  return true;
}

void formatNumber(double v, char* out, size_t cap) {
  if (!out || cap == 0) return;
  if (!isfinite(v)) {
    copyClip(out, cap, "error");
    return;
  }
  if (fabs(v) < 1e-9) v = 0;
  if (fabs(v - round(v)) < 1e-7 && fabs(v) < 1e12) {
    snprintf(out, cap, "%lld", (long long)llround(v));
  } else {
    snprintf(out, cap, "%.6g", v);
  }
}

// ---------------- units ----------------

namespace {
struct UnitDef {
  const char* name;
  double factorToBase;
};
bool unitCategory(const char* from, const char* to, const UnitDef* defs, int n, double value, double* out) {
  int fi = -1, ti = -1;
  for (int i = 0; i < n; ++i) {
    if (strcasecmp(defs[i].name, from) == 0) fi = i;
    if (strcasecmp(defs[i].name, to) == 0) ti = i;
  }
  if (fi < 0 || ti < 0) return false;
  *out = value * defs[fi].factorToBase / defs[ti].factorToBase;
  return true;
}
}  // namespace

bool convertUnits(double value, const char* from, const char* to, double* out) {
  if (!from || !to || !out) return false;
  if (strcasecmp(from, to) == 0) {
    *out = value;
    return true;
  }
  static const UnitDef length[] = {{"mm", 0.001}, {"cm", 0.01}, {"m", 1.0}, {"km", 1000.0},
                                   {"in", 0.0254}, {"ft", 0.3048}, {"yd", 0.9144}, {"mi", 1609.344}};
  static const UnitDef mass[] = {{"g", 1.0}, {"kg", 1000.0}, {"oz", 28.349523125}, {"lb", 453.59237}};
  static const UnitDef volume[] = {{"ml", 1.0}, {"l", 1000.0}, {"cup", 236.5882365}, {"floz", 29.5735295625}, {"gal", 3785.411784}};
  if (unitCategory(from, to, length, 8, value, out)) return true;
  if (unitCategory(from, to, mass, 4, value, out)) return true;
  if (unitCategory(from, to, volume, 5, value, out)) return true;

  auto tempName = [](const char* u) -> char {
    if (!strcasecmp(u, "c") || !strcasecmp(u, "celsius")) return 'C';
    if (!strcasecmp(u, "f") || !strcasecmp(u, "fahrenheit")) return 'F';
    if (!strcasecmp(u, "k") || !strcasecmp(u, "kelvin")) return 'K';
    return 0;
  };
  char f = tempName(from), t = tempName(to);
  if (!f || !t) return false;
  double c = value;
  if (f == 'F') c = (value - 32.0) * 5.0 / 9.0;
  else if (f == 'K') c = value - 273.15;
  if (t == 'F') *out = c * 9.0 / 5.0 + 32.0;
  else if (t == 'K') *out = c + 273.15;
  else *out = c;
  return true;
}

// ---------------- clock / timer ----------------

void formatClock(uint64_t epochSec, int tzOffsetMin, char* out, size_t cap) {
  if (!out || cap == 0) return;
  int64_t local = (int64_t)epochSec + (int64_t)tzOffsetMin * 60;
  int64_t daySec = local % 86400;
  if (daySec < 0) daySec += 86400;
  int h = (int)(daySec / 3600);
  int m = (int)((daySec % 3600) / 60);
  snprintf(out, cap, "%02d:%02d", h, m);
}

void formatDate(uint64_t epochSec, int tzOffsetMin, char* out, size_t cap) {
  if (!out || cap == 0) return;
  int64_t local = (int64_t)epochSec + (int64_t)tzOffsetMin * 60;
  int64_t days = local / 86400;
  if (local < 0 && local % 86400) --days;
  // Civil from days (Howard Hinnant algorithm).
  int64_t z = days + 719468;
  int64_t era = (z >= 0 ? z : z - 146096) / 146097;
  unsigned doe = (unsigned)(z - era * 146097);
  unsigned yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  int64_t y = (int64_t)yoe + era * 400;
  unsigned doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  unsigned mp = (5 * doy + 2) / 153;
  unsigned d = doy - (153 * mp + 2) / 5 + 1;
  unsigned m = mp < 10 ? mp + 3 : mp - 9;
  y += (m <= 2);
  snprintf(out, cap, "%04lld-%02u-%02u", (long long)y, m, d);
}

void formatDuration(uint32_t seconds, char* out, size_t cap) {
  if (!out || cap == 0) return;
  uint32_t h = seconds / 3600;
  uint32_t m = (seconds % 3600) / 60;
  uint32_t s = seconds % 60;
  if (h) snprintf(out, cap, "%uh%02um%02us", (unsigned)h, (unsigned)m, (unsigned)s);
  else snprintf(out, cap, "%um%02us", (unsigned)m, (unsigned)s);
}

void CountdownTimer::start(uint32_t nowMs, uint32_t durationSec) {
  running_ = durationSec > 0;
  expired_ = false;
  startMs_ = nowMs;
  durationSec_ = durationSec;
  elapsedSec_ = 0;
  remainingSec_ = durationSec;
}

void CountdownTimer::stop() {
  running_ = false;
  expired_ = false;
  durationSec_ = 0;
  elapsedSec_ = 0;
  remainingSec_ = 0;
}

void CountdownTimer::tick(uint32_t nowMs) {
  if (durationSec_ == 0) return;
  const uint32_t elapsedMs = (uint32_t)(nowMs - startMs_);
  elapsedSec_ = elapsedMs / 1000U;
  if (elapsedSec_ >= durationSec_) {
    elapsedSec_ = durationSec_;
    remainingSec_ = 0;
    if (running_) {
      running_ = false;
      expired_ = true;
    }
  } else {
    remainingSec_ = durationSec_ - elapsedSec_;
  }
}

bool CountdownTimer::expired() const { return expired_; }

uint32_t CountdownTimer::elapsedSec() const { return elapsedSec_; }

uint32_t CountdownTimer::remainingSec() const { return remainingSec_; }

// ---------------- offline text game ----------------

namespace {
struct QuizItem {
  const char* prompt;
  const char* answers[4];
};
const QuizItem kQuiz[] = {
    {"What has keys but opens no locks?", {"keyboard", "piano", nullptr, nullptr}},
    {"What gets wetter as it dries?", {"towel", nullptr, nullptr, nullptr}},
    {"How many sides does a hexagon have?", {"6", "six", nullptr, nullptr}},
    {"What planet do we live on?", {"earth", nullptr, nullptr, nullptr}},
    {"What tool measures temperature?", {"thermometer", nullptr, nullptr, nullptr}},
    {"Which color is made by mixing blue and yellow?", {"green", nullptr, nullptr, nullptr}},
    {"What do bees make?", {"honey", nullptr, nullptr, nullptr}},
    {"What is 7 x 6?", {"42", "forty two", nullptr, nullptr}},
};
}  // namespace

const char* TextGame::prompt() const { return kQuiz[index % kQuestions].prompt; }

void TextGame::reset() {
  index = 0;
  score = 0;
  streak = 0;
  asked = 0;
}

bool TextGame::answer(const char* text, bool* correctOut, char* result, size_t cap) {
  if (!text) return false;
  char norm[64];
  size_t n = 0;
  for (const char* p = text; *p && n + 1 < sizeof(norm); ++p) {
    unsigned char c = (unsigned char)*p;
    if (!isspace(c) && c != '.' && c != '!' && c != '?') norm[n++] = (char)tolower(c);
  }
  norm[n] = 0;
  bool ok = false;
  const QuizItem& item = kQuiz[index % kQuestions];
  for (const char* a : item.answers) {
    if (a && strcmp(norm, a) == 0) {
      ok = true;
      break;
    }
  }
  ++asked;
  if (ok) {
    ++score;
    ++streak;
  } else {
    streak = 0;
  }
  if (correctOut) *correctOut = ok;
  if (result && cap) {
    if (ok) snprintf(result, cap, "Correct! Score %d.", score);
    else snprintf(result, cap, "Not quite. Answer: %s.", item.answers[0]);
  }
  index = (index + 1) % kQuestions;
  return true;
}

// ---------------- reference library ----------------

static const ReferenceItem kReference[] = {
    {"cpr", "CPR basics", "Call emergency services. Push hard and fast in the center of the chest. Use an AED if available."},
    {"wifi", "LAN checks", "Check Wi-Fi name, signal, and server address first. Confirm the model host is online on the LAN."},
    {"battery", "Battery care", "Keep vents clear. Charge cool. Do not leave a hot battery charging unattended."},
    {"units", "Unit conversions", "Use the calculator mode with unit syntax: 10 km to mi, 72 f to c, 500 ml to cup."},
    {"cable", "Cable test", "Label both ends. Test one change at a time. Record what worked and what did not."},
    {"timer", "Kitchen timer", "Use timer start <seconds> (or 5m / 2h). Stop with timer stop."},
    {"recovery", "Connection recovery", "Firmware retries with bounded backoff (2s up to 60s). Fn+2 retries now. Fn+3 toggles live/mock. Stale status is never shown as live."},
    {"storage", "Storage safety", "Only an existing microSD filesystem is mounted. Tiny or full cards fall back to RAM. Writes are bounded and atomic; the card is never formatted."},
    {"keys", "Keyboard help", "Enter sends, BtnA is PTT, Esc stops/closes. Fn+up/down jump scroll, Fn+left/right scroll one line, Fn+Backspace clears input, Fn+8 shows help."},
};
int referenceCount() { return (int)(sizeof(kReference) / sizeof(kReference[0])); }
const ReferenceItem* referenceAt(int index) {
  if (index < 0 || index >= referenceCount()) return nullptr;
  return &kReference[index];
}
const ReferenceItem* referenceLookup(const char* query) {
  if (!query || !query[0]) return nullptr;
  for (const ReferenceItem& r : kReference) {
    if (strcasecmp(r.key, query) == 0) return &r;
  }
  for (const ReferenceItem& r : kReference) {
    if (strcasestr(r.title, query) || strcasestr(r.body, query)) return &r;
  }
  return nullptr;
}
