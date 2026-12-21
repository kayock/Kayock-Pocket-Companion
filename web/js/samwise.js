/* Pocket Samwise Bridge client.
 * Explicitly pairs this tab on Enable Samwise, unlocks browser audio on that
 * click, polls for Speak/Stop commands, reports browser playback events, and
 * disconnects on button click or pagehide. Never touches microphone or camera.
 */
(() => {
  "use strict";

  const POLL_MS = 1500;
  let paired = null; // { tabId, tabToken, label }
  let pollTimer = null;
  let polling = false;
  let lastPlayback = null;
  const playbackLog = [];

  function el(id) {
    return document.getElementById(id);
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
    const audioReady = !!(speechQueue() && speechQueue().isAudioReady && speechQueue().isAudioReady());
    if (enableBtn) {
      enableBtn.hidden = !!(paired && audioReady);
      enableBtn.disabled = false;
      enableBtn.textContent = "Enable Samwise";
    }
    if (disconnectBtn) disconnectBtn.hidden = !paired;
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

  function handleTabGone() {
    const wasPlayingReq = currentRequestId();
    paired = null;
    stopPolling();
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
    window.addEventListener("pagehide", () => {
      if (paired) disconnectTab({ beacon: true });
    });
    // Expose a small read-only debug/verification surface.
    window.KPC = window.KPC || {};
    window.KPC.samwise = {
      pair: pairTab,
      disconnect: disconnectTab,
      refreshStatus,
      state: () => ({
        paired: !!paired,
        tabId: paired ? paired.tabId : null,
        paired_label: paired ? paired.label : null,
        lastPlayback,
        playbackLog: playbackLog.slice(),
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
