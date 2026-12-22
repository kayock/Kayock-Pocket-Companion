#include "lan_api.h"

#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

namespace {

void copyClip(char* dst, size_t cap, const char* src) {
  if (!cap) return;
  if (!src) src = "";
  size_t n = strlen(src);
  if (n >= cap) n = cap - 1;
  if (n) memcpy(dst, src, n);
  dst[n] = 0;
}

class JsonWriter {
 public:
  JsonWriter(char* out, size_t cap) : out_(out), cap_(cap) {
    if (cap_) out_[0] = 0;
  }
  void raw(const char* s) {
    if (!s) return;
    size_t n = strlen(s);
    if (len_ + n + 1 >= cap_) {
      overflow_ = true;
      n = cap_ > len_ + 1 ? cap_ - len_ - 1 : 0;
    }
    if (n) memcpy(out_ + len_, s, n);
    len_ += n;
    if (cap_) out_[len_] = 0;
  }
  void str(const char* s) {
    raw("\"");
    if (s) {
      for (const unsigned char* p = (const unsigned char*)s; *p; ++p) {
        const char c = (char)*p;
        if (c == '"' || c == '\\') {
          char esc[3] = {'\\', c, 0};
          raw(esc);
        } else if (c == '\n') {
          raw("\\n");
        } else if (c == '\r') {
          raw("\\r");
        } else if (c == '\t') {
          raw("\\t");
        } else if ((unsigned char)c >= 0x20) {
          char one[2] = {c, 0};
          raw(one);
        }
      }
    }
    raw("\"");
  }
  void key(const char* k) {
    str(k);
    raw(":");
  }
  bool ok() const { return !overflow_; }
  size_t len() const { return len_; }

 private:
  char* out_;
  size_t cap_;
  size_t len_ = 0;
  bool overflow_ = false;
};

// Finds key at any object depth, ignoring keys inside string values for the
// simple flat server payloads used here. Returns pointer to value start.
const char* findValue(const char* json, size_t len, const char* key) {
  if (!json || !key) return nullptr;
  const size_t klen = strlen(key);
  for (size_t i = 0; i + klen + 2 <= len; ++i) {
    if (json[i] != '"') continue;
    if (strncmp(json + i + 1, key, klen) != 0) continue;
    if (json[i + 1 + klen] != '"') continue;
    size_t j = i + klen + 2;
    while (j < len && (json[j] == ' ' || json[j] == '\t' || json[j] == '\r' || json[j] == '\n')) ++j;
    if (j < len && json[j] == ':') {
      ++j;
      while (j < len && (json[j] == ' ' || json[j] == '\t' || json[j] == '\r' || json[j] == '\n')) ++j;
      return json + j;
    }
  }
  return nullptr;
}

bool parseJsonStringAt(const char* p, const char* end, char* out, size_t cap) {
  if (!p || p >= end || *p != '"') return false;
  ++p;
  size_t n = 0;
  while (p < end && *p != '"') {
    if (*p == '\\' && p + 1 < end) {
      ++p;
      switch (*p) {
        case 'n':
          if (n + 1 < cap) out[n++] = '\n';
          break;
        case 'r':
          if (n + 1 < cap) out[n++] = '\r';
          break;
        case 't':
          if (n + 1 < cap) out[n++] = '\t';
          break;
        case 'u': {
          // Keep basic BMP escapes as '?' (not expected in Ultra replies).
          if (p + 4 < end) p += 4;
          if (n + 1 < cap) out[n++] = '?';
          break;
        }
        default:
          if (n + 1 < cap) out[n++] = *p;
          break;
      }
    } else if (n + 1 < cap) {
      out[n++] = *p;
    }
    ++p;
  }
  if (p >= end || *p != '"') return false;
  if (cap) out[n] = 0;
  return true;
}

std::string urlEncode(const char* s) {
  std::string out;
  if (!s) return out;
  for (const unsigned char* p = (const unsigned char*)s; *p; ++p) {
    if (isalnum(*p) || *p == '-' || *p == '_' || *p == '.' || *p == '~') {
      out.push_back((char)*p);
    } else {
      char buf[4];
      snprintf(buf, sizeof(buf), "%%%02X", *p);
      out += buf;
    }
  }
  return out;
}

std::string lastSseDoneJson(const std::string& body) {
  // If the server returned SSE, pick the payload of the last done event.
  size_t pos = 0;
  std::string best;
  while (pos < body.size()) {
    size_t lineEnd = body.find('\n', pos);
    if (lineEnd == std::string::npos) lineEnd = body.size();
    std::string line = body.substr(pos, lineEnd - pos);
    if (!line.empty() && line.back() == '\r') line.pop_back();
    if (line.rfind("data:", 0) == 0) {
      std::string payload = line.substr(5);
      while (!payload.empty() && payload[0] == ' ') payload.erase(0, 1);
      if (payload.find("\"type\"") != std::string::npos &&
          (payload.find("\"done\"") != std::string::npos || payload.find("\"error\"") != std::string::npos)) {
        best = payload;
      }
    }
    pos = lineEnd + 1;
  }
  return best;
}

}  // namespace

