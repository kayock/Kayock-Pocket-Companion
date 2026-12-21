/**
 * Conversational pipeline timing — identify bottlenecks (v1.1.2).
 */
(function (global) {
  class PipelineTimer {
    constructor() {
      this.reset();
      this.history = [];
    }

    reset() {
      this.marks = {};
      this.turnId = null;
    }

    startTurn(id) {
      this.reset();
      this.turnId = id || String(Date.now());
      this.mark("turn_start");
      return this.turnId;
    }

    mark(name) {
      if (this.marks[name] == null) this.marks[name] = performance.now();
      return this.marks[name];
    }

    /** ms since turn_start, or null */
    since(name) {
      if (this.marks[name] == null || this.marks.turn_start == null) return null;
      return Math.round(this.marks[name] - this.marks.turn_start);
    }

    span(from, to) {
      if (this.marks[from] == null || this.marks[to] == null) return null;
      return Math.round(this.marks[to] - this.marks[from]);
    }

    snapshot() {
      const order = [
        "turn_start",
        "mic_activate",
        "first_audio",
        "interim",
        "final",
        "llm_request",
        "llm_first_token",
        "tts_request",
        "tts_audio_ready",
        "first_audible",
      ];
      const marks = {};
      for (const k of order) {
        if (this.marks[k] != null) marks[k] = this.since(k);
      }
      const bottlenecks = [];
      const pairs = [
        ["mic_activate", "first_audio", "mic→energy"],
        ["first_audio", "final", "energy→final"],
        ["final", "llm_first_token", "final→LLM"],
        ["llm_first_token", "tts_request", "LLM→TTS enqueue"],
        ["tts_request", "tts_audio_ready", "TTS synthesize"],
        ["tts_audio_ready", "first_audible", "decode→play"],
        ["final", "first_audible", "TOTAL after speech"],
      ];
      for (const [a, b, label] of pairs) {
        const ms = this.span(a, b);
        if (ms != null) bottlenecks.push({ label, ms });
      }
      bottlenecks.sort((x, y) => y.ms - x.ms);
      return {
        turnId: this.turnId,
        marks,
        bottlenecks,
        // Measured separately: first text (LLM token) and first audio (audible).
        time_to_first_text_ms: this.span("final", "llm_first_token"),
        time_to_first_audio_ms: this.span("final", "first_audible"),
        total_after_final_ms: this.span("final", "first_audible"),
      };
    }

    finish() {
      const snap = this.snapshot();
      this.history.unshift(snap);
      if (this.history.length > 8) this.history.pop();
      return snap;
    }
  }

  global.KPCLatency = { PipelineTimer };
})(window);
