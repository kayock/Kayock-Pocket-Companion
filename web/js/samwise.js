/* Pocket Samwise Bridge client.
 * Explicitly pairs this tab on Enable Samwise, unlocks browser audio on that
 * click, polls for Speak/Stop commands, reports browser playback events, and
 * disconnects on button click or pagehide. Speak/Stop and polling never touch
 * microphone or camera. Talk to Samwise captures only while the user holds the
 * Talk button, through the app's existing Portable STT path, and sends only the
 * reviewed final text to the short-lived transcript inbox.
 */
(() => {
  "use strict";

  const POLL_MS = 1500;
  let paired = null; // { tabId, tabToken, label }
  let pollTimer = null;
  let polling = false;
  let lastPlayback = null;
  const playbackLog = [];
  let talkCapturing = false;
  let talkStarting = false;
  let talkTranscribing = false;
  let talkSending = false;
  let talkPending = null; // { text, clientMessageId }
  let talkLastSent = null;
  let talkLastError = "";
  const talkLog = [];

  function el(id) {
    return document.getElementById(id);
  }

  function logTalk(event, detail) {
    talkLog.push(Object.assign({ event, at: Date.now() }, detail || {}));
    if (talkLog.length > 40) talkLog.shift();
  }

  function speechQueue() {
    const K = window.KPC || {};
    return K.speech || null;
  }

  function requestHeaders() {
    const K = window.KPC || {};
    let base = {};
    try {
      if (typeof K.headers === "function") base = K.headers() || {};
    } catch {}
    return Object.assign({ "Content-Type": "application/json" }, base);
  }

  function currentRequestId() {
    const q = speechQueue();
    if (!q) return null;
    if (q._currentItem && q._currentItem.samwiseRequestId) return q._currentItem.samwiseRequestId;
    return null;
  }

  function setStatus(state, text) {
    const statusEl = el("samwiseStatus");
    if (statusEl) {
      statusEl.dataset.state = state;
      statusEl.textContent = text;
    }
    const enableBtn = el("samwiseEnableBtn");
    const disconnectBtn = el("samwiseDisconnectBtn");
    const talkBtn = el("samwiseTalkBtn");
    const audioReady = !!(speechQueue() && speechQueue().isAudioReady && speechQueue().isAudioReady());
    if (enableBtn) {
      enableBtn.hidden = !!(paired && audioReady);
      enableBtn.disabled = false;
      enableBtn.textContent = "Enable Samwise";
    }
    if (disconnectBtn) disconnectBtn.hidden = !paired;
    if (talkBtn) {
      talkBtn.hidden = !paired;
      talkBtn.dataset.capturing = talkCapturing || talkStarting ? "1" : "0";
      talkBtn.textContent = talkTranscribing
        ? "Transcribing…"
        : talkCapturing || talkStarting
          ? "Release Talk"
          : "Talk to Samwise";
      talkBtn.disabled = !!talkPending || talkSending || talkTranscribing;
    }
    document.dispatchEvent(new CustomEvent("kpc-samwise-status", { detail: { paired: !!paired, state, text } }));
  }

  function describeState(state) {
    switch (state) {
      case "ready":
        return "Samwise: ready";
      case "playing":
        return "Samwise: playing";
      case "stopped":
        return "Samwise: stopped";
      case "blocked":
        return "Samwise: audio blocked — click Enable Samwise";
      case "unavailable":
        return "Samwise: unavailable";
      default:
        return "Samwise off";
    }
  }

  async function refreshStatus() {
    if (!paired) return null;
    try {
      const res = await fetch("/api/samwise/poll", {
        method: "POST",
        headers: requestHeaders(),
        body: JSON.stringify({
          tab_id: paired.tabId,
          tab_token: paired.tabToken,
          audio_ready: !!(speechQueue() && speechQueue().isAudioReady && speechQueue().isAudioReady()),
          audio_state: speechQueue() && speechQueue().audioState ? speechQueue().audioState() : "unknown",
          current_request_id: currentRequestId(),
          playing: !!(speechQueue() && speechQueue().isAudioReady && speechQueue().isAudioReady()),
        }),
      });
      if (res.status === 404 || res.status === 403) {
        handleTabGone();
        return null;
      }
      if (!res.ok) return null;
      const data = await res.json();
      if (!paired) return null;
      const state = (data.tab && data.tab.state) || data.state || "ready";
      setStatus(state, describeState(state));
      const commands = Array.isArray(data.commands) ? data.commands : [];
      for (const cmd of commands) await handleCommand(cmd);
      return data;
    } catch {
      return null;
    }
  }

  async function handleCommand(cmd) {
    if (!paired || !cmd) return;
    const q = speechQueue();
    if (cmd.type === "speak") {
      if (!q || typeof q.speakSamwise !== "function") {
        await postEvent(cmd.request_id, "failed", { reason: "speech_queue_unavailable" });
        return;
      }
      const ok = q.speakSamwise(cmd.request_id, cmd.text);
      if (!ok) await postEvent(cmd.request_id, "failed", { reason: "empty_or_invalid_text" });
    } else if (cmd.type === "stop") {
      if (q && typeof q.cancelSamwise === "function") {
        const cancelled = q.cancelSamwise(cmd.request_id);
        if (!cancelled) {
          // Request was already stopped before the tab saw it; nothing to play.
          await postEvent(cmd.request_id, "stopped", { reason: "stop_before_playback" });
        }
      }
    }
  }

  async function postEvent(requestId, event, detail) {
    if (!paired || !requestId) return;
    const rec = {
      tabId: paired.tabId,
      requestId,
      event,
      at: Date.now(),
      detail: detail || {},
    };
    lastPlayback = rec;
    playbackLog.push(rec);
    if (playbackLog.length > 40) playbackLog.shift();
    try {
      const res = await fetch("/api/samwise/event", {
        method: "POST",
        headers: requestHeaders(),
        body: JSON.stringify({
          tab_id: paired.tabId,
          tab_token: paired.tabToken,
          request_id: requestId,
          event,
          reason: (detail && detail.reason) || "",
        }),
      });
      if (res.status === 404 && paired && String(paired.tabId).length) {
        // A missing request is normal after a local/remote stop; a missing tab is not.
        try {
          const body = await res.json();
          const err = body && body.detail && body.detail.error;
          if (err === "tab_unavailable") handleTabGone();
        } catch {}
      }
    } catch {}
    const state = event === "playing" ? "playing" : event === "completed" ? "ready" : event === "stopped" ? "stopped" : "ready";
    if (paired) setStatus(state, describeState(state));
    refreshStatus();
  }

  // ------------------------------------------------------------------ Talk to Samwise
  function talkEls() {
    return {
      btn: el("samwiseTalkBtn"),
      review: el("samwiseTalkReview"),
      text: el("samwiseTalkText"),
      state: el("samwiseTalkState"),
      send: el("samwiseTalkSendBtn"),
      cancel: el("samwiseTalkCancelBtn"),
    };
  }

  function clearTalkReview() {
    const t = talkEls();
    if (t.review) t.review.hidden = true;
    if (t.text) t.text.textContent = "";
    if (t.state) t.state.textContent = "";
    if (t.send) t.send.disabled = false;
    if (t.cancel) {
      t.cancel.disabled = false;
      t.cancel.textContent = "Cancel";
    }
  }

  function resetTalkButton() {
    const t = talkEls();
    if (t.btn) {
      t.btn.dataset.capturing = "0";
      t.btn.textContent = "Talk to Samwise";
      t.btn.disabled = !!talkPending || talkSending;
    }
  }

  function clearTalkState() {
    talkCapturing = false;
    talkStarting = false;
    talkTranscribing = false;
    talkSending = false;
    talkPending = null;
    talkLastError = "";
    const K = window.KPC || {};
    if (typeof K.cancelSamwiseTalk === "function") {
      try {
        K.cancelSamwiseTalk();
      } catch {}
    }
    clearTalkReview();
    resetTalkButton();
  }

  function makeClientMessageId() {
    return "talk_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
  }

  function showTalkReview(text) {
    talkPending = { text, clientMessageId: makeClientMessageId() };
    const t = talkEls();
    if (t.text) t.text.textContent = text;
    if (t.state) t.state.textContent = "Transcript ready. Send it to Samwise or cancel.";
    if (t.review) t.review.hidden = false;
    if (t.send) t.send.disabled = false;
    if (t.cancel) {
      t.cancel.disabled = false;
      t.cancel.textContent = "Cancel";
    }
    if (t.btn) t.btn.disabled = true;
    logTalk("review_ready", { chars: text.length });
  }

  function onTalkFinal(text) {
    talkCapturing = false;
    talkStarting = false;
    talkLastError = "";
    const clean = String(text || "").trim();
    resetTalkButton();
    if (!clean) {
      const t = talkEls();
      if (t.review) t.review.hidden = true;
      if (t.state) t.state.textContent = "";
      if (paired) setStatus("ready", "Samwise: ready");
      return;
    }
    showTalkReview(clean);
  }

  function onTalkError(err) {
    talkCapturing = false;
    talkStarting = false;
    const msg = String((err && err.message) || err || "unknown error");
    talkLastError = msg;
    resetTalkButton();
    const t = talkEls();
    if (t.text) t.text.textContent = "";
    if (t.state) t.state.textContent = "Talk failed: " + msg;
    if (t.review) t.review.hidden = false;
    if (t.send) t.send.disabled = true;
    if (t.cancel) {
      t.cancel.disabled = false;
      t.cancel.textContent = "Close";
    }
    logTalk("error", {});
  }

  async function startTalk(ev) {
    if (ev) {
      ev.preventDefault();
      ev.stopPropagation();
    }
    if (!paired || talkCapturing || talkStarting || talkTranscribing || talkSending || talkPending) return;
    const K = window.KPC || {};
    const t = talkEls();
    if (typeof K.startSamwiseTalk !== "function") {
      if (t.text) t.text.textContent = "";
      if (t.state) t.state.textContent = "Talk to Samwise is unavailable in this build.";
      if (t.review) t.review.hidden = false;
      if (t.send) t.send.disabled = true;
      if (t.cancel) {
        t.cancel.disabled = false;
        t.cancel.textContent = "Close";
      }
      return;
    }
    talkLastError = "";
    talkStarting = true;
    logTalk("hold_start", {});
    if (t.btn) {
      t.btn.dataset.capturing = "1";
      t.btn.textContent = "Release Talk";
      if (ev && ev.pointerId != null && typeof t.btn.setPointerCapture === "function") {
        try {
          t.btn.setPointerCapture(ev.pointerId);
        } catch {}
      }
    }
    try {
      const ok = await K.startSamwiseTalk({
        onFinal: onTalkFinal,
        onError: onTalkError,
        onCancel: () => {
          talkCapturing = false;
          talkStarting = false;
          resetTalkButton();
        },
      });
      if (!ok) {
        talkStarting = false;
        talkCapturing = false;
        resetTalkButton();
        if (t.text) t.text.textContent = "";
        if (t.state) t.state.textContent = "Microphone or Local STT is not available.";
        if (t.review) t.review.hidden = false;
        if (t.send) t.send.disabled = true;
        if (t.cancel) {
          t.cancel.disabled = false;
          t.cancel.textContent = "Close";
        }
        return;
      }
      if (!talkStarting) {
        // Released before microphone startup completed; stop at once.
        talkCapturing = true;
        await stopTalk();
        return;
      }
      talkCapturing = true;
      talkStarting = false;
      if (t.btn) t.btn.dataset.capturing = "1";
    } catch (e) {
      talkStarting = false;
      talkCapturing = false;
      onTalkError(e);
    }
  }

  async function stopTalk(ev) {
    if (ev) {
      try {
        ev.preventDefault();
      } catch {}
    }
    if (talkStarting && !talkCapturing) {
      talkStarting = false;
      return;
    }
    if (!talkCapturing) return;
    talkCapturing = false;
    talkStarting = false;
    talkTranscribing = true;
    logTalk("hold_release", {});
    const t = talkEls();
    const K = window.KPC || {};
    if (t.btn) {
      t.btn.dataset.capturing = "0";
      t.btn.textContent = "Transcribing…";
      t.btn.disabled = true;
    }
    if (t.state) t.state.textContent = "Transcribing…";
    if (t.review) t.review.hidden = true;
    try {
      const text = typeof K.stopSamwiseTalk === "function" ? await K.stopSamwiseTalk() : "";
      if (!talkPending) {
        const clean = String(text || "").trim();
        if (clean) {
          onTalkFinal(clean);
        } else if (!talkCapturing && !talkLastError) {
          resetTalkButton();
          if (t.review) t.review.hidden = true;
          if (paired) setStatus("ready", "Samwise: ready");
        }
      }
    } catch (e) {
      onTalkError(e);
    } finally {
      talkTranscribing = false;
      talkLastError = "";
      if (!talkPending) resetTalkButton();
    }
  }

  function cancelTalkCapture(ev) {
    if (ev) {
      try {
        ev.preventDefault();
      } catch {}
    }
    const wasActive = talkCapturing || talkStarting;
    talkCapturing = false;
    talkStarting = false;
    talkTranscribing = false;
    const K = window.KPC || {};
    if (wasActive && typeof K.cancelSamwiseTalk === "function") {
      try {
        K.cancelSamwiseTalk();
      } catch {}
    }
    resetTalkButton();
    if (wasActive) {
      logTalk("capture_cancelled", {});
      if (paired) setStatus("ready", "Samwise: ready");
    }
  }

  function cancelTalkReview() {
    talkPending = null;
    talkSending = false;
    talkLastError = "";
    logTalk("review_cancelled", {});
    clearTalkReview();
    resetTalkButton();
    if (paired) setStatus("ready", "Samwise: ready");
  }

  async function sendTalkReview() {
    if (!paired || !talkPending || talkSending) return { ok: false, error: "not_ready" };
    talkSending = true;
    const t = talkEls();
    const pendingAtSend = talkPending;
    if (t.send) t.send.disabled = true;
    if (t.cancel) t.cancel.disabled = true;
    if (t.state) t.state.textContent = "Sending to Samwise…";
    try {
      const res = await fetch("/api/samwise/transcript", {
        method: "POST",
        headers: requestHeaders(),
        body: JSON.stringify({
          tab_id: paired.tabId,
          tab_token: paired.tabToken,
          text: pendingAtSend.text,
          client_message_id: pendingAtSend.clientMessageId,
        }),
      });
      if (res.status === 404 || res.status === 403) {
        handleTabGone();
        return { ok: false, error: "tab_unavailable" };
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = data && data.detail
          ? typeof data.detail === "string"
            ? data.detail
            : data.detail.message || data.detail.error
          : "";
        throw new Error(detail || "HTTP " + res.status);
      }
      talkLastSent = {
        messageId: data.message_id || null,
        duplicate: !!data.duplicate,
        at: Date.now(),
        textChars: pendingAtSend.text.length,
      };
      logTalk("sent", { messageId: talkLastSent.messageId, duplicate: talkLastSent.duplicate });
      talkSending = false;
      talkPending = null;
      clearTalkReview();
      resetTalkButton();
      if (paired) setStatus("ready", "Samwise: transcript sent");
      return { ok: true, message_id: talkLastSent.messageId, duplicate: talkLastSent.duplicate };
    } catch (e) {
      talkSending = false;
      const msg = String((e && e.message) || e || "send failed");
      if (t.send) t.send.disabled = false;
      if (t.cancel) t.cancel.disabled = false;
      if (t.state) t.state.textContent = "Send failed — retry or cancel: " + msg;
      logTalk("send_failed", {});
      return { ok: false, error: msg };
    }
  }

  function handleTabGone() {
    const wasPlayingReq = currentRequestId();
    paired = null;
    stopPolling();
    clearTalkState();
    const q = speechQueue();
    if (wasPlayingReq && q && typeof q.cancelSamwise === "function") q.cancelSamwise(wasPlayingReq);
    setStatus("off", "Samwise off");
  }

  async function pairTab() {
    const speech = speechQueue();
    if (!speech || typeof speech.unlockAudio !== "function") {
      setStatus("blocked", "Samwise: voice not ready");
      return { ok: false, error: "speech_queue_unavailable" };
    }
    // Must run directly from the user's Enable Samwise click so browser audio unlocks.
    let audioState = "unknown";
    try {
      audioState = await speech.unlockAudio();
    } catch {
      audioState = "blocked";
    }
    const audioReady = !!(speech.isAudioReady && speech.isAudioReady());
    if (paired) {
      // Already paired: unlock again and refresh the existing pairing.
      await refreshStatus();
      setStatus(audioReady ? "ready" : "blocked", describeState(audioReady ? "ready" : "blocked"));
      return { ok: audioReady, already_paired: true, audio_state: audioState };
    }
    const label = "Station Pocket Ultra";
    let data = null;
    try {
      const res = await fetch("/api/samwise/pair", {
        method: "POST",
        headers: requestHeaders(),
        body: JSON.stringify({ label, audio_ready: audioReady, audio_state: audioState }),
      });
      if (!res.ok) throw new Error("pair " + res.status);
      data = await res.json();
    } catch (e) {
      setStatus("off", "Samwise off (pair failed)");
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
    if (!data || !data.tab_id || !data.tab_token) {
      setStatus("off", "Samwise off (pair failed)");
      return { ok: false, error: "invalid_pair_response" };
    }
    paired = { tabId: data.tab_id, tabToken: data.tab_token, label: data.tab && data.tab.label ? data.tab.label : label };
    if (speech && typeof speech.unlockAudio === "function") {
      speech.onSamwiseEvent = (event, requestId, detail) => {
        postEvent(requestId, event, detail);
      };
    }
    const state = audioReady ? (data.state === "blocked" ? "blocked" : "ready") : "blocked";
    setStatus(state, describeState(state));
    startPolling();
    return { ok: true, tab_id: paired.tabId, tab_token: paired.tabToken, audio_state: audioState, state };
  }

  async function disconnectTab(opts) {
    const wasPaired = paired;
    const curReq = currentRequestId();
    paired = null;
    stopPolling();
    clearTalkState();
    const speech = speechQueue();
    if (speech) {
      speech.onSamwiseEvent = null;
      if (curReq && typeof speech.cancelSamwise === "function") speech.cancelSamwise(curReq);
    }
    if (wasPaired) {
      if (opts && opts.beacon && typeof navigator.sendBeacon === "function") {
        try {
          const blob = new Blob(
            [JSON.stringify({ tab_id: wasPaired.tabId, tab_token: wasPaired.tabToken })],
            { type: "application/json" }
          );
          navigator.sendBeacon("/api/samwise/disconnect", blob);
        } catch {}
      } else {
        try {
          await fetch("/api/samwise/disconnect", {
            method: "POST",
            headers: requestHeaders(),
            keepalive: true,
            body: JSON.stringify({ tab_id: wasPaired.tabId, tab_token: wasPaired.tabToken }),
          });
        } catch {}
      }
    }
    setStatus("off", "Samwise off");
    return { ok: true, disconnected: !!wasPaired };
  }

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(() => {
      if (polling || !paired) return;
      polling = true;
      refreshStatus().finally(() => {
        polling = false;
      });
    }, POLL_MS);
  }

  function stopPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  }

  function init() {
    const enableBtn = el("samwiseEnableBtn");
    const disconnectBtn = el("samwiseDisconnectBtn");
    const talkBtn = el("samwiseTalkBtn");
    const sendBtn = el("samwiseTalkSendBtn");
    const cancelBtn = el("samwiseTalkCancelBtn");
    if (enableBtn) {
      enableBtn.addEventListener("click", () => {
        pairTab();
      });
    }
    if (disconnectBtn) {
      disconnectBtn.addEventListener("click", () => {
        disconnectTab();
      });
    }
    if (talkBtn) {
      talkBtn.addEventListener("pointerdown", (ev) => {
        if (ev.button != null && ev.button !== 0) return;
        startTalk(ev);
      });
      talkBtn.addEventListener("pointerup", (ev) => {
        stopTalk(ev);
      });
      talkBtn.addEventListener("pointercancel", (ev) => {
        cancelTalkCapture(ev);
      });
      // Avoid a synthetic click after a hold from doing anything extra.
      talkBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
      });
    }
    window.addEventListener("pointerup", (ev) => {
      if (talkCapturing || talkStarting) stopTalk(ev);
    });
    window.addEventListener("blur", () => {
      if (talkCapturing || talkStarting) cancelTalkCapture();
    });
    if (sendBtn) {
      sendBtn.addEventListener("click", () => {
        sendTalkReview();
      });
    }
    if (cancelBtn) {
      cancelBtn.addEventListener("click", () => {
        if (talkSending) return;
        cancelTalkReview();
      });
    }
    window.addEventListener("pagehide", () => {
      clearTalkState();
      if (paired) disconnectTab({ beacon: true });
    });
    // Expose a small read-only debug/verification surface.
    window.KPC = window.KPC || {};
    window.KPC.samwise = {
      pair: pairTab,
      disconnect: disconnectTab,
      refreshStatus,
      sendTranscript: sendTalkReview,
      cancelTranscript: cancelTalkReview,
      talk: {
        start: startTalk,
        stop: stopTalk,
        cancel: cancelTalkCapture,
      },
      state: () => ({
        paired: !!paired,
        tabId: paired ? paired.tabId : null,
        paired_label: paired ? paired.label : null,
        lastPlayback,
        playbackLog: playbackLog.slice(),
        talk: {
          capturing: talkCapturing,
          starting: talkStarting,
          transcribing: talkTranscribing,
          sending: talkSending,
          pending: talkPending ? { text: talkPending.text, clientMessageId: talkPending.clientMessageId } : null,
          lastSent: talkLastSent,
          log: talkLog.slice(),
        },
      }),
    };
    setStatus("off", "Samwise off");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