// ---------------- MockLanTransport ----------------

MockLanTransport::CapturedRequest::CapturedRequest() = default;
MockLanTransport::CapturedRequest::~CapturedRequest() { delete[] body; }

MockLanTransport::MockLanTransport() {
  copyClip(modelState_, sizeof(modelState_), "ready");
  copyClip(modelSelected_, sizeof(modelSelected_), "als-bryce-q4km");
  copyClip(modelProvider_, sizeof(modelProvider_), "llama_cpp");
  copyClip(modelHost_, sizeof(modelHost_), "Portable");
  copyClip(version_, sizeof(version_), "2.1.0");
  copyClip(chatReply_, sizeof(chatReply_), "Pocket mock LAN reply.");
  copyClip(sttText_, sizeof(sttText_), "status check");
}

MockLanTransport::~MockLanTransport() = default;

void MockLanTransport::setChatReply(const char* reply) { copyClip(chatReply_, sizeof(chatReply_), reply); }
void MockLanTransport::setSttText(const char* text) { copyClip(sttText_, sizeof(sttText_), text); }
void MockLanTransport::setVersion(const char* version) { copyClip(version_, sizeof(version_), version); }
void MockLanTransport::setModel(const char* state, const char* selected, const char* provider, const char* host) {
  copyClip(modelState_, sizeof(modelState_), state);
  copyClip(modelSelected_, sizeof(modelSelected_), selected);
  copyClip(modelProvider_, sizeof(modelProvider_), provider);
  copyClip(modelHost_, sizeof(modelHost_), host);
}

void MockLanTransport::failNext(const char* pathPrefix, int status) {
  copyClip(failPrefix_, sizeof(failPrefix_), pathPrefix);
  failStatus_ = status;
}

void MockLanTransport::clearLast() {
  last_.method[0] = 0;
  last_.path[0] = 0;
  last_.contentType[0] = 0;
  last_.authHeader[0] = 0;
  delete[] last_.body;
  last_.body = nullptr;
  last_.bodyLen = 0;
}

bool MockLanTransport::lastBodyContains(const char* needle) const {
  if (!last_.body || !needle) return false;
  return strstr(last_.body, needle) != nullptr;
}

bool MockLanTransport::lastAuthEquals(const char* expected) const {
  if (!expected) expected = "";
  return strcmp(last_.authHeader, expected) == 0;
}

