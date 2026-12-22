"""Everyday tools and games for Pocket Companion (LOOI Ultra).

- Reminders are persisted in SQLite and delivered by client polling with ack.
- Weather and web lookup are opt-in (internet must be enabled by config or the
  request's allow_internet flag) and always include their sources.
- Mini-games run on local data (trivia, riddles, 20 questions) with no cloud.
"""

from __future__ import annotations

import json
import random
import re
import time
import uuid
from typing import Any

import httpx

from . import memory as mem

# ---------- reminders text parsing ----------

_NUM = r"(\d+(?:\.\d+)?)"
_UNITS = {
    "second": 1, "seconds": 1, "sec": 1, "secs": 1, "s": 1,
    "minute": 60, "minutes": 60, "min": 60, "mins": 60, "m": 60,
    "hour": 3600, "hours": 3600, "hr": 3600, "hrs": 3600, "h": 3600,
    "day": 86400, "days": 86400, "d": 86400,
}


def parse_reminder_text(text: str, now: float | None = None) -> dict[str, Any] | None:
    """Parse simple reminder phrases.

    Supported: "remind me in 5 minutes to X", "remind me in 2 hours to X",
    "remind me at 7:30pm to X", "remind me at 07:30 to X", "remind me to X at 8pm".
    Returns {"text": X, "due_at": epoch, "when": readable} or None.
    """
    t = (text or "").strip()
    low = t.lower()
    if "remind" not in low:
        return None
    now = now if now is not None else time.time()
    body = t
    # strip leading "remind me"
    body = re.sub(r"^\s*(please\s+)?remind\s+me\s+(that\s+)?", "", body, flags=re.I)

    m = re.search(rf"\bin\s+{_NUM}\s*([a-zA-Z]+)\b", body, flags=re.I)
    if m:
        n = float(m.group(1))
        unit = m.group(2).lower()
        if unit not in _UNITS:
            return None
        due = now + n * _UNITS[unit]
        rest = (body[: m.start()] + " " + body[m.end() :]).strip()
        rest = re.sub(r"^\s*to\s+", "", rest, flags=re.I)
        rest = re.sub(r"\s+to\s+$", "", rest, flags=re.I).strip(" ,.")
        if not rest:
            return None
        return {"text": rest, "due_at": due, "when": f"in {m.group(1)} {unit}"}

    m = re.search(r"\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b", body, flags=re.I)
    if m:
        hour = int(m.group(1))
        minute = int(m.group(2) or 0)
        ampm = (m.group(3) or "").lower()
        if ampm == "pm" and hour < 12:
            hour += 12
        if ampm == "am" and hour == 12:
            hour = 0
        if not (0 <= hour <= 23 and 0 <= minute <= 59):
            return None
        lt = time.localtime(now)
        target = time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, hour, minute, 0, 0, 0, -1))
        if target <= now:
            target += 86400
        rest = (body[: m.start()] + " " + body[m.end() :]).strip()
        rest = re.sub(r"^\s*to\s+", "", rest, flags=re.I)
        rest = re.sub(r"\s+to\s+$", "", rest, flags=re.I).strip(" ,.")
        if not rest:
            return None
        return {"text": rest, "due_at": target, "when": time.strftime("%H:%M", time.localtime(target))}

    return None


# ---------- weather / lookup (opt-in internet) ----------

_SOURCES = {
    "weather": "Open-Meteo (open-meteo.com) — free, no API key",
    "lookup": "Wikipedia (wikipedia.org) — free, no API key",
}


def internet_allowed(cfg: dict[str, Any], allow_flag: bool | None) -> bool:
    tcfg = (cfg.get("tools") or {}) if isinstance(cfg, dict) else {}
    if bool(tcfg.get("internet_enabled")):
        return True
    return bool(allow_flag)


