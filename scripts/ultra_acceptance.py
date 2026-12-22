#!/usr/bin/env python3
"""Pocket Companion LOOI Ultra acceptance probe (API-level; no physical device).

Usage:
  python3 scripts/ultra_acceptance.py --base http://127.0.0.1:7574
  python3 scripts/ultra_acceptance.py --base https://10.0.0.202:7475 --insecure --vision --stt
Optional real checks: --vision sends a generated label image (Portable vision, slow),
--stt runs a real mic-style WAV via TTS through /api/stt. Results print PASS/FAIL/SKIP.
"""
from __future__ import annotations

import argparse
import io
import json
import sys
import time
import uuid

import httpx


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:7574")
    ap.add_argument("--insecure", action="store_true")
    ap.add_argument("--vision", action="store_true")
    ap.add_argument("--stt", action="store_true")
    args = ap.parse_args()
    dev = "accept-" + uuid.uuid4().hex[:6]
    client = httpx.Client(base_url=args.base, timeout=180.0, verify=not args.insecure)
    rows: list[tuple[str, str, str]] = []

    def check(name, fn):
        try:
            ok, detail = fn()
            rows.append((name, "PASS" if ok else "FAIL", detail))
        except Exception as e:
            rows.append((name, "FAIL", f"{type(e).__name__}: {e}"))

    def health():
        r = client.get("/api/health")
        j = r.json()
        return r.status_code == 200 and j.get("status") == "ok", f"v{j.get('version')}"

    def assets():
        html = client.get("/").text
        js = client.get("/js/ultra.js").text
        return "ultra.js?v=2.0.1" in html and "HandsFreeSession" in client.get("/js/voice.js").text and "stopLookAll" in js, "index + ultra.js served"

    def memory_flow():
        r = client.post("/api/chat", json={"message": "remember that acceptance likes green tea", "device_id": dev, "profile_id": "eric", "stream": False})
        if "remembered" not in r.json().get("reply", "").lower():
            return False, r.text[:200]
        facts = client.get("/api/memory/facts").json()["facts"]
        f = [x for x in facts if "green tea" in x["content"]][0]
        p = client.patch(f"/api/memory/facts/{f['id']}", json={"content": "acceptance likes black tea"})
        ok_edit = p.status_code == 200 and "black tea" in p.json()["fact"]["content"]
        r2 = client.post("/api/chat", json={"message": "forget that acceptance likes black tea", "device_id": dev, "profile_id": "eric", "stream": False})
        gone = not any("black tea" in x["content"] for x in client.get("/api/memory/facts").json()["facts"])
        off = client.post("/api/memory/enabled", json={"enabled": False}).json()["enabled"] is False
        r3 = client.post("/api/chat", json={"message": "remember that this must not save", "device_id": dev, "stream": False})
        not_saved = "off" in r3.json()["reply"].lower()
        client.post("/api/memory/enabled", json={"enabled": True})
        return ok_edit and gone and off and not_saved, "remember/edit/forget/off"

    def reminder_flow():
        r = client.post("/api/reminders", json={"text": "acceptance reminder", "in_seconds": 1, "device_id": dev}).json()
        if not r.get("saved"):
            return False, str(r)
        rid = r["reminder"]["id"]
        time.sleep(1.2)
        due = client.get(f"/api/reminders/due?device_id={dev}").json()["reminders"]
        fired = any(x["id"] == rid for x in due)
        ack = client.post(f"/api/reminders/{rid}/ack").json()
        return fired and bool(ack["reminder"]["acked_at"]), "saved → due → ack"

    def game_flow():
        g = client.post("/api/games/start", json={"game": "trivia", "device_id": dev}).json()
        if not g.get("ok"):
            return False, str(g)
        out = {}
        for _ in range(5):
            out = client.post("/api/games/answer", json={"game_id": g["game_id"], "answer": "wrong"}).json()
        return bool(out.get("done")), "5-round trivia completed"

    def offline_tools():
        r = client.post("/api/tools/weather", json={"location": "Denver", "allow_internet": False}).json()
        return r.get("ok") is False and r.get("internet") == "disabled", r.get("error", "")

    def checkin_flow():
        r = client.post("/api/checkin", json={"device_id": dev}).json()
        return "quiet_hours" in r, f"quiet_hours={r.get('quiet_hours')}"

    def vision_status():
        r = client.get("/api/vision/status").json()
        return True, f"ok={r.get('ok')} state={r.get('state')} detail={r.get('detail')}"

    def vision_label():
        from PIL import Image, ImageDraw, ImageFont
        img = Image.new("RGB", (640, 360), (240, 240, 240))
        d = ImageDraw.Draw(img)
        try:
            f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 44)
        except Exception:
            f = ImageFont.load_default()
        d.rectangle([20, 20, 620, 340], outline=(0, 0, 0), width=4)
        d.text((50, 80), "USB-C CABLE", fill=(0, 0, 0), font=f)
        d.text((50, 170), "2m 100W", fill=(0, 0, 0), font=f)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        cid = "acc-vis-" + uuid.uuid4().hex[:6]
        r = client.post(
            "/api/vision/analyze",
            files={"file": ("label.png", buf.getvalue(), "image/png")},
            data={"question": "What is this and what does the label say?", "mode": "label", "source": "camera", "conversation_id": cid, "device_id": dev, "profile_id": "default"},
        )
        j = r.json()
        ok = r.status_code == 200 and "USB-C" in j.get("answer", "").upper() and "100W" in j.get("ocr_text", "").replace(" ", "").upper()
        return ok, f"answer={j.get('answer')!r} ocr={j.get('ocr_text')!r} total_ms={j.get('total_ms')}"

    def stt_flow():
        import subprocess
        import tempfile
        wav = client.post("/api/speak", json={"text": "Hello Samwise, this is an acceptance check.", "voice": "onyx"}).content
        with tempfile.NamedTemporaryFile(suffix=".wav") as f:
            f.write(wav)
            f.flush()
            out = f.name + ".16k.wav"
            subprocess.run(["ffmpeg", "-y", "-i", f.name, "-ar", "16000", "-ac", "1", out], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
            data = open(out, "rb").read()
        r = client.post("/api/stt?language=en", files={"file": ("accept.wav", data, "audio/wav")})
        j = r.json()
        return r.status_code == 200 and bool((j.get("text") or "").strip()), f"text={j.get('text')!r} worker={j.get('worker')}"

    check("health", health)
    check("assets v2.0.1", assets)
    check("memory provenance/edit/forget/off", memory_flow)
    check("reminder fires + ack", reminder_flow)
    check("game completes", game_flow)
    check("internet opt-in off", offline_tools)
    check("check-in/quiet-hours field", checkin_flow)
    check("vision status", vision_status)
    if args.vision:
        check("vision label read (real Portable)", vision_label)
    if args.stt:
        check("STT TTS WAV (real craft STT)", stt_flow)
    print(json.dumps({"base": args.base, "ts": time.time(), "results": [{"name": n, "status": s, "detail": d} for n, s, d in rows]}, indent=2))
    return 0 if all(s != "FAIL" for _, s, _ in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