bool MockLanTransport::request(const HttpRequest& req, HttpResponse& resp) {
  ++requestCount_;
  clearLast();
  copyClip(last_.method, sizeof(last_.method), req.method);
  copyClip(last_.path, sizeof(last_.path), req.path);
  copyClip(last_.contentType, sizeof(last_.contentType), req.contentType ? req.contentType : "");
  copyClip(last_.authHeader, sizeof(last_.authHeader), req.authHeader ? req.authHeader : "");
  if (req.body && req.bodyLen) {
    last_.body = new char[req.bodyLen + 1];
    memcpy(last_.body, req.body, req.bodyLen);
    last_.body[req.bodyLen] = 0;
    last_.bodyLen = req.bodyLen;
  }
  resp = HttpResponse{};
  resp.contentType = "application/json";
  if (offline_) return false;
  if (failStatus_ && strncmp(req.path, failPrefix_, strlen(failPrefix_)) == 0) {
    resp.status = failStatus_;
    failStatus_ = 0;
    failPrefix_[0] = 0;
    resp_ = "{\"detail\":\"injected failure\"}";
    resp.body = (const uint8_t*)resp_.data();
    resp.bodyLen = resp_.size();
    return true;
  }
  if (strncmp(req.path, "/api/devices/register", 22) == 0) {
    resp_ = "{\"ok\":true,\"id\":\"cardputer-adv\"}";
    resp.status = 200;
  } else if (strncmp(req.path, "/api/model/status", 17) == 0) {
    char buf[512];
    snprintf(buf, sizeof(buf),
             "{\"ok\":%s,\"state\":\"%s\",\"selected\":\"%s\",\"selected_model\":\"%s\",\"provider\":\"%s\",\"host\":\"%s\"}",
             (strcmp(modelState_, "ready") == 0 || strcmp(modelState_, "busy") == 0) ? "true" : "false",
             modelState_, modelSelected_, modelSelected_, modelProvider_, modelHost_);
    resp_ = buf;
    resp.status = 200;
  } else if (strncmp(req.path, "/api/health", 11) == 0) {
    resp_ = std::string("{\"status\":\"ok\",\"version\":\"") + version_ + "\"}";
    resp.status = 200;
  } else if (strncmp(req.path, "/api/conversation/", 18) == 0) {
    if (strstr(req.path, "missing") != nullptr) {
      resp_ = "{\"detail\":\"conversation not found\"}";
      resp.status = 404;
    } else {
      char code[48] = {0};
      const char* start = req.path + 18;
      size_t n = strcspn(start, "?");
      if (n >= sizeof(code)) n = sizeof(code) - 1;
      memcpy(code, start, n);
      code[n] = 0;
      char profile[40] = "default";
      const char* pp = strstr(req.path, "profile_id=");
      if (pp) {
        pp += 11;
        size_t pn = 0;
        while (*pp && *pp != '&' && *pp != '#' && pn + 1 < sizeof(profile)) {
          if (*pp == '%' && isxdigit((unsigned char)pp[1]) && isxdigit((unsigned char)pp[2])) {
            char hex[3] = {pp[1], pp[2], 0};
            profile[pn++] = (char)strtol(hex, nullptr, 16);
            pp += 3;
          } else {
            profile[pn++] = *pp++;
          }
        }
        profile[pn] = 0;
      }
      resp_ = std::string("{\"conversation\":{\"id\":\"") + code +
              "\",\"profile_id\":\"" + profile + "\"},\"messages\":[]}";
      resp.status = 200;
    }
  } else if (strncmp(req.path, "/api/conversation", 17) == 0 && strcmp(req.method, "POST") == 0) {
    resp_ = "{\"conversation\":{\"id\":\"conv-mock-001\",\"profile_id\":\"default\"}}";
    resp.status = 200;
  } else if (strncmp(req.path, "/api/stt", 8) == 0) {
    // Validate the multipart shape: WAV bytes must be present and bounded.
    bool hasRiff = false;
    if (req.body) {
      for (size_t i = 0; i + 4 <= req.bodyLen; ++i) {
        if (memcmp(req.body + i, "RIFF", 4) == 0) {
          hasRiff = true;
          break;
        }
      }
    }
    if (!req.body || req.bodyLen < 44 || !hasRiff) {
      resp_ = "{\"detail\":\"empty or malformed wav\"}";
      resp.status = 400;
    } else {
      resp_ = std::string("{\"ok\":true,\"result\":{\"text\":\"") + sttText_ + "\"}}";
      resp.status = 200;
    }
  } else if (strncmp(req.path, "/api/speak", 10) == 0) {
    static const unsigned char kWav[] = {
        'R', 'I', 'F', 'F', 0x24, 0, 0, 0, 'W', 'A', 'V', 'E', 'f', 'm', 't', ' ', 0x10, 0, 0, 0,
        1, 0, 1, 0, 0x40, 0x1f, 0, 0, 0x80, 0x3e, 0, 0, 2, 0, 0x10, 0, 'd', 'a', 't', 'a', 0, 0, 0, 0};
    resp_.assign((const char*)kWav, sizeof(kWav));
    resp.status = 200;
    resp.contentType = "audio/wav";
  } else if (strncmp(req.path, "/api/chat", 9) == 0) {
    if (busy_) {
      resp_ = "{\"detail\":\"LAN chat busy\"}";
      resp.status = 429;
    } else {
      const char* body = last_.body ? last_.body : "";
      const char* msgPos = strstr(body, "\"message\":\"");
      char echoed[80] = {0};
      if (msgPos) {
        msgPos += 11;
        size_t n = 0;
        while (*msgPos && *msgPos != '"' && n + 1 < sizeof(echoed)) {
          if (*msgPos == '\\' && msgPos[1]) ++msgPos;
          echoed[n++] = *msgPos++;
        }
        echoed[n] = 0;
      }
      char conv[48] = "conv-mock-001";
      const char* cp = strstr(body, "\"conversation_id\":\"");
      if (cp) {
        cp += 19;
        size_t cn = 0;
        while (*cp && *cp != '"' && cn + 1 < sizeof(conv)) conv[cn++] = *cp++;
        conv[cn] = 0;
      }
      char buf[900];
      snprintf(buf, sizeof(buf),
               "{\"reply\":\"%s%s%s%s\",\"conversation_id\":\"%s\",\"model\":\"%s\",\"provider\":\"%s\",\"host\":\"%s\",\"source\":\"local-llm\"}",
               chatReply_, echoed[0] ? " (" : "", echoed[0] ? echoed : "", echoed[0] ? ")" : "", conv,
               modelSelected_, modelProvider_, modelHost_);
      resp_ = buf;
      resp.status = 200;
    }
  } else {
    resp_ = "{\"detail\":\"not found\"}";
    resp.status = 404;
  }
  resp.body = (const uint8_t*)resp_.data();
  resp.bodyLen = resp_.size();
  return true;
}