async def weather(location: str, cfg: dict[str, Any], allow_internet: bool | None = None) -> dict[str, Any]:
    loc = (location or "").strip()
    if not loc:
        return {"ok": False, "source": "local", "error": "Tell me a city or place for the weather."}
    if not internet_allowed(cfg, allow_internet):
        return {
            "ok": False,
            "source": "local",
            "internet": "disabled",
            "error": "Internet lookup is off. Enable internet lookup in the Tools panel to get live weather.",
        }
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            g = await client.get(
                "https://geocoding-api.open-meteo.com/v1/search",
                params={"name": loc, "count": 1, "language": "en", "format": "json"},
            )
            g.raise_for_status()
            results = (g.json() or {}).get("results") or []
            if not results:
                return {"ok": False, "source": "web", "error": f"I could not find a place called {loc}."}
            place = results[0]
            lat, lon = place["latitude"], place["longitude"]
            name = ", ".join(x for x in [place.get("name"), place.get("admin1"), place.get("country")] if x)
            f = await client.get(
                "https://api.open-meteo.com/v1/forecast",
                params={
                    "latitude": lat,
                    "longitude": lon,
                    "current": "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m",
                    "daily": "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
                    "timezone": "auto",
                    "forecast_days": 1,
                },
            )
            f.raise_for_status()
            data = f.json()
            cur = data.get("current") or {}
            daily = data.get("daily") or {}
            code = int(cur.get("weather_code") or 0)
            cond = _wmo(code)
            hi = (daily.get("temperature_2m_max") or [None])[0]
            lo = (daily.get("temperature_2m_min") or [None])[0]
            rain = (daily.get("precipitation_probability_max") or [None])[0]
            units = ((data.get("current_units") or {}).get("temperature_2m") or "°C")
            summary = (
                f"Weather in {name}: {cond}, {cur.get('temperature_2m')}{units} "
                f"(feels like {cur.get('apparent_temperature')}{units}), wind "
                f"{cur.get('wind_speed_10m')} km/h, humidity {cur.get('relative_humidity_2m')}%. "
                f"Today {lo}–{hi}{units}, chance of rain {rain}%."
            )
            return {
                "ok": True,
                "source": "web",
                "answer": summary,
                "place": name,
                "sources": [
                    {"title": "Open-Meteo forecast", "url": f"https://open-meteo.com/en/docs?latitude={lat}&longitude={lon}"},
                    {"title": "Open-Meteo geocoding", "url": "https://geocoding-api.open-meteo.com/"},
                ],
                "retrieved_at": time.time(),
            }
    except Exception as e:
        return {
            "ok": False,
            "source": "web",
            "error": f"Internet lookup failed (still local for chat): {type(e).__name__}: {e}",
        }


def _wmo(code: int) -> str:
    table = {
        0: "clear sky", 1: "mainly clear", 2: "partly cloudy", 3: "overcast",
        45: "fog", 48: "depositing rime fog", 51: "light drizzle", 53: "drizzle",
        55: "dense drizzle", 61: "light rain", 63: "rain", 65: "heavy rain",
        71: "light snow", 73: "snow", 75: "heavy snow", 80: "rain showers",
        81: "rain showers", 82: "violent rain showers", 95: "thunderstorm",
        96: "thunderstorm with hail", 99: "thunderstorm with heavy hail",
    }
    return table.get(code, f"weather code {code}")


async def lookup(query: str, cfg: dict[str, Any], allow_internet: bool | None = None) -> dict[str, Any]:
    q = (query or "").strip()
    if not q:
        return {"ok": False, "source": "local", "error": "What should I look up?"}
    if not internet_allowed(cfg, allow_internet):
        return {
            "ok": False,
            "source": "local",
            "internet": "disabled",
            "error": "Internet lookup is off. Enable internet lookup in the Tools panel to search the web.",
        }
    try:
        async with httpx.AsyncClient(timeout=12.0, headers={"User-Agent": "KayockPocketCompanion/2.0 (local LAN)"}) as client:
            s = await client.get(
                "https://en.wikipedia.org/w/api.php",
                params={
                    "action": "query",
                    "list": "search",
                    "srsearch": q,
                    "format": "json",
                    "srlimit": 3,
                },
            )
            s.raise_for_status()
            hits = ((s.json() or {}).get("query") or {}).get("search") or []
            if not hits:
                return {"ok": False, "source": "web", "error": f"No web results found for {q}.", "sources": []}
            sources = []
            snippets = []
            for h in hits:
                title = h.get("title") or ""
                url = f"https://en.wikipedia.org/wiki/{title.replace(' ', '_')}"
                sources.append({"title": title, "url": url})
                snippet = re.sub(r"<[^>]+>", "", h.get("snippet") or "")
                snippets.append(f"{title}: {snippet}")
            top = hits[0]["title"]
            try:
                sm = await client.get(
                    f"https://en.wikipedia.org/api/rest_v1/page/summary/{top.replace(' ', '_')}"
                )
                if sm.status_code == 200:
                    extract = (sm.json() or {}).get("extract") or ""
                    if extract:
                        snippets.insert(0, extract)
            except Exception:
                pass
            answer = " ".join(snippets)[:900]
            return {"ok": True, "source": "web", "answer": answer, "sources": sources, "retrieved_at": time.time()}
    except Exception as e:
        return {
            "ok": False,
            "source": "web",
            "error": f"Internet lookup failed: {type(e).__name__}: {e}",
            "sources": [],
        }


