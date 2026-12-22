"""v1.1.5 speech intelligence — vocabulary corrections + latency helpers."""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_vocab_corrects_kalk_and_samwise():
    from server.vocab import correct_transcript

    r = correct_transcript("Kalk Voice Recognition Check")
    assert r["original_text"] == "Kalk Voice Recognition Check"
    assert r["text"] == "Kayock Voice Recognition Check"
    assert r["corrected"] is True

    r2 = correct_transcript("Hey Sam Wise, call Free Buff and O llama")
    assert "Samwise" in r2["text"]
    assert "Freebuff" in r2["text"]
    assert "Ollama" in r2["text"]
    assert r2["original_text"] != r2["text"]


def test_vocab_preserves_unrelated_meaning():
    from server.vocab import correct_transcript

    s = "Please open the weather app for tomorrow"
    r = correct_transcript(s)
    assert r["text"] == s
    assert r["corrected"] is False


def test_trim_messages_for_latency():
    from server.providers import trim_messages_for_latency

    msgs = [{"role": "system", "content": "sys"}]
    for i in range(20):
        msgs.append({"role": "user" if i % 2 == 0 else "assistant", "content": f"msg-{i}-" + ("x" * 600)})
    out = trim_messages_for_latency(msgs, max_history=8, max_chars=480)
    assert out[0]["role"] == "system"
    assert len(out) == 9  # system + 8
    # Older turns are trimmed; the newest turn is preserved intact.
    assert all(len(m["content"]) <= 480 for m in out[1:-1])
    assert out[-1]["content"] == msgs[-1]["content"]


def test_client_assets_include_vocab():
    html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    assert "kayock-vocab.js" in html
    assert "v=2." in html
    voice = (ROOT / "web" / "js" / "voice.js").read_text(encoding="utf-8")
    assert "applyVocab" in voice
    assert "original_text" in voice
    app = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    assert "flushSpeakable" in app


def test_version_115_or_later():
    from server import __version__

    assert __version__ >= "1.1.5"