// ---------------- json helpers ----------------

bool LanSession::extractJsonString(const char* json, size_t len, const char* key, char* out, size_t cap) {
  if (out && cap) out[0] = 0;
  const char* p = findValue(json, len, key);
  if (!p) return false;
  return parseJsonStringAt(p, json + len, out, cap);
}

bool LanSession::extractJsonBool(const char* json, size_t len, const char* key, bool* out) {
  const char* p = findValue(json, len, key);
  if (!p) return false;
  if (strncmp(p, "true", 4) == 0) {
    if (out) *out = true;
    return true;
  }
  if (strncmp(p, "false", 5) == 0) {
    if (out) *out = false;
    return true;
  }
  return false;
}

// ---------------- request builders ----------------

bool LanSession::buildRegisterJson(const LanConfig& cfg, char* out, size_t cap) {
  JsonWriter w(out, cap);
  w.raw("{");
  w.key("deviceId");
  w.str(cfg.deviceId);
  w.raw(",");
  w.key("name");
  w.str(cfg.name);
  w.raw(",");
  w.key("platform");
  w.str(cfg.platform);
  w.raw(",");
  w.key("capabilities");
  w.raw("[\"text\",\"audio-ptt\",\"stt\",\"tts\",\"offline-tools\",\"sd\",\"imu\"]");
  w.raw("}");
  return w.ok();
}

