/**
 * Local camera presence + gaze — privacy-first (v1.1.7)
 *
 * iOS note: track.enabled=false does NOT release the camera — the system
 * "Camera Recording" indicator stays on. Pause / hide / disable must call
 * MediaStreamTrack.stop() and clear the video element.
 *
 * Audit: no recording, no disk writes, no network upload of frames.
 * Single reusable canvas; ImageData discarded each sample.
 */
(function (global) {
  class PresenceTracker {
    constructor({ video, onPresence, onGaze, onStatus, onStats }) {
      this.video = video;
      this.onPresence = onPresence || (() => {});
      this.onGaze = onGaze || (() => {});
      this.onStatus = onStatus || (() => {});
      this.onStats = onStats || (() => {});
      this.stream = null;
      /** User intent: camera feature allowed for this session */
      this.enabled = false;
      /** Hardware released while intent may still be enabled (hidden / mic priority) */
      this.paused = false;
      this.present = false;
      this.gazeTracking = true;
      this.powerSave = false;
      this._absentSince = performance.now();
      this._canvas = document.createElement("canvas");
      this._ctx = this._canvas.getContext("2d", { willReadFrequently: true });
      this._timer = 0;
      this._sampleCount = 0;
      this._lastSampleAt = 0;
      this._hz = 0;
      this._startedAt = 0;
      this._bytesEstimate = 0;
      this._storageWrites = 0;
      this._visHandler = null;
      this._releaseReason = "";
    }

    _intervalMs() {
      if (this.paused || !this.hasLiveVideo()) return 5000;
      if (this.powerSave) return this.gazeTracking && this.present ? 500 : 2000;
      if (this.gazeTracking && this.present) return 200;
      return 1000;
    }

    /** True if any video track is still live (iOS indicator would show). */
    hasLiveVideo() {
      if (!this.stream) return false;
      return this.stream.getVideoTracks().some((t) => t.readyState === "live");
    }

    trackStates() {
      if (!this.stream) return [];
      return this.stream.getTracks().map((t) => ({
        kind: t.kind,
        id: t.id,
        label: t.label,
        readyState: t.readyState,
        enabled: t.enabled,
        muted: t.muted,
      }));
    }

    /**
     * Hard-release every track. Required for iOS camera indicator to clear.
     * Does not change `enabled` (user intent) unless caller also sets it.
     */
    releaseHardware(reason) {
      clearTimeout(this._timer);
      this._releaseReason = reason || "release";
      const tracks = this.stream ? this.stream.getTracks() : [];
      for (const t of tracks) {
        try {
          t.stop();
        } catch {}
      }
      if (this.stream) {
        try {
          this.stream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {}
          });
        } catch {}
      }
      this.stream = null;
      if (this.video) {
        try {
          this.video.pause();
        } catch {}
        this.video.srcObject = null;
        try {
          this.video.removeAttribute("src");
          this.video.load();
        } catch {}
      }
      try {
        this._ctx.clearRect(0, 0, this._canvas.width, this._canvas.height);
      } catch {}
      this._emitStats();
      return tracks.length;
    }

    async start() {
      // Re-acquire if we only paused (hardware released)
      if (this.stream && this.hasLiveVideo()) {
        this.enabled = true;
        this.paused = false;
        this._bindVisibility();
        this._schedule();
        this._emitStats();
        return true;
      }
      // Ensure no zombie tracks before a new getUserMedia
      this.releaseHardware("before_start");
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 320 },
            height: { ideal: 240 },
            frameRate: { ideal: 8, max: 12 },
          },
          audio: false, // never request mic with camera
        });
        // Defensive: stop any unexpected audio tracks
        this.stream.getAudioTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
        this.video.srcObject = this.stream;
        this.video.muted = true;
        this.video.playsInline = true;
        await this.video.play().catch(() => {});
        this.enabled = true;
        this.paused = false;
        this._startedAt = performance.now();
        this._sampleCount = 0;
        this._bytesEstimate = 0;
        this._releaseReason = "";
        this.onStatus("Camera on (local preview — not recording to disk)");
        this._bindVisibility();
        this._schedule();
        this._emitStats();
        return true;
      } catch (e) {
        this.onStatus("Camera permission denied or unavailable");
        this.enabled = false;
        this.paused = false;
        this.releaseHardware("start_failed");
        return false;
      }
    }

    /** User turned camera off — clear intent and hardware. */
    stop() {
      this.enabled = false;
      this.paused = false;
      this._unbindVisibility();
      clearTimeout(this._timer);
      this.releaseHardware("user_off");
      if (this.present) {
        this.present = false;
        this.onPresence(false, { reason: "camera_off" });
      }
      this.onStatus("Camera off (hardware released)");
      this._emitStats();
    }

    /**
     * Release hardware but keep enabled=true so resume() can re-acquire.
     * Used for tab hidden and mic-priority (Local STT / Classic).
     */
    pause(reason) {
      if (!this.enabled && !this.hasLiveVideo()) return;
      this.paused = true;
      clearTimeout(this._timer);
      const n = this.releaseHardware(reason || "paused");
      this.onStatus(
        "Camera hardware released (" +
          (reason || "paused") +
          ") — tracks stopped: " +
          n +
          " (not merely muted)"
      );
      this._emitStats();
    }

    async resume() {
      if (!this.enabled) return false;
      if (this.hasLiveVideo() && !this.paused) {
        this._schedule();
        return true;
      }
      this.paused = false;
      const ok = await this.start();
      if (ok) this.onStatus("Camera resumed (local only)");
      return ok;
    }

    setPowerSave(on) {
      this.powerSave = !!on;
    }

    stats() {
      const live = this.hasLiveVideo();
      const elapsed = Math.max(0.001, (performance.now() - (this._startedAt || performance.now())) / 1000);
      return {
        enabled: this.enabled,
        paused: this.paused,
        present: this.present,
        gazeTracking: this.gazeTracking,
        powerSave: this.powerSave,
        /** Hardware currently held — iOS indicator should match this */
        liveCapture: live,
        hardwareHeld: live,
        trackStates: this.trackStates(),
        releaseReason: this._releaseReason || "",
        sampleHz: live ? this._hz : 0,
        samples: this._sampleCount,
        ephemeralBytesProcessed: this._bytesEstimate,
        persistentStorageWrites: this._storageWrites,
        /** Disk/persistent recording of video — always false in Pocket */
        recording: false,
        recordingToDisk: false,
        networkUpload: false,
        note:
          "liveCapture=true means OS camera indicator may show. " +
          "recording/recordingToDisk always false — preview frames are ephemeral only.",
        uptimeSec: Math.round(elapsed),
      };
    }

    _emitStats() {
      this.onStats(this.stats());
    }

    _bindVisibility() {
      if (this._visHandler) return;
      this._visHandler = () => {
        if (document.visibilityState === "hidden") {
          // Full release — enabled=false mute is not enough on iOS
          if (this.enabled || this.hasLiveVideo()) this.pause("tab_hidden");
        } else if (this.enabled && this.paused) {
          this.resume();
        }
      };
      document.addEventListener("visibilitychange", this._visHandler);
      window.addEventListener("pagehide", () => {
        if (this.enabled || this.hasLiveVideo()) this.pause("pagehide");
      });
    }

    _unbindVisibility() {
      if (!this._visHandler) return;
      document.removeEventListener("visibilitychange", this._visHandler);
      this._visHandler = null;
    }

    _schedule() {
      clearTimeout(this._timer);
      if (!this.enabled || this.paused || !this.hasLiveVideo()) return;
      const ms = this._intervalMs();
      this._timer = setTimeout(() => this._sample(), ms);
    }

    _sample() {
      if (!this.enabled || this.paused || !this.hasLiveVideo()) return;
      if (document.visibilityState === "hidden") {
        this.pause("tab_hidden");
        return;
      }
      const v = this.video;
      if (v && v.readyState >= 2) {
        const w = 64;
        const h = 48;
        if (this._canvas.width !== w) this._canvas.width = w;
        if (this._canvas.height !== h) this._canvas.height = h;
        this._ctx.drawImage(v, 0, 0, w, h);
        const img = this._ctx.getImageData(0, 0, w, h).data;
        this._bytesEstimate += img.length;
        this._sampleCount++;
        const now = performance.now();
        if (this._lastSampleAt) {
          const dt = (now - this._lastSampleAt) / 1000;
          if (dt > 0) this._hz = Math.round((1 / dt) * 10) / 10;
        }
        this._lastSampleAt = now;

        let sum = 0,
          sx = 0,
          sy = 0,
          bright = 0,
          skin = 0;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            const r = img[i],
              g = img[i + 1],
              b = img[i + 2];
            const l = r * 0.3 + g * 0.59 + b * 0.11;
            bright += l;
            const isSkin = r > 60 && g > 40 && b > 30 && r > b && Math.abs(r - g) < 80;
            if (l > 90 || isSkin) {
              const wgt = l + (isSkin ? 40 : 0);
              sum += wgt;
              sx += x * wgt;
              sy += y * wgt;
              if (isSkin) skin++;
            }
          }
        }
        const avg = bright / (w * h);
        const nowPresent = avg > 28 && (sum > 0 || skin > 40);

        if (nowPresent !== this.present) {
          if (nowPresent) {
            const absentMs = now - this._absentSince;
            this.present = true;
            this.onPresence(true, { absentMs, avg });
          } else {
            this.present = false;
            this._absentSince = now;
            this.onPresence(false, { avg });
          }
        }

        if (nowPresent && this.gazeTracking && sum > 0) {
          const nx = sx / sum / w;
          const ny = sy / sum / h;
          this.onGaze((0.5 - nx) * 2, (ny - 0.45) * 1.8);
        }

        if (this._sampleCount % 8 === 0) this._emitStats();
      }
      this._schedule();
    }
  }

  global.KPCPresence = { PresenceTracker };
})(window);
