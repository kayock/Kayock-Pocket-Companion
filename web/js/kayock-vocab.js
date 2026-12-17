/**
 * Shared Kayock vocabulary corrections (client-side Classic Web Speech).
 * Mirrors sdk/python/kayock_voice_sdk/vocabulary.json — keep in sync.
 */
(function (global) {
  "use strict";

  const TERMS = [
    "Samwise",
    "Kayock",
    "Aurora",
    "Freebuff",
    "Codex",
    "Cursor",
    "Ollama",
    "Pocket",
    "Phantom",
    "ALS",
    "LocalForge",
    "Black Arena",
    "Father Fox",
    "Kokoro",
    "Onyx",
    "ChatGPT",
  ];

  const CORRECTIONS = [
    [/\bKalk\b/gi, "Kayock"],
    [/\bKayok\b/gi, "Kayock"],
    [/\bCayock\b/gi, "Kayock"],
    [/\bKay\s+ock\b/gi, "Kayock"],
    [/\bSam\s+Wise\b/gi, "Samwise"],
    [/\bSam\s+Ways\b/gi, "Samwise"],
    [/\bSamways\b/gi, "Samwise"],
    [/\bSome\s+Wise\b/gi, "Samwise"],
    [/\bSand\s+Wise\b/gi, "Samwise"],
    [/\bSamwise\s+Chachi\b/gi, "Samwise ChatGPT"],
    [/\bSam\s+Wise\s+Chachi\b/gi, "Samwise ChatGPT"],
    [/\bChat\s*GPT\b/gi, "ChatGPT"],
    [/\bFree\s+Buff\b/gi, "Freebuff"],
    [/\bO\s+llama\b/gi, "Ollama"],
    [/\bOh\s+llama\b/gi, "Ollama"],
    [/\bOlama\b/gi, "Ollama"],
    [/\bCode\s+Ex\b/gi, "Codex"],
    [/\bLocal\s+Forge\b/gi, "LocalForge"],
    [/\bFather\s+Fox\b/gi, "Father Fox"],
    [/\bBlack\s+Arena\b/gi, "Black Arena"],
    [/\bhey\s+pocket\b/gi, "Hey Pocket"],
    [/\bhey\s+samwise\b/gi, "Hey Samwise"],
  ];

  function correctTranscript(text) {
    const original = text || "";
    let out = original;
    const applied = [];
    for (const [pattern, replace] of CORRECTIONS) {
      const next = out.replace(pattern, replace);
      if (next !== out) {
        applied.push({ pattern: String(pattern), replace });
        out = next;
      }
    }
    const corrected = out.replace(/\s+/g, " ").trim();
    return {
      original_text: original,
      text: corrected,
      corrected: corrected !== original.replace(/\s+/g, " ").trim(),
      corrections: applied,
    };
  }

  function applyGrammarHints(recognition) {
    try {
      const SpeechGrammarList = global.SpeechGrammarList || global.webkitSpeechGrammarList;
      if (!SpeechGrammarList || !recognition) return false;
      const list = new SpeechGrammarList();
      const words = TERMS.map((t) => t.replace(/"/g, "")).join(" | ");
      list.addFromString("#JSGF V1.0; grammar kayock; public <term> = " + words + " ;", 1);
      recognition.grammars = list;
      return true;
    } catch {
      return false;
    }
  }

  global.KayockVocab = {
    TERMS,
    CORRECTIONS,
    correctTranscript,
    applyGrammarHints,
    version: 1,
  };
})(typeof window !== "undefined" ? window : globalThis);