bool LanSession::buildChatJson(const LanConfig& cfg, const char* message, char* out, size_t cap) {
  JsonWriter w(out, cap);
  w.raw("{");
  w.key("message");
  w.str(message ? message : "");
  w.raw(",");
  w.key("mode");
  w.str("text");
  w.raw(",");
  w.key("stream");
  w.raw("false");
  w.raw(",");
  w.key("profile_id");
  w.str(cfg.profileId);
  w.raw(",");
  w.key("device_id");
  w.str(cfg.deviceId);
  if (cfg.conversationId[0]) {
    w.raw(",");
    w.key("conversation_id");
    w.str(cfg.conversationId);
  }
  w.raw("}");
  return w.ok();
}

bool LanSession::buildSpeakJson(const char* text, char* out, size_t cap) {
  JsonWriter w(out, cap);
  w.raw("{");
  w.key("text");
  w.str(text ? text : "");
  w.raw(",");
  w.key("request_id");
  w.str("cardputer-ptt");
  w.raw("}");
  return w.ok();
}

const char* LanSession::sttBoundary() { return "----PocketBoundary7MA4YWxkTrZu0gW"; }

size_t LanSession::buildSttMultipart(const uint8_t* wav, size_t wavLen, char* out, size_t cap) {
  if (!out || cap == 0) return 0;
  if (!wav || wavLen < 44 || wavLen > kPocketMaxWavBytes) return 0;
  const char* b = sttBoundary();
  const char* headFmt =
      "--%s\r\n"
      "Content-Disposition: form-data; name=\"file\"; filename=\"ptt.wav\"\r\n"
      "Content-Type: audio/wav\r\n\r\n";
  char head[256];
  int hn = snprintf(head, sizeof(head), headFmt, b);
  if (hn <= 0 || (size_t)hn >= sizeof(head)) return 0;
  const char* lang = "\r\n--" "----PocketBoundary7MA4YWxkTrZu0gW" "\r\n"
                     "Content-Disposition: form-data; name=\"language\"\r\n\r\nen";
  const char* tail = "\r\n------PocketBoundary7MA4YWxkTrZu0gW--\r\n";
  const size_t need = (size_t)hn + wavLen + strlen(lang) + strlen(tail);
  if (need + 1 > cap) return 0;
  size_t off = 0;
  memcpy(out + off, head, (size_t)hn);
  off += (size_t)hn;
  memcpy(out + off, wav, wavLen);
  off += wavLen;
  memcpy(out + off, lang, strlen(lang));
  off += strlen(lang);
  memcpy(out + off, tail, strlen(tail));
  off += strlen(tail);
  out[off] = 0;
  return off;
}

// ---------------- LanSession ----------------

LanSession::LanSession(HttpTransport* transport, const LanConfig& cfg) : transport_(transport), cfg_(cfg) {
  updateAuth();
}

void LanSession::updateAuth() {
  if (cfg_.token[0]) snprintf(authHeader_, sizeof(authHeader_), "Bearer %s", cfg_.token);
  else authHeader_[0] = 0;
}

void LanSession::setError(const char* msg) { copyClip(lastError_, sizeof(lastError_), msg); }

void LanSession::setConversationId(const char* id) {
  copyClip(cfg_.conversationId, sizeof(cfg_.conversationId), id && (strlen(id) == 0 || strcmp(id, "null") != 0) ? id : "");
}

bool LanSession::requestJson(HttpRequest& req, HttpResponse& resp) {
  if (!transport_) {
    setError("no transport");
    return false;
  }
  req.authHeader = authHeader_[0] ? authHeader_ : nullptr;
  resp = HttpResponse{};
  if (!transport_->request(req, resp)) {
    setError("transport offline or timeout");
    return false;
  }
  if (resp.overflow) {
    setError("response too large");
    return false;
  }
  return true;
}