# ---------- games (local) ----------

TRIVIA = [
    {"q": "What planet is known as the Red Planet?", "a": "mars", "alt": ["mars"]},
    {"q": "How many legs does a spider have?", "a": "8", "alt": ["8", "eight"]},
    {"q": "What is the chemical symbol for gold?", "a": "au", "alt": ["au", "gold"]},
    {"q": "What is the largest ocean on Earth?", "a": "pacific", "alt": ["pacific", "pacific ocean"]},
    {"q": "In which year did the first human land on the Moon?", "a": "1969", "alt": ["1969"]},
    {"q": "What gas do plants absorb from the air for photosynthesis?", "a": "carbon dioxide", "alt": ["carbon dioxide", "co2"]},
    {"q": "How many minutes are in a full day?", "a": "1440", "alt": ["1440", "1,440"]},
    {"q": "What is the hardest natural substance on Earth?", "a": "diamond", "alt": ["diamond"]},
    {"q": "Which language has the most native speakers worldwide?", "a": "mandarin", "alt": ["mandarin", "chinese", "mandarin chinese"]},
    {"q": "What does CPU stand for?", "a": "central processing unit", "alt": ["central processing unit"]},
    {"q": "What is the smallest prime number?", "a": "2", "alt": ["2", "two"]},
    {"q": "Which continent is the Sahara Desert on?", "a": "africa", "alt": ["africa"]},
]

RIDDLES = [
    {"q": "I speak without a mouth and hear without ears. I have no body, but I come alive with wind. What am I?", "a": "echo", "alt": ["an echo", "echo"], "hint": "You hear me in a canyon."},
    {"q": "What has keys but can't open locks?", "a": "keyboard", "alt": ["a keyboard", "keyboard", "piano"], "hint": "You type on it."},
    {"q": "What gets wetter the more it dries?", "a": "towel", "alt": ["a towel", "towel"], "hint": "You use it after a shower."},
    {"q": "What has a head, a tail, but no body?", "a": "coin", "alt": ["a coin", "coin"], "hint": "You flip me."},
    {"q": "What goes up but never comes down?", "a": "age", "alt": ["age", "your age"], "hint": "It happens every birthday."},
    {"q": "What has hands but cannot clap?", "a": "clock", "alt": ["a clock", "clock"], "hint": "It tells time."},
    {"q": "What can travel around the world while staying in a corner?", "a": "stamp", "alt": ["a stamp", "stamp"], "hint": "It goes on an envelope."},
]

SECRETS = [
    {"name": "elephant", "attrs": {"animal": True, "big": True, "mammal": True, "wild": True, "gray": True, "trunk": True, "africa": True, "four legs": True, "land": True}},
    {"name": "penguin", "attrs": {"animal": True, "bird": True, "water": True, "black and white": True, "cold": True, "antarctica": True, "swims": True, "two legs": True, "flies": False}},
    {"name": "laptop", "attrs": {"computer": True, "screen": True, "keyboard": True, "portable": True, "electronic": True, "work": True}},
    {"name": "banana", "attrs": {"fruit": True, "yellow": True, "food": True, "plant": True, "sweet": True, "long": True}},
    {"name": "bicycle", "attrs": {"vehicle": True, "wheels": True, "pedals": True, "outdoor": True, "two wheels": True, "transport": True}},
    {"name": "moon", "attrs": {"space": True, "night": True, "sky": True, "round": True, "white": True, "rock": True}},
    {"name": "coffee", "attrs": {"drink": True, "hot": True, "brown": True, "morning": True, "caffeine": True, "mug": True}},
]


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9 ]", "", (s or "").lower()).strip()


def _answer_matches(given: str, expected: str, alts: list[str] | None = None) -> bool:
    g = _norm(given)
    if not g:
        return False
    candidates = [_norm(expected)] + [_norm(a) for a in (alts or [])]
    if g in candidates:
        return True
    if len(g) < 3:
        return False
    for c in candidates:
        if len(c) >= 3 and (c in g or g in c):
            return True
    return False


