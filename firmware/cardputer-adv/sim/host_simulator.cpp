// Host simulator for Pocket Samwise portable modules.
// Build/run: ./scripts/run-simulator.sh
// It exercises the same offline store, LAN session and mock transport as the
// firmware, without Arduino libraries or hardware.

#include "lan_api.h"
#include "offline_tools.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void banner() {
  printf("Pocket Samwise host simulator (Ultra 2.1 portable core)\n");
  printf("Commands: chat <text> | ptt <text> | model | handoff | join <code> |\n");
  printf("          note <text> | notes | delnote <id> | card <front>|<back>|<subject> |\n");
  printf("          cards | addnote / card | calc <expr> | units <v> <from> to <to> |\n");
  printf("          timer <seconds> | game | ref <topic> | quit\n");
}

int main() {
  MemoryFileBackend fs;
  OfflineStore store;
  store.begin(&fs, "/pocket");
  MockLanTransport mock;
  LanConfig cfg;
  strcpy(cfg.deviceId, "cardputer-adv-sim");
  strcpy(cfg.profileId, "default");
  LanSession lan(&mock, cfg);
  lan.registerDevice();
  lan.refreshModel();
  TextGame game;
  CountdownTimer timer;
  uint32_t fakeNow = 0;
  bool timerRunning = false;

  banner();
  char line[512];
  while (fgets(line, sizeof(line), stdin)) {
    size_t n = strlen(line);
    while (n > 0 && (line[n - 1] == '\n' || line[n - 1] == '\r')) line[--n] = 0;
    if (strcmp(line, "quit") == 0 || strcmp(line, "exit") == 0) break;
    if (strncmp(line, "chat ", 5) == 0) {
      LanChatResult res;
      if (lan.askText(line + 5, &res)) {
        printf("REPLY: %s [model=%s host=%s conv=%s]\n", res.reply, res.model, res.host, res.conversationId);
      } else {
        printf("ERROR: %s\n", lan.lastError());
      }
    } else if (strcmp(line, "model") == 0) {
      lan.refreshModel();
      printf("MODEL: %s on %s (%s) state=%s ready=%d\n", lan.model().selected, lan.model().host,
             lan.model().provider, lan.model().state, lan.model().ready() ? 1 : 0);
    } else if (strncmp(line, "ptt ", 4) == 0) {
      mock.setSttText(line + 4);
      static uint8_t wav[512];
      memset(wav, 0, sizeof(wav));
      memcpy(wav, "RIFF", 4);
      memcpy(wav + 8, "WAVE", 4);
      LanChatResult res;
      if (lan.askPtt(wav, sizeof(wav), &res)) {
        printf("TRANSCRIPT: %s\nREPLY: %s [model=%s host=%s]\n", res.transcript, res.reply, res.model, res.host);
      } else {
        printf("ERROR: %s\n", lan.lastError());
      }
    } else if (strcmp(line, "handoff") == 0) {
      char code[40];
      if (lan.handoffCode(code, sizeof(code))) printf("HANDOFF CODE: %s\n", code);
      else printf("No active conversation yet.\n");
    } else if (strncmp(line, "join ", 5) == 0) {
      if (lan.joinConversation(line + 5)) printf("JOINED: %s\n", lan.conversationId());
      else printf("ERROR: %s\n", lan.lastError());
    } else if (strncmp(line, "note ", 5) == 0) {
      uint32_t id = 0;
      int r = store.addNote(line + 5, 1000, &id);
      if (r > 0) printf("NOTE #%u saved\n", (unsigned)id);
      else printf("NOTE ERROR %d\n", r);
    } else if (strcmp(line, "notes") == 0) {
      for (int i = 0; i < store.noteCount(); ++i) printf("#%u %s\n", store.notes()[i].id, store.notes()[i].text);
      if (store.noteCount() == 0) printf("(no notes)\n");
    } else if (strncmp(line, "delnote ", 8) == 0) {
      uint32_t id = (uint32_t)strtoul(line + 8, nullptr, 10);
      printf(store.deleteNote(id) ? "deleted\n" : "not found\n");
    } else if (strncmp(line, "card ", 5) == 0) {
      const char* p = line + 5;
      const char* b1 = strchr(p, '|');
      const char* b2 = b1 ? strchr(b1 + 1, '|') : nullptr;
      if (!b1) {
        printf("Usage: card front|back|subject\n");
      } else {
        char front[81], back[161], subject[32] = "General";
        size_t fl = (size_t)(b1 - p);
        size_t bl = b2 ? (size_t)(b2 - b1 - 1) : strlen(b1 + 1);
        if (fl >= sizeof(front)) fl = sizeof(front) - 1;
        if (bl >= sizeof(back)) bl = sizeof(back) - 1;
        memcpy(front, p, fl);
        front[fl] = 0;
        memcpy(back, b1 + 1, bl);
        back[bl] = 0;
        if (b2) snprintf(subject, sizeof(subject), "%s", b2 + 1);
        uint32_t id = 0;
        int r = store.addCard(front, back, subject, 0, &id);
        if (r > 0) printf("CARD #%u saved\n", (unsigned)id);
        else printf("CARD ERROR %d\n", r);
      }
    } else if (strcmp(line, "cards") == 0) {
      Flashcard due[32];
      int dc = store.dueCards(0, due, 32);
      printf("cards=%d due=%d\n", store.cardCount(), dc);
      for (int i = 0; i < store.dueCards(0, due, 32) && i < 5; ++i) {
        printf("#%u [%s] %s = ?\n", due[i].id, due[i].subject, due[i].front);
      }
    } else if (strncmp(line, "addnote ", 8) == 0 || strncmp(line, "calc ", 5) == 0 ||
               strncmp(line, "units ", 6) == 0 || strncmp(line, "timer ", 6) == 0 ||
               strcmp(line, "game") == 0 || strncmp(line, "ref ", 4) == 0) {
      if (strncmp(line, "addnote ", 8) == 0) {
        printf(store.addNote(line + 8, 1000) > 0 ? "note saved\n" : "note error\n");
      } else if (strncmp(line, "calc ", 5) == 0) {
        double v = 0;
        char err[32];
        if (calcEval(line + 5, &v, err, sizeof(err))) {
          char out[32];
          formatNumber(v, out, sizeof(out));
          printf("= %s\n", out);
        } else {
          printf("CALC ERROR: %s\n", err);
        }
      } else if (strncmp(line, "units ", 6) == 0) {
        char valStr[24], from[12], to[12], word[8];
        if (sscanf(line + 6, "%23s %11s %7s %11s", valStr, from, word, to) == 4) {
          double v = 0;
          if (convertUnits(atof(valStr), from, to, &v)) {
            char out[32];
            formatNumber(v, out, sizeof(out));
            printf("%s %s = %s %s\n", valStr, from, out, to);
          } else {
            printf("unknown unit conversion\n");
          }
        } else {
          printf("Usage: units 10 km to mi\n");
        }
      } else if (strncmp(line, "timer ", 6) == 0) {
        timer.start(fakeNow, (uint32_t)strtoul(line + 6, nullptr, 10));
        timerRunning = timer.running();
        printf("timer starts: %u sec\n", (unsigned)timer.durationSec());
      } else if (strcmp(line, "game") == 0) {
        printf("QUIZ: %s\n", game.prompt());
        bool correct = false;
        char res[80];
        // Deterministic simulator: feed the known first answer for demonstration.
        game.answer("keyboard", &correct, res, sizeof(res));
        printf("%s Next: %s\n", res, game.prompt());
      } else if (strncmp(line, "ref ", 4) == 0) {
        const ReferenceItem* r = referenceLookup(line + 4);
        if (r) printf("%s: %s\n", r->title, r->body);
        else printf("not found\n");
      }
      (void)timerRunning;
    } else if (strcmp(line, "help") == 0) {
      banner();
    } else if (line[0]) {
      // Plain input behaves like chat for convenience.
      LanChatResult res;
      if (lan.askText(line, &res)) printf("REPLY: %s\n", res.reply);
      else printf("ERROR: %s\n", lan.lastError());
    }
  }
  return 0;
}