void LanSession::applyModelJson(const char* json, size_t len) {
  model_ = LanModelInfo{};
  char buf[64];
  bool ok = false;
  if (extractJsonBool(json, len, "ok", &ok)) model_.ok = ok;
  if (extractJsonString(json, len, "state", model_.state, sizeof(model_.state))) {
    if (strcmp(model_.state, "ready") == 0 || strcmp(model_.state, "busy") == 0) model_.ok = true;
  }
  if (!extractJsonString(json, len, "selected_model", model_.selected, sizeof(model_.selected))) {
    extractJsonString(json, len, "selected", model_.selected, sizeof(model_.selected));
  }
  if (!extractJsonString(json, len, "provider", model_.provider, sizeof(model_.provider))) {
    extractJsonString(json, len, "selected_provider", model_.provider, sizeof(model_.provider));
  }
  if (!extractJsonString(json, len, "host", model_.host, sizeof(model_.host))) {
    extractJsonString(json, len, "selected_host", model_.host, sizeof(model_.host));
  }
  if (!model_.selected[0]) copyClip(model_.selected, sizeof(model_.selected), "unknown");
  if (!model_.host[0]) copyClip(model_.host, sizeof(model_.host), "unknown");
  (void)buf;
}

bool LanSession::registerDevice() {
  char body[512];
  if (!buildRegisterJson(cfg_, body, sizeof(body))) {
    setError("register payload too long");
    return false;
  }
  HttpRequest req;
  copyClip(req.path, sizeof(req.path), "/api/devices/register");
  req.method = "POST";
  req.contentType = "application/json";
  req.body = (const uint8_t*)body;
  req.bodyLen = strlen(body);
  HttpResponse resp;
  if (!requestJson(req, resp)) return false;
  if (resp.status < 200 || resp.status >= 300) {
    char msg[64];
    snprintf(msg, sizeof(msg), "register HTTP %d", resp.status);
    setError(msg);
    return false;
  }
  return true;
}

bool LanSession::refreshModel() {
  HttpRequest req;
  copyClip(req.path, sizeof(req.path), "/api/model/status");
  req.method = "GET";
  HttpResponse resp;
  if (!requestJson(req, resp)) return false;
  if (resp.status != 200) {
    char msg[64];
    snprintf(msg, sizeof(msg), "model status HTTP %d", resp.status);
    setError(msg);
    return false;
  }
  applyModelJson((const char*)resp.body, resp.bodyLen);
  return true;
}

bool LanSession::health(char* versionOut, size_t versionCap) {
  if (versionOut && versionCap) versionOut[0] = 0;
  HttpRequest req;
  copyClip(req.path, sizeof(req.path), "/api/health");
  req.method = "GET";
  HttpResponse resp;
  if (!requestJson(req, resp)) return false;
  if (resp.status != 200) {
    char msg[64];
    snprintf(msg, sizeof(msg), "health HTTP %d", resp.status);
    setError(msg);
    return false;
  }
  extractJsonString((const char*)resp.body, resp.bodyLen, "version", versionOut, versionCap);
  return true;
}

void LanSession::applyChatMeta(const char* json, size_t len, LanChatResult* out) {
  char tmp[64] = {0};
  if (extractJsonString(json, len, "conversation_id", tmp, sizeof(tmp))) {
    setConversationId(tmp);
    if (out) copyClip(out->conversationId, sizeof(out->conversationId), tmp);
  }
  if (extractJsonString(json, len, "model", model_.selected, sizeof(model_.selected))) {
    model_.ok = true;
  } else if (!model_.selected[0]) {
    copyClip(model_.selected, sizeof(model_.selected), "unknown");
  }
  if (extractJsonString(json, len, "provider", model_.provider, sizeof(model_.provider))) {
  } else if (!model_.provider[0]) {
    copyClip(model_.provider, sizeof(model_.provider), "unknown");
  }
  if (extractJsonString(json, len, "host", model_.host, sizeof(model_.host))) {
  } else if (!model_.host[0]) {
    copyClip(model_.host, sizeof(model_.host), "unknown");
  }
  if (out) {
    copyClip(out->model, sizeof(out->model), model_.selected);
    copyClip(out->provider, sizeof(out->provider), model_.provider);
    copyClip(out->host, sizeof(out->host), model_.host);
    extractJsonString(json, len, "source", out->source, sizeof(out->source));
  }
}

