#pragma once

#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <string>

// LAN API protocol helpers for Pocket Companion Ultra.
// Host-testable: the HTTP transport is abstract; firmware supplies an ESP32
// HTTP(S) implementation, host tests use MockLanTransport.
//
// The handheld never runs a multi-billion parameter model. Chat/STT/TTS are
// requested from the configured Ultra server, and the actual model/host is
// displayed from the server response and /api/model/status.

constexpr size_t kPocketMaxWavBytes = 65536;
constexpr size_t kPocketMaxJsonBytes = 8192;
constexpr size_t kPocketMaxReplyBytes = 6144;

struct HttpRequest {
  const char* method = "GET";
  char path[160] = {0};
  const char* contentType = nullptr;
  const char* authHeader = nullptr;
  const uint8_t* body = nullptr;
  size_t bodyLen = 0;
};

struct HttpResponse {
  int status = 0;
  const char* contentType = "";
  const uint8_t* body = nullptr;
  size_t bodyLen = 0;
  // Transport can set this when the body exceeded its buffer.
  bool overflow = false;
};

class HttpTransport {
 public:
  virtual ~HttpTransport() = default;
  virtual bool request(const HttpRequest& req, HttpResponse& resp) = 0;
};

struct LanConfig {
  char deviceId[40] = "cardputer-adv";
  char name[40] = "Pocket Samwise";
  char platform[24] = "cardputer-adv";
  char profileId[32] = "default";
  char conversationId[40] = {0};
  char token[96] = {0};
  char baseUrl[128] = {0};
};

struct LanModelInfo {
  bool ok = false;
  char state[24] = {0};
  char selected[64] = {0};
  char provider[32] = {0};
  char host[48] = {0};

  bool ready() const { return ok || (state[0] && (strcmp(state, "ready") == 0 || strcmp(state, "busy") == 0)); }
};

struct LanChatResult {
  char reply[513] = {0};
  char transcript[241] = {0};
  char conversationId[40] = {0};
  char model[64] = {0};
  char provider[32] = {0};
  char host[48] = {0};
  char source[32] = {0};
  bool fromStt = false;
};

class LanSession {
 public:
  explicit LanSession(HttpTransport* transport = nullptr, const LanConfig& cfg = LanConfig{});

  void setTransport(HttpTransport* transport) { transport_ = transport; }
  void setConfig(const LanConfig& cfg) { cfg_ = cfg; updateAuth(); }
  const LanConfig& config() const { return cfg_; }
  void setConversationId(const char* id);
  const char* conversationId() const { return cfg_.conversationId; }
  const char* lastError() const { return lastError_; }
  const LanModelInfo& model() const { return model_; }

  bool registerDevice();
  bool refreshModel();
  bool health(char* versionOut, size_t versionCap);
  bool askText(const char* message, LanChatResult* out);
  // Bounded PTT WAV upload: multipart /api/stt, then /api/chat with the transcript.
  bool askPtt(const uint8_t* wav, size_t len, LanChatResult* out);
  bool speak(const char* text, uint8_t* wavOut, size_t wavCap, size_t* wavLen);
  // Fetch WAV without copying; pointer is valid until the next transport request.
  bool speakFetch(const char* text, const uint8_t** wavOut, size_t* wavLen);
  // Shared-session handoff: conversation code is the existing conversation id.
  bool handoffCode(char* out, size_t cap) const;
  bool joinConversation(const char* code);

  // Exposed helpers for tests and firmware diagnostics.
  static bool extractJsonString(const char* json, size_t len, const char* key, char* out, size_t cap);
  static bool extractJsonBool(const char* json, size_t len, const char* key, bool* out);
  static bool buildRegisterJson(const LanConfig& cfg, char* out, size_t cap);
  static bool buildChatJson(const LanConfig& cfg, const char* message, char* out, size_t cap);
  static bool buildSpeakJson(const char* text, char* out, size_t cap);
  static size_t buildSttMultipart(const uint8_t* wav, size_t wavLen, char* out, size_t cap);
  static const char* sttBoundary();

 private:
  HttpTransport* transport_ = nullptr;
  LanConfig cfg_{};
  LanModelInfo model_{};
  char authHeader_[112] = {0};
  char lastError_[112] = {0};
  char lastTranscript_[241] = {0};

  void updateAuth();
  void setError(const char* msg);
  bool requestJson(HttpRequest& req, HttpResponse& resp);
  void applyModelJson(const char* json, size_t len);
  void applyChatMeta(const char* json, size_t len, LanChatResult* out);
};

// Host-testable in-memory LAN server fixture. Also usable by the host simulator.
class MockLanTransport : public HttpTransport {
 public:
  struct CapturedRequest {
    char method[8] = {0};
    char path[160] = {0};
    char contentType[120] = {0};
    char authHeader[112] = {0};
    char* body = nullptr;
    size_t bodyLen = 0;
    CapturedRequest();
    ~CapturedRequest();
    CapturedRequest(const CapturedRequest&) = delete;
    CapturedRequest& operator=(const CapturedRequest&) = delete;
  };

  MockLanTransport();
  ~MockLanTransport() override;
  bool request(const HttpRequest& req, HttpResponse& resp) override;

  void setOffline(bool offline) { offline_ = offline; }
  void setChatReply(const char* reply);
  void setSttText(const char* text);
  void setModel(const char* state, const char* selected, const char* provider, const char* host);
  void setVersion(const char* version);
  void setServerBusy(bool busy) { busy_ = busy; }
  // Queue a one-shot failure status for the next request to matching path prefix.
  void failNext(const char* pathPrefix, int status);
  void clearLast();
  const CapturedRequest& lastRequest() const { return last_; }
  int requestCount() const { return requestCount_; }
  bool lastBodyContains(const char* needle) const;
  bool lastAuthEquals(const char* expected) const;

 private:
  bool offline_ = false;
  bool busy_ = false;
  char modelState_[24];
  char modelSelected_[64];
  char modelProvider_[32];
  char modelHost_[48];
  char version_[16];
  char chatReply_[240];
  char sttText_[120];
  char failPrefix_[64];
  int failStatus_ = 0;
  std::string resp_;
  CapturedRequest last_;
  int requestCount_ = 0;
};