def start_game(game: str, device_id: str | None = None) -> dict[str, Any]:
    g = (game or "").lower().strip()
    gid = uuid.uuid4().hex[:12]
    if g in ("trivia", "quiz"):
        idx = random.randrange(len(TRIVIA))
        state = {"kind": "trivia", "index": idx, "score": 0, "asked": 1, "used": [idx]}
        mem.save_game(gid, "trivia", state, device_id)
        return {
            "ok": True,
            "game_id": gid,
            "game": "trivia",
            "prompt": TRIVIA[idx]["q"],
            "score": 0,
            "round": 1,
            "source": "local",
        }
    if g == "riddle":
        idx = random.randrange(len(RIDDLES))
        state = {"kind": "riddle", "index": idx, "score": 0, "attempts": 0, "used": [idx]}
        mem.save_game(gid, "riddle", state, device_id)
        return {
            "ok": True,
            "game_id": gid,
            "game": "riddle",
            "prompt": RIDDLES[idx]["q"],
            "score": 0,
            "source": "local",
        }
    if g in ("20q", "20questions", "twenty questions"):
        idx = random.randrange(len(SECRETS))
        state = {"kind": "20q", "secret": idx, "questions": 0, "score": 0}
        mem.save_game(gid, "20q", state, device_id)
        return {
            "ok": True,
            "game_id": gid,
            "game": "20q",
            "prompt": "Think of a secret? No — I picked one. Ask me yes/no questions, or guess. You have 20 questions.",
            "questions_left": 20,
            "source": "local",
        }
    return {"ok": False, "error": "Unknown game. Choose trivia, riddle, or 20q."}


def _next_riddle(used: list[int]) -> int:
    choices = [i for i in range(len(RIDDLES)) if i not in used]
    if not choices:
        return random.randrange(len(RIDDLES))
    return random.choice(choices)


def _next_trivia(state: dict, used: list[int]) -> int:
    choices = [i for i in range(len(TRIVIA)) if i not in used]
    if not choices:
        return random.randrange(len(TRIVIA))
    return random.choice(choices)


def answer_game(game_id: str, answer: str) -> dict[str, Any]:
    g = mem.get_game(game_id)
    if not g:
        return {"ok": False, "error": "Game not found. Start a new game."}
    kind = g["game"]
    state = dict(g["state"] or {})
    ans = (answer or "").strip()

    if kind == "trivia":
        item = TRIVIA[state["index"]]
        correct = _answer_matches(ans, item["a"], item.get("alt"))
        state["score"] = int(state.get("score", 0)) + (1 if correct else 0)
        idx = _next_trivia(state, list(state.get("used") or []) + [state["index"]])
        state["used"] = (list(state.get("used") or []) + [state["index"]])[-6:]
        state["index"] = idx
        state["asked"] = int(state.get("asked", 0)) + 1
        mem.save_game(game_id, kind, state, g.get("device_id"))
        return {
            "ok": True,
            "correct": correct,
            "result": "Correct!" if correct else f"Not quite — the answer is {item['a']}.",
            "next_prompt": TRIVIA[idx]["q"],
            "score": state["score"],
            "round": state["asked"],
            "done": state["asked"] > 5,
            "source": "local",
        }

    if kind == "riddle":
        item = RIDDLES[state["index"]]
        correct = _answer_matches(ans, item["a"], item.get("alt"))
        if correct:
            state["score"] = int(state.get("score", 0)) + 1
            used = (list(state.get("used") or []) + [state["index"]])[-6:]
            idx = _next_riddle(used)
            state["used"] = (used + [idx])[-6:]
            state["index"] = idx
            state["attempts"] = 0
            mem.save_game(game_id, kind, state, g.get("device_id"))
            return {
                "ok": True,
                "correct": True,
                "result": "Correct!",
                "next_prompt": RIDDLES[idx]["q"],
                "score": state["score"],
                "source": "local",
            }
        state["attempts"] = int(state.get("attempts", 0)) + 1
        mem.save_game(game_id, kind, state, g.get("device_id"))
        if state["attempts"] >= 3:
            solution = item["a"]
            used = (list(state.get("used") or []) + [state["index"]])[-6:]
            idx = _next_riddle(used)
            state["used"] = (used + [idx])[-6:]
            state["index"] = idx
            state["attempts"] = 0
            mem.save_game(game_id, kind, state, g.get("device_id"))
            return {
                "ok": True,
                "correct": False,
                "result": f"The answer was {solution}. Here is another.",
                "next_prompt": RIDDLES[idx]["q"],
                "score": state["score"],
                "source": "local",
            }
        return {
            "ok": True,
            "correct": False,
            "result": f"Not it. Hint: {item.get('hint', 'Try another angle.')}",
            "next_prompt": None,
            "score": state["score"],
            "source": "local",
        }

    if kind == "20q":
        secret = SECRETS[int(state.get("secret", 0))]
        state["questions"] = int(state.get("questions", 0)) + 1
        remaining = max(0, 20 - state["questions"])
        low = ans.lower()
        if _answer_matches(ans, secret["name"]):
            mem.save_game(game_id, kind, state, g.get("device_id"))
            return {
                "ok": True,
                "correct": True,
                "result": f"Yes! It was a {secret['name']}. You got it in {state['questions']} questions.",
                "next_prompt": None,
                "questions_left": remaining,
                "done": True,
                "source": "local",
            }
        if ans.rstrip().endswith("?"):
            yes = _20q_yes(low, secret)
            verdict = "Yes" if yes else "No"
            result = verdict
        else:
            result = "Ask a yes/no question, or guess the thing."
        done = remaining <= 0
        if done:
            result = f"Out of questions! It was a {secret['name']}."
        mem.save_game(game_id, kind, state, g.get("device_id"))
        return {
            "ok": True,
            "correct": False,
            "result": result,
            "next_prompt": None,
            "questions_left": remaining,
            "done": done,
            "source": "local",
        }
    return {"ok": False, "error": "Unknown game kind"}