bool LanSession::askText(const char* message, LanChatResult* out) {
  if (out) *out = LanChatResult{};
  if (!message || !message[0]) {
    setError("empty message");
    return false;
  }
  if (strlen(message) > 512) {
    setError("message too long");
    return false;
  }
  char body[1024];
  if (!buildChatJson(cfg_, message, body, sizeof(body))) {
    setError("chat payload too long");
    return false;
  }
  HttpRequest req;
  copyClip(req.path, sizeof(req.path), "/api/chat");
  req.method = "POST";
  req.contentType = "application/json";
  req.body = (const uint8_t*)body;
  req.bodyLen = strlen(body);
  HttpResponse resp;
  if (!requestJson(req, resp)) return false;
  if (resp.status == 429 || resp.status == 503) {
    setError(resp.status == 429 ? "LAN chat busy" : "LAN model unavailable");
    return false;
  }
  if (resp.status == 409) {
    setError("conversation profile conflict");
    return false;
  }
  if (resp.status != 200) {
    char msg[64];
    snprintf(msg, sizeof(msg), "chat HTTP %d", resp.status);
    setError(msg);
    return false;
  }
  // Parse JSON response, or the last done/error event if the server streamed SSE.
  std::string bodyStr((const char*)resp.body, resp.bodyLen);
  std::string json = bodyStr;
  if (bodyStr.find("data:") != std::string::npos) {
    std::string done = lastSseDoneJson(bodyStr);
    if (!done.empty()) json = done;
  }
  char reply[513] = {0};
  if (!extractJsonString(json.c_str(), json.size(), "reply", reply, sizeof(reply)) || !reply[0]) {
    char err[120] = {0};
    if (extractJsonString(json.c_str(), json.size(), "error", err, sizeof(err)) && err[0]) {
      setError(err);
    } else if (extractJsonString(json.c_str(), json.size(), "detail", err, sizeof(err)) && err[0]) {
      setError(err);
    } else {
      setError("chat reply missing");
    }
    return false;
  }
  if (out) copyClip(out->reply, sizeof(out->reply), reply);
  applyChatMeta(json.c_str(), json.size(), out);
  if (out) {
    copyClip(out->model, sizeof(out->model), model_.selected);
    copyClip(out->provider, sizeof(out->provider), model_.provider);
    copyClip(out->host, sizeof(out->host), model_.host);
    copyClip(out->conversationId, sizeof(out->conversationId), cfg_.conversationId);
  }
  return true;
}

bool LanSession::askPtt(const uint8_t* wav, size_t len, LanChatResult* out) {
  if (out) *out = LanChatResult{};
  if (!wav || len < 44 || len > kPocketMaxWavBytes) {
    setError("PTT WAV size invalid");
    return false;
  }
  const size_t cap = len + 512;
  char* body = new char[cap];
  if (!body) {
    setError("out of memory for PTT upload");
    return false;
  }
  const size_t bodyLen = buildSttMultipart(wav, len, body, cap);
  if (!bodyLen) {
    delete[] body;
    setError("multipart payload too large");
    return false;
  }
  char ctype[96];
  snprintf(ctype, sizeof(ctype), "multipart/form-data; boundary=%s", sttBoundary());
  HttpRequest req;
  copyClip(req.path, sizeof(req.path), "/api/stt");
  req.method = "POST";
  req.contentType = ctype;
  req.body = (const uint8_t*)body;
  req.bodyLen = bodyLen;
  HttpResponse resp;
  const bool sent = requestJson(req, resp);
  delete[] body;
  if (!sent) return false;
  if (resp.status == 413) {
    setError("STT audio too large");
    return false;
  }
  if (resp.status != 200) {
    char msg[64];
    snprintf(msg, sizeof(msg), "STT HTTP %d", resp.status);
    setError(msg);
    return false;
  }
  std::string json((const char*)resp.body, resp.bodyLen);
  char text[241] = {0};
  if (!extractJsonString(json.c_str(), json.size(), "text", text, sizeof(text)) || !text[0]) {
    setError("STT transcript missing");
    return false;
  }
  copyClip(lastTranscript_, sizeof(lastTranscript_), text);
  LanChatResult chat;
  const bool ok = askText(text, &chat);
  if (!ok) return false;
  if (out) {
    *out = chat;
    copyClip(out->transcript, sizeof(out->transcript), text);
    out->fromStt = true;
  }
  return true;
}

bool LanSession::speakFetch(const char* text, const uint8_t** wavOut, size_t* wavLen) {
  if (wavOut) *wavOut = nullptr;
  if (wavLen) *wavLen = 0;
  if (!text || !text[0] || !wavOut) {
    setError("speak arguments invalid");
    return false;
  }
  char body[1024];
  if (!buildSpeakJson(text, body, sizeof(body))) {
    setError("speak payload too long");
    return false;
  }
  HttpRequest req;
  copyClip(req.path, sizeof(req.path), "/api/speak");
  req.method = "POST";
  req.contentType = "application/json";
  req.body = (const uint8_t*)body;
  req.bodyLen = strlen(body);
  HttpResponse resp;
  if (!requestJson(req, resp)) return false;
  if (resp.status != 200) {
    char msg[64];
    snprintf(msg, sizeof(msg), "speak HTTP %d", resp.status);
    setError(msg);
    return false;
  }
  if (resp.bodyLen < 44 || memcmp(resp.body, "RIFF", 4) != 0 || memcmp(resp.body + 8, "WAVE", 4) != 0) {
    setError("speak response is not WAV");
    return false;
  }
  *wavOut = resp.body;
  if (wavLen) *wavLen = resp.bodyLen;
  return true;
}

bool LanSession::speak(const char* text, uint8_t* wavOut, size_t wavCap, size_t* wavLen) {
  if (wavLen) *wavLen = 0;
  if (!wavOut || wavCap < 44) {
    setError("speak arguments invalid");
    return false;
  }
  const uint8_t* src = nullptr;
  size_t srcLen = 0;
  if (!speakFetch(text, &src, &srcLen)) return false;
  if (srcLen > wavCap) {
    setError("speak WAV exceeds buffer");
    return false;
  }
  memcpy(wavOut, src, srcLen);
  if (wavLen) *wavLen = srcLen;
  return true;
}

bool LanSession::handoffCode(char* out, size_t cap) const {
  if (!out || cap == 0) return false;
  copyClip(out, cap, cfg_.conversationId);
  return cfg_.conversationId[0] != 0;
}

bool LanSession::joinConversation(const char* code) {
  if (!code || !code[0] || strlen(code) > 39) {
    setError("conversation code invalid");
    return false;
  }
  char path[160];
  snprintf(path, sizeof(path), "/api/conversation/%s?profile_id=%s", code, urlEncode(cfg_.profileId).c_str());
  HttpRequest req;
  copyClip(req.path, sizeof(req.path), path);
  req.method = "GET";
  HttpResponse resp;
  if (!requestJson(req, resp)) return false;
  if (resp.status == 404) {
    setError("conversation not found");
    return false;
  }
  if (resp.status == 409) {
    setError("conversation belongs to another profile");
    return false;
  }
  if (resp.status != 200) {
    char msg[64];
    snprintf(msg, sizeof(msg), "join HTTP %d", resp.status);
    setError(msg);
    return false;
  }
  std::string json((const char*)resp.body, resp.bodyLen);
  char pid[32] = {0};
  if (extractJsonString(json.c_str(), json.size(), "profile_id", pid, sizeof(pid)) && pid[0] &&
      strcmp(pid, cfg_.profileId) != 0) {
    setError("conversation profile mismatch");
    return false;
  }
  setConversationId(code);
  return true;
}