def _20q_yes(question: str, secret: dict) -> bool:
    q = _norm(question)
    attrs = secret.get("attrs") or {}
    neg = bool(re.search(r"\b(not|isnt|is not|doesnt|does not|cant|cannot|never|no)\b", q))
    aliases: dict[str, tuple[str, ...]] = {
        "animal": ("animal", "creature"),
        "bird": ("bird",),
        "fruit": ("fruit",),
        "mammal": ("mammal",),
        "big": ("big", "large", "huge", "giant"),
        "wild": ("wild",),
        "gray": ("gray", "grey"),
        "trunk": ("trunk",),
        "africa": ("africa",),
        "four legs": ("four legs", "fourlegged", "four legs"),
        "land": ("land", "on land"),
        "water": ("water", "ocean", "sea"),
        "black and white": ("black and white", "black white"),
        "cold": ("cold", "ice", "snow"),
        "antarctica": ("antarctica",),
        "swims": ("swim", "swims", "swimming"),
        "flies": ("fly", "flies", "flying"),
        "two legs": ("two legs", "twolegged"),
        "computer": ("computer",),
        "screen": ("screen",),
        "keyboard": ("keyboard",),
        "portable": ("portable",),
        "electronic": ("electronic",),
        "work": ("work", "office"),
        "yellow": ("yellow",),
        "food": ("food", "eat"),
        "plant": ("plant",),
        "sweet": ("sweet",),
        "long": ("long",),
        "vehicle": ("vehicle",),
        "wheels": ("wheel", "wheels"),
        "pedals": ("pedal", "pedals"),
        "outdoor": ("outdoor", "outside"),
        "two wheels": ("two wheels", "twowheels"),
        "transport": ("transport",),
        "space": ("space",),
        "night": ("night",),
        "sky": ("sky",),
        "round": ("round", "circle"),
        "white": ("white",),
        "rock": ("rock", "stone"),
        "drink": ("drink", "beverage"),
        "hot": ("hot",),
        "brown": ("brown",),
        "morning": ("morning",),
        "caffeine": ("caffeine",),
        "mug": ("mug", "cup"),
    }
    matched: list[bool] = []
    for attr, phrases in aliases.items():
        if not any(ph in q for ph in phrases):
            continue
        matched.append(attr in attrs and bool(attrs.get(attr)))
    if matched:
        result = all(matched)
        return (not result) if neg else result
    return False

def game_prompt_kind(text: str) -> str | None:
    low = (text or "").lower().strip()
    if low in ("trivia", "play trivia", "quiz me", "play quiz"):
        return "trivia"
    if low in ("riddle", "play riddle", "give me a riddle", "riddle me"):
        return "riddle"
    if low in ("20 questions", "20q", "play 20 questions", "twenty questions"):
        return "20q"
    return None
