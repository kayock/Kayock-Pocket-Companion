"""Pocket Companion 2.3 — Life Modes backend.

Local-first storage and services shared by the twelve Life Modes:

- per-profile/device preferences and per-mode JSON state (restart recovery)
- recipe library with search, favorites, pantry search, substitutions,
  shopping-list consolidation and JSON / schema.org (JSON-LD) import
- original CC0 example recipes authored for this project (no copyrighted
  recipe cards or photos are bundled)

The recipe import only reads explicit user-provided JSON text, files or public
http(s) URLs. It never scrapes HelloFresh or any other third-party service and
never downloads recipe photos. See docs/LICENSES_2.3.md.
"""

from __future__ import annotations

import hashlib
import html
import ipaddress
import json
import re
import socket
import sqlite3
import threading
import time
import urllib.parse
import urllib.request
import uuid
from html.parser import HTMLParser
from typing import Any, Callable

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .config import DATA_DIR

DB_PATH = DATA_DIR / "companion.db"
_lock = threading.RLock()
_initialized: set[str] = set()
_FETCHER: Callable[[str], tuple[bytes, str, str]] | None = None

MODE_IDS = (
    "bedtime",
    "desk",
    "thinking",
    "kitchen",
    "dining",
    "party",
    "movie",
    "study",
    "stargazer",
    "adventure",
    "pet",
    "date",
)

# Compact command map for later Cardputer firmware integration (documented in
# docs/CARDPUTER_LIFE_MODES.md). The server exposes it read-only; no hardware
# is required or flashed for this release.
MODE_COMMANDS = {
    "bedtime": ["play", "pause", "timer <min>", "story <n>", "ambient <name>"],
    "desk": ["focus <min>", "briefing", "lab", "status", "stop"],
    "thinking": ["idea <text>", "question", "export", "clear"],
    "kitchen": ["next", "back", "repeat", "timer <name> <min>", "servings <n>", "search <q>"],
    "dining": ["meal <name>", "bite", "sip", "cheers", "camera"],
    "party": ["play", "pause", "trivia", "joke", "cheer"],
    "movie": ["start <min>", "pause", "snack", "exit"],
    "study": ["quiz", "card", "again", "hard", "good", "easy", "progress"],
    "stargazer": ["time", "location <lat> <lon>", "planet", "constellation <name>"],
    "adventure": ["roll <n>d<s>", "save", "load", "new", "note <text>"],
    "pet": ["pet", "treat", "play", "name <name>"],
    "date": ["start", "pause", "card", "game", "music", "quit"],
}


# ---------------------------------------------------------------------------
# Original example recipes (project-authored, CC0 dedication)
# ---------------------------------------------------------------------------

def _ing(item: str, raw: str | None = None, note: str = "") -> dict[str, Any]:
    # Resolved by _resolve_ingredient() when examples are seeded (parse_ingredient
    # is defined below the example data).
    return {"__item": item, "__raw": raw or item, "__note": note}


def _resolve_ingredient(entry: dict[str, Any]) -> dict[str, Any]:
    if "__raw" not in entry:
        return entry
    parsed = parse_ingredient(entry["__raw"])
    parsed["item"] = entry["__item"] or parsed["item"]
    parsed["note"] = entry["__note"] or parsed.get("note", "")
    return parsed


def _steps(*items: str) -> list[str]:
    return list(items)


EXAMPLE_RECIPES: list[dict[str, Any]] = [
    {
        "slug": "moonlit-oat-porridge",
        "title": "Moonlit Oat Porridge",
        "description": "Warm, creamy oats with cinnamon and banana for slow mornings or a gentle late snack.",
        "servings": 2,
        "prep_min": 3,
        "cook_min": 7,
        "tags": ["breakfast", "vegetarian", "quick", "comfort"],
        "image": {"kind": "bowl", "label": "🥣", "tone": "amber"},
        "ingredients": [
            _ing("Rolled oats", "1 cup rolled oats"),
            _ing("Milk or oat milk", "2 cups milk"),
            _ing("Banana", "1 ripe banana", "sliced"),
            _ing("Cinnamon", "1/2 tsp ground cinnamon"),
            _ing("Salt", "1 pinch salt"),
            _ing("Honey or maple syrup", "1 tbsp honey"),
        ],
        "steps": [
            "Add oats, milk, cinnamon and salt to a small pot.",
            "Cook on medium-low heat for 6–7 minutes, stirring until creamy.",
            "Slice the banana and fold half into the porridge.",
            "Serve warm with the rest of the banana and a drizzle of honey.",
        ],
        "substitutions": {
            "milk": ["Oat milk", "Almond milk", "Dairy milk"],
            "honey": ["Maple syrup", "Brown sugar"],
            "banana": ["Berries", "Apple slices"],
        },
    },
    {
        "slug": "sunrise-veggie-scramble",
        "title": "Sunrise Veggie Scramble",
        "description": "Soft eggs with peppers, spinach and toast. Ready in ten minutes.",
        "servings": 2,
        "prep_min": 5,
        "cook_min": 5,
        "tags": ["breakfast", "quick", "vegetarian", "protein"],
        "image": {"kind": "skillet", "label": "🍳", "tone": "gold"},
        "ingredients": [
            _ing("Eggs", "4 eggs"),
            _ing("Bell pepper", "1/2 bell pepper", "diced"),
            _ing("Spinach", "1 handful spinach"),
            _ing("Butter", "1 tbsp butter"),
            _ing("Salt", "1 pinch salt"),
            _ing("Black pepper", "1 pinch black pepper"),
            _ing("Whole-grain toast", "2 slices whole-grain toast"),
        ],
        "steps": [
            "Melt butter in a non-stick pan over medium heat.",
            "Cook the pepper for 2 minutes until it softens.",
            "Whisk the eggs with salt and pepper, pour in and stir gently.",
            "Fold in spinach until just wilted, then serve with toast.",
        ],
        "substitutions": {
            "butter": ["Olive oil", "Coconut oil"],
            "eggs": ["Tofu scramble (firm tofu + turmeric)"],
            "spinach": ["Kale", "Swiss chard"],
        },
    },
    {
        "slug": "garden-chickpea-wrap",
        "title": "Garden Chickpea Wrap",
        "description": "A bright, no-cook lunch wrap with lemon, cucumber and herby yogurt.",
        "servings": 2,
        "prep_min": 10,
        "cook_min": 0,
        "tags": ["lunch", "no-cook", "vegetarian", "quick"],
        "image": {"kind": "wrap", "label": "🌯", "tone": "green"},
        "ingredients": [
            _ing("Chickpeas", "1 can chickpeas", "drained and rinsed"),
            _ing("Cucumber", "1/2 cucumber", "diced"),
            _ing("Tomato", "1 tomato", "diced"),
            _ing("Yogurt", "1/3 cup plain yogurt"),
            _ing("Lemon", "1/2 lemon", "juiced"),
            _ing("Cumin", "1/2 tsp ground cumin"),
            _ing("Tortilla wraps", "2 large tortilla wraps"),
            _ing("Salt", "1 pinch salt"),
        ],
        "steps": [
            "Mash the chickpeas roughly with lemon juice, cumin and salt.",
            "Stir yogurt with a pinch of salt to make a quick sauce.",
            "Warm the wraps in a dry pan for 20 seconds per side.",
            "Fill wraps with chickpeas, cucumber, tomato and yogurt sauce, then roll tight.",
        ],
        "substitutions": {
            "yogurt": ["Coconut yogurt", "Tahini thinned with water"],
            "tortilla wraps": ["Pita bread", "Lettuce leaves"],
            "chickpeas": ["White beans", "Lentils"],
        },
    },
    {
        "slug": "cozy-tomato-soup",
        "title": "Cozy Tomato Soup",
        "description": "A smooth pantry tomato soup with garlic and a little cream.",
        "servings": 4,
        "prep_min": 8,
        "cook_min": 22,
        "tags": ["dinner", "soup", "vegetarian", "comfort", "freezer-friendly"],
        "image": {"kind": "bowl", "label": "🍅", "tone": "red"},
        "ingredients": [
            _ing("Olive oil", "2 tbsp olive oil"),
            _ing("Onion", "1 onion", "chopped"),
            _ing("Garlic", "3 cloves garlic", "minced"),
            _ing("Canned tomatoes", "2 cans crushed tomatoes"),
            _ing("Vegetable broth", "2 cups vegetable broth"),
            _ing("Cream", "1/4 cup cream", "optional"),
            _ing("Basil", "1 tsp dried basil"),
            _ing("Salt", "1 tsp salt"),
        ],
        "steps": [
            "Warm olive oil in a large pot and cook onion for 5 minutes.",
            "Add garlic and basil; stir for 1 minute until fragrant.",
            "Add tomatoes and broth. Simmer for 15 minutes.",
            "Blend until smooth if you like, then stir in cream and season to taste.",
        ],
        "substitutions": {
            "cream": ["Coconut cream", "Oat cream", "Skip it"],
            "vegetable broth": ["Chicken broth", "Water + 1 tsp bouillon"],
            "canned tomatoes": ["Fresh tomatoes (6, chopped)"],
        },
    },
    {
        "slug": "lemon-garlic-salmon",
        "title": "Lemon Garlic Salmon",
        "description": "A sheet-pan salmon dinner with roasted green beans and lemon.",
        "servings": 2,
        "prep_min": 8,
        "cook_min": 16,
        "tags": ["dinner", "sheet-pan", "protein", "pescatarian"],
        "image": {"kind": "plate", "label": "🐟", "tone": "blue"},
        "ingredients": [
            _ing("Salmon fillets", "2 salmon fillets"),
            _ing("Green beans", "10 oz green beans", "trimmed"),
            _ing("Olive oil", "2 tbsp olive oil"),
            _ing("Garlic", "2 cloves garlic", "minced"),
            _ing("Lemon", "1 lemon", "half juiced, half sliced"),
            _ing("Salt", "1/2 tsp salt"),
            _ing("Black pepper", "1/4 tsp black pepper"),
        ],
        "steps": [
            "Heat oven to 220°C / 425°F.",
            "Toss green beans with half the oil on a sheet pan and roast for 5 minutes.",
            "Rub salmon with remaining oil, garlic, lemon juice, salt and pepper.",
            "Add salmon and lemon slices to the pan. Roast 10–12 minutes until flaky.",
        ],
        "substitutions": {
            "salmon fillets": ["Trout fillets", "Firm tofu slabs"],
            "green beans": ["Asparagus", "Broccoli florets"],
            "lemon": ["Lime"],
        },
    },
    {
        "slug": "golden-rice-bowl",
        "title": "Golden Rice Bowl",
        "description": "Turmeric rice with roasted sweet potato, chickpeas and a creamy drizzle.",
        "servings": 2,
        "prep_min": 10,
        "cook_min": 25,
        "tags": ["dinner", "vegetarian", "vegan", "gluten-free"],
        "image": {"kind": "bowl", "label": "🍛", "tone": "gold"},
        "ingredients": [
            _ing("Rice", "1 cup rice"),
            _ing("Sweet potato", "1 sweet potato", "cubed"),
            _ing("Chickpeas", "1 can chickpeas", "drained"),
            _ing("Olive oil", "2 tbsp olive oil"),
            _ing("Turmeric", "1/2 tsp ground turmeric"),
            _ing("Smoked paprika", "1 tsp smoked paprika"),
            _ing("Tahini", "2 tbsp tahini"),
            _ing("Lemon", "1/2 lemon", "juiced"),
        ],
        "steps": [
            "Heat oven to 200°C / 400°F. Cook rice according to the packet.",
            "Toss sweet potato and chickpeas with oil, turmeric and paprika.",
            "Roast for 20–25 minutes, turning once, until sweet potato is tender.",
            "Whisk tahini with lemon juice and 2 tbsp water. Serve over the rice.",
        ],
        "substitutions": {
            "tahini": ["Peanut butter (if no allergy)", "Sunflower seed butter"],
            "sweet potato": ["Butternut squash", "Carrot chunks"],
            "rice": ["Quinoa", "Cauliflower rice"],
        },
    },
    {
        "slug": "berry-yogurt-parfait",
        "title": "Berry Yogurt Parfait",
        "description": "Layers of yogurt, berries and crunchy oats. No cooking needed.",
        "servings": 2,
        "prep_min": 5,
        "cook_min": 0,
        "tags": ["breakfast", "dessert", "no-cook", "vegetarian", "quick"],
        "image": {"kind": "glass", "label": "🫐", "tone": "violet"},
        "ingredients": [
            _ing("Yogurt", "1.5 cups plain yogurt"),
            _ing("Mixed berries", "1 cup mixed berries"),
            _ing("Granola", "1/2 cup granola"),
            _ing("Honey", "1 tbsp honey"),
        ],
        "steps": [
            "Spoon a third of the yogurt into two glasses.",
            "Add half the berries and granola, then repeat the layers.",
            "Finish with yogurt, berries and a drizzle of honey.",
        ],
        "substitutions": {
            "yogurt": ["Coconut yogurt", "Skyr"],
            "honey": ["Maple syrup", "Jam"],
            "granola": ["Toasted oats", "Chopped nuts"],
        },
    },
    {
        "slug": "sparkling-citrus-cooler",
        "title": "Sparkling Citrus Cooler",
        "description": "A bright, alcohol-free dinner drink with orange, lime and mint.",
        "servings": 4,
        "prep_min": 6,
        "cook_min": 0,
        "tags": ["drink", "mocktail", "no-cook", "vegan"],
        "image": {"kind": "glass", "label": "🍊", "tone": "orange"},
        "ingredients": [
            _ing("Orange", "1 orange", "juiced"),
            _ing("Lime", "1 lime", "juiced"),
            _ing("Sparkling water", "3 cups sparkling water", "chilled"),
            _ing("Mint leaves", "8 mint leaves"),
            _ing("Ice", "1 cup ice"),
        ],
        "steps": [
            "Stir orange juice, lime juice and mint in a pitcher.",
            "Add ice and top with sparkling water just before serving.",
            "Pour into glasses and garnish with mint.",
        ],
        "substitutions": {
            "orange": ["Grapefruit", "Tangerine"],
            "sparkling water": ["Club soda", "Sparkling apple juice"],
        },
    },
]


# ---------------------------------------------------------------------------
# Parsing helpers
# ---------------------------------------------------------------------------

_UNICODE_FRACTIONS = {
    "¼": 0.25,
    "½": 0.5,
    "¾": 0.75,
    "⅓": 1 / 3,
    "⅔": 2 / 3,
    "⅛": 0.125,
    "⅜": 0.375,
    "⅝": 0.625,
    "⅞": 0.875,
    "⅕": 0.2,
    "⅖": 0.4,
    "⅗": 0.6,
    "⅘": 0.8,
}
_UNITS = {
    "cup", "cups", "c", "tbsp", "tablespoon", "tablespoons", "tsp", "teaspoon", "teaspoons",
    "g", "gram", "grams", "kg", "ml", "l", "oz", "ounce", "ounces", "lb", "lbs", "pound", "pounds",
    "clove", "cloves", "can", "cans", "slice", "slices", "handful", "pinch", "pinches", "sprig",
    "sprigs", "piece", "pieces", "bunch", "dash", "stick", "sticks", "large", "small", "medium",
}


def parse_quantity(token: str) -> float | None:
    """Parse '1', '1.5', '1/2', '1 1/2' or unicode fraction tokens."""
    t = str(token or "").strip().replace("–", "-")
    if not t:
        return None
    t = re.sub(r"^(\d+)-(\d+)$", r"\1", t)
    if re.fullmatch(r"\d+(\.\d+)?", t):
        return float(t)
    m = re.fullmatch(r"(\d+)\s+(\d+)/(\d+)", t)
    if m and int(m.group(3)):
        return int(m.group(1)) + int(m.group(2)) / int(m.group(3))
    m = re.fullmatch(r"(\d+)/(\d+)", t)
    if m and int(m.group(2)):
        return int(m.group(1)) / int(m.group(2))
    if t in _UNICODE_FRACTIONS:
        return _UNICODE_FRACTIONS[t]
    for ch, val in _UNICODE_FRACTIONS.items():
        if t.endswith(ch):
            head = t[:-1].strip()
            if head.isdigit():
                return int(head) + val
    return None


def parse_ingredient(raw: str) -> dict[str, Any]:
    """Split an ingredient line into a scalable quantity, unit and item name."""
    text = re.sub(r"\s+", " ", html.unescape(str(raw or ""))).strip()
    out: dict[str, Any] = {"raw": text, "item": text, "qty": None, "unit": "", "note": ""}
    if not text:
        return out
    # Quantity may be one token (1, 1.5, 1/2, ½, 1½) or a mixed number (1 1/2).
    qty_match = re.match(
        r"^((?:\d+\s+)?\d+\s*/\s*\d+|\d+\s*[¼½¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘]|\d+(?:\.\d+)?|\d*[¼½¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘])\s*",
        text,
    )
    rest = text
    if qty_match:
        q = parse_quantity(qty_match.group(1).replace(" ", " ").replace("  ", " "))
        if q is not None:
            out["qty"] = round(q, 4)
            rest = text[qty_match.end():].strip()
    if rest:
        first = re.match(r"^([A-Za-z.]+)\s+(.*)$", rest)
        if first:
            unit_tok = first.group(1).lower()
            if unit_tok == "ib":  # common OCR confusion for lb
                unit_tok = "lb"
            if unit_tok in _UNITS:
                out["unit"] = unit_tok
                rest = first.group(2).strip()
    # Parenthetical notes are kept separate but do not break the item name.
    m = re.search(r"\(([^)]+)\)", rest)
    if m:
        out["note"] = (m.group(1).strip() + ("; " + out["note"] if out["note"] else "")).strip("; ")
        rest = (rest[: m.start()] + rest[m.end():]).strip()
    # Trailing comma note: "1 onion, chopped"
    if "," in rest:
        item, note = rest.split(",", 1)
        rest = item.strip()
        if note.strip():
            out["note"] = (note.strip() + ("; " + out["note"] if out["note"] else "")).strip("; ")
    out["item"] = rest.strip() or text
    return out


def parse_iso_duration(value: Any) -> int | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return max(0, int(value))
    s = str(value).strip().upper()
    m = re.fullmatch(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", s)
    if not m:
        return None
    days = int(m.group(1) or 0)
    hours = int(m.group(2) or 0)
    mins = int(m.group(3) or 0)
    return days * 1440 + hours * 60 + mins


def _clean_text(v: Any, limit: int = 4000) -> str:
    if v is None:
        return ""
    if isinstance(v, list):
        return " ".join(_clean_text(x, limit) for x in v if x is not None).strip()[:limit]
    if isinstance(v, dict):
        return _clean_text(v.get("name") or v.get("text") or "", limit)
    return html.unescape(str(v)).strip()[:limit]


def _schema_recipe_node(data: Any) -> dict[str, Any] | None:
    """Find a schema.org Recipe node in JSON or JSON-LD data."""
    if isinstance(data, list):
        for item in data:
            found = _schema_recipe_node(item)
            if found:
                return found
        return None
    if not isinstance(data, dict):
        return None
    types = data.get("@type") or data.get("type")
    tlist = types if isinstance(types, list) else [types]
    if any(str(t).lower() == "recipe" for t in tlist if t):
        if data.get("recipeIngredient") or data.get("recipeInstructions") or data.get("name"):
            return data
    graph = data.get("@graph")
    if graph:
        found = _schema_recipe_node(graph)
        if found:
            return found
    for key in ("mainEntity", "itemListElement", "hasPart"):
        if data.get(key):
            found = _schema_recipe_node(data[key])
            if found:
                return found
    return None


def _instructions_from_schema(v: Any) -> list[str]:
    out: list[str] = []
    if v is None:
        return out
    if isinstance(v, str):
        parts = [p.strip() for p in re.split(r"\r?\n+", html.unescape(v)) if p.strip()]
        return parts or [v.strip()] if v.strip() else []
    if isinstance(v, dict):
        if v.get("itemListElement"):
            return _instructions_from_schema(v["itemListElement"])
        text = _clean_text(v.get("text") or v.get("name") or "")
        return [text] if text else []
    if isinstance(v, list):
        for item in v:
            out.extend(_instructions_from_schema(item))
    return [s for s in out if s][:60]


def _servings_from_value(v: Any) -> int:
    if isinstance(v, (int, float)) and v > 0:
        return max(1, min(24, int(v)))
    if isinstance(v, list):
        for item in v:
            n = _servings_from_value(item)
            if n > 1:
                return n
    m = re.search(r"\d+", str(v or ""))
    if m:
        try:
            return max(1, min(24, int(m.group(0))))
        except ValueError:
            pass
    return 2


def normalize_recipe(raw: dict[str, Any], *, source: str = "user", source_url: str = "", attribution: str = "") -> dict[str, Any]:
    """Accept Pocket recipe JSON or schema.org Recipe JSON and return a clean recipe."""
    node = _schema_recipe_node(raw)
    schema_mode = node is not None and ("recipeIngredient" in node or "recipeInstructions" in node)
    data = node if schema_mode else raw
    if not isinstance(data, dict):
        raise ValueError("Recipe data must be a JSON object")
    title = _clean_text(data.get("title") or data.get("name"), 160)
    if not title:
        raise ValueError("Recipe needs a title or name")
    desc = _clean_text(data.get("description") or data.get("summary"), 1200)
    ing_raw = data.get("ingredients")
    if ing_raw is None:
        ing_raw = data.get("recipeIngredient") or []
    ingredients: list[dict[str, Any]] = []
    if isinstance(ing_raw, str):
        ing_raw = [x.strip() for x in ing_raw.splitlines() if x.strip()]
    if isinstance(ing_raw, list):
        for entry in ing_raw[:80]:
            if isinstance(entry, dict):
                raw_text = _clean_text(entry.get("raw") or entry.get("text") or entry.get("name") or "")
                item = _clean_text(entry.get("item") or "", 140)
                qty = entry.get("qty")
                unit = _clean_text(entry.get("unit") or "", 30)
                note = _clean_text(entry.get("note") or "", 160)
                if raw_text and (item or qty is not None):
                    parsed = parse_ingredient(raw_text)
                    parsed["item"] = item or parsed["item"]
                    if isinstance(qty, (int, float)):
                        parsed["qty"] = round(float(qty), 4)
                    if unit:
                        parsed["unit"] = unit
                    if note:
                        parsed["note"] = note
                    ingredients.append(parsed)
                elif raw_text:
                    ingredients.append(parse_ingredient(raw_text))
            elif entry:
                ingredients.append(parse_ingredient(_clean_text(entry, 200)))
    steps_src = data.get("steps")
    if steps_src is None:
        steps_src = data.get("recipeInstructions") or data.get("instructions") or []
    if isinstance(steps_src, str):
        steps = [s.strip() for s in re.split(r"\r?\n+", steps_src) if s.strip()]
    else:
        steps = _instructions_from_schema(steps_src)
        if not steps and isinstance(steps_src, list):
            steps = [_clean_text(s, 600) for s in steps_src if s]
    steps = [s for s in steps if s][:60]
    if not ingredients:
        raise ValueError("Recipe needs at least one ingredient")
    if not steps:
        raise ValueError("Recipe needs at least one step")
    tags_src = data.get("tags") or data.get("keywords") or data.get("recipeCategory") or []
    if isinstance(tags_src, str):
        tags = [t.strip().lower() for t in re.split(r"[,;]", tags_src) if t.strip()]
    elif isinstance(tags_src, list):
        tags = []
        for t in tags_src:
            if isinstance(t, list):
                tags.extend(str(x).strip().lower() for x in t if str(x).strip())
            elif t:
                tags.append(str(t).strip().lower())
    else:
        tags = []
    tags = list(dict.fromkeys(t for t in tags if len(t) <= 32))[:12]
    prep = data.get("prep_min")
    cook = data.get("cook_min")
    if prep is None:
        prep = parse_iso_duration(data.get("prepTime")) or 0
    if cook is None:
        cook = parse_iso_duration(data.get("cookTime")) or 0
    try:
        prep_i = max(0, min(600, int(prep or 0)))
    except (TypeError, ValueError):
        prep_i = 0
    try:
        cook_i = max(0, min(600, int(cook or 0)))
    except (TypeError, ValueError):
        cook_i = 0
    subs = data.get("substitutions") if isinstance(data.get("substitutions"), dict) else {}
    clean_subs: dict[str, list[str]] = {}
    for key, vals in list(subs.items())[:40]:
        k = _clean_text(key, 80).lower()
        if not k:
            continue
        if isinstance(vals, str):
            vals = [v.strip() for v in vals.split(",") if v.strip()]
        if isinstance(vals, list):
            clean_subs[k] = [_clean_text(v, 120) for v in vals if _clean_text(v, 120)][:8]
    image = data.get("image") if isinstance(data.get("image"), dict) else {}
    kind = str(image.get("kind") or data.get("image_kind") or "plate")
    if kind not in {"bowl", "plate", "skillet", "pan", "glass", "wrap", "mug", "oven"}:
        kind = "plate"
    emoji = str(image.get("label") or data.get("emoji") or "🍽️")[:8]
    tone = str(image.get("tone") or data.get("tone") or "blue")
    if tone not in {"amber", "gold", "green", "red", "blue", "violet", "orange", "teal"}:
        tone = "blue"
    attr = _clean_text(attribution or data.get("attribution") or "", 300)
    if not attr:
        if schema_mode:
            author = data.get("author")
            if isinstance(author, list):
                author = author[0] if author else ""
            author_name = _clean_text(author.get("name") if isinstance(author, dict) else author, 80)
            publisher = data.get("publisher")
            pub_name = _clean_text(publisher.get("name") if isinstance(publisher, dict) else publisher, 80)
            host = urllib.parse.urlparse(source_url).netloc if source_url else ""
            attr = " · ".join(x for x in [author_name or pub_name, host] if x) or "User-provided URL"
        else:
            attr = "User-provided recipe"
    return {
        "title": title,
        "description": desc,
        "servings": _servings_from_value(data.get("servings") or data.get("recipeYield") or 2),
        "prep_min": prep_i,
        "cook_min": cook_i,
        "tags": tags,
        "ingredients": ingredients,
        "steps": steps,
        "substitutions": clean_subs,
        "image": {"kind": kind, "label": emoji, "tone": tone},
        "source": source if source in {"original", "user", "import"} else "user",
        "source_url": _clean_text(source_url, 500),
        "attribution": attr,
    }


def dedupe_hash(title: str, ingredients: list[dict[str, Any]] | list[str]) -> str:
    names: list[str] = []
    for entry in ingredients or []:
        if isinstance(entry, dict):
            names.append(str(entry.get("item") or entry.get("raw") or "").lower())
        else:
            names.append(parse_ingredient(str(entry)).get("item", "").lower())
    norm_t = re.sub(r"[^a-z0-9]+", " ", str(title or "").lower()).strip()
    norm_items = sorted(re.sub(r"[^a-z0-9]+", " ", n).strip() for n in names if n)
    payload = norm_t + "|" + "|".join(norm_items)
    return hashlib.sha1(payload.encode("utf-8")).hexdigest()


class _JsonLdCollector(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._in_ld = False
        self._buf: list[str] = []
        self.blocks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == "script":
            attr = {k.lower(): (v or "") for k, v in attrs}
            if "ld+json" in attr.get("type", "").lower():
                self._in_ld = True
                self._buf = []

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "script" and self._in_ld:
            self._in_ld = False
            self.blocks.append("".join(self._buf))

    def handle_data(self, data: str) -> None:
        if self._in_ld:
            self._buf.append(data)


RECIPE_CARD_PROMPT = (
    "Read this privately owned recipe card photo (front, back, or both). Transcribe all "
    "visible recipe text accurately and completely: title, servings/yield, prep and cook "
    "times, oven/stove temperatures, every ingredient line with its exact quantity, unit "
    "and item, and every numbered preparation step. Read multi-column cards in logical "
    "recipe order (left column, then right column) and include text printed on or inside "
    "embedded images when it is part of the recipe. Ignore decorative dish photos and "
    "logos. The photo may be rotated or sideways; read it in the correct orientation. "
    "Return plain text only with headings and one item or step per line; no preamble or "
    "commentary. Keep lines separate. Preserve exact amounts, units, temperatures, "
    "timings and step numbers. If a word, number or line is unclear, write [unclear] "
    "beside it. Do not invent missing ingredients, quantities, temperatures, times or "
    "steps. Do not identify people."
)


def extract_pdf_text(data: bytes) -> str:
    """Best-effort text extraction from a user-supplied PDF without new dependencies.

    Supports uncompressed and FlateDecode text streams with Tj/TJ operators.
    Image-only PDFs return empty text and are reported honestly (scan as photo).
    """
    import zlib

    if not data or not data.lstrip().startswith(b"%PDF"):
        raise ValueError("Not a PDF file")
    chunks: list[str] = []
    for m in re.finditer(rb"stream\r?\n(.*?)\r?\n?endstream", data, flags=re.S):
        raw = m.group(1)
        body = raw
        try:
            body = zlib.decompress(raw)
        except Exception:
            try:
                body = zlib.decompress(raw.strip(b"\r\n"))
            except Exception:
                body = raw
        if not body or (b"Tj" not in body and b"TJ" not in body and b"'" not in body):
            continue
        try:
            text = body.decode("latin-1", errors="ignore")
        except Exception:
            continue
        # Extract literal strings and hex strings followed by text operators.
        for sm in re.finditer(r"\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]+>|T\*|Td|TD|Tm|TJ|Tj|'|\"", text):
            tok = sm.group(0)
            if tok in ("TJ", "Tj", "'", '"'):
                # Some PDFs put each line in its own Tj without T*/Td. Keep a
                # soft boundary so words from adjacent show operators do not
                # run together into one unparseable line.
                if chunks and not chunks[-1].endswith(("\n", " ")):
                    chunks.append(" ")
                continue
            if tok in ("T*", "Td", "TD", "Tm"):
                if not chunks or not chunks[-1].endswith("\n"):
                    chunks.append("\n")
                continue
            if tok.startswith("("):
                s = tok[1:-1]
                s = re.sub(r"\\([nrtbf()\\])", lambda mm: {"n": "\n", "r": "\r", "t": "\t", "b": "\b", "f": "\f", "(": "(", ")": ")", "\\": "\\"}.get(mm.group(1), mm.group(1)), s)
                s = re.sub(r"\\([0-7]{1,3})", lambda mm: chr(int(mm.group(1), 8)), s)
                chunks.append(s)
            elif tok.startswith("<"):
                hexs = re.sub(r"[^0-9A-Fa-f]", "", tok[1:-1])
                if len(hexs) >= 4 and len(hexs) % 4 == 0:
                    try:
                        chunks.append(bytes.fromhex(hexs).decode("utf-16-be", errors="ignore"))
                    except Exception:
                        pass
                elif hexs:
                    try:
                        chunks.append(bytes.fromhex(hexs).decode("latin-1", errors="ignore"))
                    except Exception:
                        pass
    text_out = "".join(chunks)
    text_out = re.sub(r"[ \t]+", " ", text_out)
    text_out = re.sub(r"\n\s*\n+", "\n", text_out).strip()
    return text_out[:120000]


_CARD_HEADING_RE = r"^(?:ingredients|what you need|you will need|shopping list|instructions?|steps?|directions?|method|preparation|how to make(?: it)?|cooking instructions?|notes?|tips?|chef'?s? notes?|serve with)\b[:\s]*$"


def clean_transcription_text(text: str, *, from_ocr: bool = False) -> str:
    """Normalize OCR/vision transcription text for an editable draft.

    Removes code fences, page markers, empty/decorative OCR lines and common
    OCR unit/mixed-number confusions. It never adds missing recipe values.
    """
    raw = (text or "").replace("\r\n", "\n").replace("\r", "\n")
    raw = raw.replace("```", "")
    if from_ocr:
        # Common Tesseract confusion on recipe cards: "1.1/2" for "1 1/2" and
        # "Ib" for "lb". Keep the rest of the reading untouched and editable.
        raw = re.sub(r"(?<=\d)\.(?=\d/\d)", " ", raw)
        raw = re.sub(r"\b(\d+(?:\s*/\s*\d+)?)\s+Ib\b", r"\1 lb", raw, flags=re.I)
    lines: list[str] = []
    for ln in raw.split("\n"):
        ln = ln.strip()
        if not ln:
            continue
        if re.match(r"^\[\[page\b|^---\s*page\b", ln, re.I):
            continue
        # Drop common vision preamble lines before the actual card text.
        if re.match(r"^(?:here is|here's|transcription|recipe transcription|the transcription)\b", ln, re.I) and len(ln) < 100:
            continue
        if re.match(r"^(?:sure|certainly|of course)[,!.]", ln, re.I) and len(ln) < 100:
            continue
        ln = re.sub(r"^[\s|•·*>\-–—]+\s*", "", ln)
        ln = re.sub(r"\s*[|\\]+\s*$", "", ln)
        ln = re.sub(r"[ \t]+", " ", ln).strip()
        if not ln:
            continue
        # Keep [unclear] notes and normal text; skip decorative/photo glyph noise.
        alnum = sum(1 for c in ln if c.isalnum())
        if alnum < 2:
            continue
        # Split headings that share a line with content: "Ingredients: 2 cups flour".
        m = re.match(r"^(ingredients|directions|instructions|steps|method|preparation|notes?|tips?)\s*:\s*(.+)$", ln, re.I)
        if m:
            lines.append(m.group(1).title())
            lines.append(m.group(2).strip())
            continue
        # Split two headings that OCR placed on one line: "Ingredients Directions".
        if re.match(r"^(?:ingredients|directions|instructions|steps)\s+(?:ingredients|directions|instructions|steps)$", ln, re.I):
            for part in ln.split():
                lines.append(part.title())
            continue
        lines.append(ln)
    return "\n".join(lines)


def _recipe_structure_score(parsed: dict[str, Any], text: str, *, is_vision: bool = False) -> float:
    d = (parsed or {}).get("draft") or {}
    score = 0.0
    score += 4.0 * len(d.get("ingredients") or [])
    score += 3.0 * len(d.get("steps") or [])
    if d.get("title") and d.get("title") != "Scanned recipe card":
        score += 4.0
    if d.get("temperatures"):
        score += 3.0
    if d.get("timings"):
        score += 2.0
    score += min(len((text or "").strip()) / 120.0, 8.0)
    if is_vision and d.get("ingredients") and d.get("steps"):
        score += 3.0
    return score


def _has_servings_text(text: str) -> bool:
    return bool(re.search(r"\b(?:serves?|servings?|yield)\s*[:\-]?\s*\d{1,2}\b", (text or "").lower()))


_STOP_WORDS = {"large", "small", "medium", "fresh", "chopped", "diced", "sliced", "minced", "ground", "cut", "into", "and", "the", "with", "for", "optional"}


def _ingredient_tokens(raw: str) -> set[str]:
    low = re.sub(r"[^a-z\s]", " ", str(raw or "").lower())
    return {w for w in low.split() if len(w) >= 3 and w not in _STOP_WORDS}


def _ingredient_amount(ing: dict[str, Any]) -> tuple[float | None, str]:
    qty = ing.get("qty")
    try:
        q = float(qty) if qty is not None else None
    except (TypeError, ValueError):
        q = None
    return q, str(ing.get("unit") or "").lower()


def _scan_description(temperatures: list[str], timings: list[dict[str, Any]]) -> str:
    bits = ["Scanned from a privately owned recipe card."]
    if temperatures:
        bits.append("Temperatures: " + ", ".join(temperatures) + ".")
    if timings:
        bits.append("Timings: " + "; ".join(str(t.get("text") or "") for t in timings) + ".")
    return " ".join(bits)[:1200]


def reconcile_recipe_card_texts(
    vision_text: str,
    ocr_text: str,
    *,
    attribution: str = "User-provided recipe card",
) -> dict[str, Any]:
    """Pick/merge vision and OCR readings without inventing missing values.

    Vision handles multi-column order, embedded images and messy photos. OCR
    preserves exact printed strings. Conflicts (amounts, temperatures, times,
    servings, step counts) and OCR-only ingredients are flagged for correction.
    """
    import copy

    vtext = clean_transcription_text(vision_text, from_ocr=False)
    otext = clean_transcription_text(ocr_text, from_ocr=True)
    parsed_v = parsed_o = None
    err_v = err_o = ""
    if vtext:
        try:
            parsed_v = parse_recipe_card_text(vtext, attribution=attribution)
        except ValueError as e:
            err_v = str(e)
    if otext:
        try:
            parsed_o = parse_recipe_card_text(otext, attribution=attribution)
        except ValueError as e:
            err_o = str(e)
    if parsed_v is None and parsed_o is None:
        raise ValueError("No readable recipe text found on the card" + (f" ({err_v or err_o})" if (err_v or err_o) else ""))
    score_v = _recipe_structure_score(parsed_v, vtext, is_vision=True) if parsed_v else -1.0
    score_o = _recipe_structure_score(parsed_o, otext, is_vision=False) if parsed_o else -1.0
    chosen = parsed_v if score_v >= score_o else parsed_o
    other = parsed_o if chosen is parsed_v else parsed_v
    chosen_text = vtext if chosen is parsed_v else otext
    other_text = otext if chosen is parsed_v else vtext
    primary_source = "vision" if chosen is parsed_v else "ocr"
    draft = copy.deepcopy(chosen["draft"])
    uncertain: list[str] = list(chosen.get("uncertain") or [])

    def flag(msg: str) -> None:
        if msg and msg not in uncertain:
            uncertain.append(msg)

    if other:
        od = other["draft"]
        # Fill fields the primary missed from the other reading, with a flag.
        if draft.get("title") in ("", "Scanned recipe card") and od.get("title") and od["title"] != "Scanned recipe card":
            draft["title"] = od["title"]
            flag("Title was taken from the other reading — check spelling.")
        if not draft.get("ingredients") and od.get("ingredients"):
            draft["ingredients"] = copy.deepcopy(od["ingredients"])
            flag("Ingredients were taken from the other reading — check amounts.")
        if not draft.get("steps") and od.get("steps"):
            draft["steps"] = copy.deepcopy(od["steps"])
            flag("Steps were taken from the other reading — check order and numbers.")
        if not _has_servings_text(chosen_text) and _has_servings_text(other_text):
            draft["servings"] = od.get("servings") or draft.get("servings")
            flag(f"Servings were filled from the other reading ({draft['servings']}) — confirm.")
        elif _has_servings_text(chosen_text) and _has_servings_text(other_text) and draft.get("servings") != od.get("servings"):
            flag(f"Servings differ between readings ({draft.get('servings')} vs {od.get('servings')}) — check the card.")
        for key, label in (("prep_min", "Prep time"), ("cook_min", "Cook time")):
            if not draft.get(key) and od.get(key):
                draft[key] = int(od[key])
                flag(f"{label} was filled from the other reading ({draft[key]} min) — confirm.")
            elif draft.get(key) and od.get(key) and int(draft[key]) != int(od[key]):
                flag(f"{label} differs between readings ({draft[key]} min vs {od[key]} min) — check the card.")

        # Temperatures: compare normalized sets.
        tv = {str(x).replace(" ", "").upper() for x in (parsed_v["draft"].get("temperatures") or [])} if parsed_v else set()
        to = {str(x).replace(" ", "").upper() for x in (parsed_o["draft"].get("temperatures") or [])} if parsed_o else set()
        if tv and to and tv != to:
            flag(f"Temperatures differ between readings ({', '.join(sorted(tv))} vs {', '.join(sorted(to))}) — check the card.")

        # Ingredients: flag OCR-only lines and conflicting quantities.
        chosen_ings = draft.get("ingredients") or []
        for oi in od.get("ingredients") or []:
            if oi.get("group"):
                continue
            otoks = _ingredient_tokens(oi.get("raw") or oi.get("item") or "")
            if not otoks:
                continue
            match = None
            best = 0.0
            for ci in chosen_ings:
                ctoks = _ingredient_tokens(ci.get("raw") or ci.get("item") or "")
                if not ctoks:
                    continue
                overlap = len(otoks & ctoks) / max(1, len(otoks | ctoks))
                if overlap > best:
                    best, match = overlap, ci
            if match is None or best < 0.32:
                if oi.get("qty") is not None or len(otoks) >= 2:
                    item = copy.deepcopy(oi)
                    item["source"] = "ocr" if primary_source == "vision" else "vision"
                    item["uncertain"] = True
                    draft.setdefault("ingredients", []).append(item)
                    flag(f"Other reading found an ingredient not in the chosen transcription: {oi.get('raw') or oi.get('item')} — check the card.")
            else:
                q1, u1 = _ingredient_amount(match)
                q2, u2 = _ingredient_amount(oi)
                if q1 is not None and q2 is not None and (abs(q1 - q2) > 0.011 or (u1 and u2 and u1 != u2)):
                    flag(f"Ingredient amount differs between readings ({match.get('raw')} vs {oi.get('raw')}) — check the card.")
                elif q2 is not None and q1 is None:
                    flag(f"Other reading shows a quantity for {oi.get('item') or oi.get('raw')} that is missing from the chosen transcription — check the card.")

        # Step-count mismatch.
        if draft.get("steps") and od.get("steps") and len(draft["steps"]) != len(od["steps"]):
            flag(f"Step count differs between readings ({len(draft['steps'])} vs {len(od['steps'])}) — check for a missing or extra step.")

    draft["description"] = _scan_description(draft.get("temperatures") or [], draft.get("timings") or [])
    return {
        "draft": draft,
        "uncertain": list(dict.fromkeys(uncertain))[:32],
        "sources": {
            "vision": bool(vtext),
            "ocr": bool(otext),
            "primary": primary_source,
            "vision_score": round(score_v, 1),
            "ocr_score": round(score_o, 1),
        },
    }


def parse_recipe_card_text(text: str, *, attribution: str = "User-provided recipe card") -> dict[str, Any]:
    """Parse OCR/PDF/vision text from a privately owned recipe card into an editable draft.

    Returns a draft with title, ingredients, steps, servings, temperatures,
    timings and an explicit list of uncertain readings the user can correct
    before saving. Never invents missing measurements; ambiguous items are flagged.
    Handles multi-column text (one column per block), front/back text joined by
    page order, numbered steps on one line and ingredient group headings.
    """
    raw = clean_transcription_text(text, from_ocr=False)
    lines = [ln for ln in raw.split("\n") if ln]
    uncertain: list[str] = []
    if not lines:
        raise ValueError("No readable text found on the recipe card")

    heading_map = {
        "ingredients": r"^(?:ingredients|what you need|you will need|shopping list)\b[:\s]*$",
        "steps": r"^(?:instructions?|steps?|directions?|method|preparation|how to make(?: it)?|cooking instructions?)\b[:\s]*$",
        "notes": r"^(?:notes?|tips?|chef'?s? notes?|serve with)\b[:\s]*$",
    }

    def _heading(ln: str) -> str | None:
        low = re.sub(r"[:\\.]+$", "", ln.strip().lower())
        for key, pat in heading_map.items():
            if re.match(pat, low):
                return key
        # A back-side card may repeat the title as "Recipe Name — Directions".
        tail = re.match(r"^.{3,100}?\s[—–-]\s*(ingredients|directions|instructions|steps|method|preparation|notes?|tips?)$", low)
        if tail:
            word = tail.group(1)
            if word.startswith("ingredient"):
                return "ingredients"
            if word.startswith(("direction", "instruction", "step", "method", "preparation")):
                return "steps"
            return "notes"
        return None

    title = ""
    heading_positions: dict[str, int] = {}
    for i, ln in enumerate(lines):
        h = _heading(ln)
        if h and h not in heading_positions:
            heading_positions[h] = i
    # First short non-heading line before ingredients/steps is the title.
    first_section = min(heading_positions.values()) if heading_positions else len(lines)
    for i in range(first_section):
        ln = lines[i]
        if _heading(ln):
            continue
        if re.match(r"^(hello\s*fresh|hellofresh|recipe card|recipe)\b", ln.lower()) and len(ln) < 32:
            continue
        if 3 <= len(ln) <= 100 and len(ln.split()) <= 16:
            title = re.sub(r"^[|]+|[|\\]+$", "", ln).strip(" -–—|•")
            break
    if not title:
        title = "Scanned recipe card"
        uncertain.append("Title was not clear — enter the recipe title.")

    full_low = " ".join(lines).lower()
    if re.search(r"\[unclear\]|\bunclear\b|\billegible\b|\bnot legible\b|\bblurry\b", full_low):
        uncertain.append("The card has unclear or blurry text — compare flagged lines with the card.")

    def _section_lines(key: str) -> list[str]:
        if key not in heading_positions:
            return []
        start = heading_positions[key] + 1
        ends = [p for p in heading_positions.values() if p > heading_positions[key]]
        end = min(ends) if ends else len(lines)
        return lines[start:end]

    def _is_group_heading(ln: str) -> bool:
        return bool(re.match(r"^for\s+(?:the\s+)?.{2,60}?:$", ln.strip(), re.I)) and not re.search(r"\d", ln)

    ing_lines = _section_lines("ingredients")
    step_lines = _section_lines("steps")
    if not ing_lines:
        # Heuristic: quantity-led lines before the first step heading or numbered step.
        step_start = heading_positions.get("steps", len(lines))
        for ln in lines[:step_start]:
            if _heading(ln) or ln.lower() == title.lower():
                continue
            if _is_group_heading(ln):
                ing_lines.append(ln)
            elif re.match(r"^\d+[\d\s/.,-]*\s*(?:cups?|tbsp|tsp|oz|lb|g|kg|ml|l|cloves?|cans?|pkg|packages?|slices?|pieces?|large|small|medium|eggs?|onions?)\b", ln, re.I) or re.match(r"^[•·\-]\s*\S", ln):
                ing_lines.append(ln)
        if not ing_lines:
            uncertain.append("Ingredients heading was not found — check the ingredients list.")
    if not step_lines:
        # Heuristic: numbered lines or sentence lines after ingredients.
        for ln in lines:
            if re.match(r"^\d+[\).:]\s+\S", ln):
                step_lines.append(ln)
        if not step_lines:
            uncertain.append("Steps heading was not found — add the preparation steps.")

    # Split a single line that contains several numbered steps (common in OCR).
    expanded_steps: list[str] = []
    step_numbers: list[int] = []
    for ln in step_lines:
        if _heading(ln) or _is_group_heading(ln):
            continue
        parts = re.split(r"(?<=[.!?;])\s+(?=\d{1,2}[\).:]\s+\S)", ln)
        for part in parts:
            part = part.strip()
            if not part:
                continue
            mstep = re.match(r"^(\d{1,2})[\).:]\s+(.*)$", part)
            if mstep:
                step_numbers.append(int(mstep.group(1)))
            expanded_steps.append(part)

    def _clean_step(ln: str) -> str:
        return re.sub(r"^\d{1,2}[\).:]\s*", "", ln).strip(" •-–—")

    ingredients: list[dict[str, Any]] = []
    for ln in ing_lines[:100]:
        ln = ln.strip(" •-–—")
        if not ln:
            continue
        if _is_group_heading(ln):
            group = parse_ingredient(ln)
            group["item"] = ln.rstrip(":").strip()
            group["group"] = True
            ingredients.append(group)
            continue
        if "[unclear]" in ln.lower():
            uncertain.append(f"Check ingredient: {ln}")
            ln = re.sub(r"\s*\[unclear\]\s*", " ", ln, flags=re.I).strip()
        parsed = parse_ingredient(ln)
        if not parsed.get("qty") and not re.search(r"\b(to taste|pinch|dash|handful|optional)\b", ln, re.I):
            parsed["uncertain"] = True
            uncertain.append(f"No clear quantity for: {parsed.get('item') or ln}")
        if re.search(r"\d+\s*(?:-|to)\s*\d+", ln, re.I):
            parsed["uncertain"] = True
            uncertain.append(f"Amount is a range — check quantity: {ln}")
        ingredients.append(parsed)
    steps = [_clean_step(ln) for ln in expanded_steps if _clean_step(ln)]
    for si, st in enumerate(steps):
        if "[unclear]" in st.lower():
            st = re.sub(r"\s*\[unclear\]\s*", " ", st, flags=re.I).strip()
            steps[si] = st
            uncertain.append(f"Check step {si + 1}: {st}")
    steps = steps[:60]
    if step_numbers:
        expected = list(range(1, len(step_numbers) + 1))
        if step_numbers != expected:
            uncertain.append(
                "Step numbers were read as " + ", ".join(str(n) for n in step_numbers) + " — check for a missing, repeated or out-of-order step."
            )
    if not ingredients:
        uncertain.append("No ingredients were read — type or correct them before saving.")
    if not steps:
        uncertain.append("No steps were read — type or correct them before saving.")

    settings: dict[str, Any] = {"servings": None, "prep_min": None, "cook_min": None}
    m = re.search(r"\b(?:serves?|servings?|yield)\s*[:\-]?\s*(\d{1,2})\b", full_low)
    if m:
        settings["servings"] = max(1, min(24, int(m.group(1))))
    else:
        settings["servings"] = 2
        uncertain.append("Servings were not found — confirm the number of servings.")

    def _minutes_from(fragment: str) -> int | None:
        hm = re.search(r"(\d+)\s*(?:hours?|hrs?)\b", fragment)
        mm = re.search(r"(\d+)\s*(?:minutes?|mins?)\b", fragment)
        total = 0
        if hm:
            total += int(hm.group(1)) * 60
        if mm:
            total += int(mm.group(1))
        return total or None

    prep = re.search(r"\bprep(?:aration)?(?:\s+time)?\s*[:\-]?\s*([^.\n;]{1,40})", full_low)
    if prep and _minutes_from(prep.group(1)):
        settings["prep_min"] = _minutes_from(prep.group(1))
    cook = re.search(r"\b(?:cook(?:ing)?|bake|baking|roast|total)(?:\s+time)?\s*[:\-]?\s*([^.\n;]{1,40})", full_low)
    if cook and _minutes_from(cook.group(1)):
        settings["cook_min"] = _minutes_from(cook.group(1))

    temperatures: list[str] = []
    for tm in re.finditer(r"(?<!\d)(\d{2,3})\s*°\s*([FCfc])?\b|\b(\d{2,3})\s*degrees?\s*(fahrenheit|celsius|[FC])?\b|(?<!\d)(\d{2,3})\s+([FC])\b", raw, re.I):
        num = tm.group(1) or tm.group(3) or tm.group(5)
        unit = (tm.group(2) or tm.group(4) or tm.group(6) or "").upper()[:1]
        if not num:
            continue
        n = int(num)
        if n < 90 or n > 900:
            continue
        if not unit:
            unit = "F"  # U.S. recipe cards default to Fahrenheit; still flagged.
            uncertain.append(f"Oven temperature {n} has no unit — confirm °F or °C.")
        label = f"{n}°{unit}"
        if label not in temperatures:
            temperatures.append(label)

    timings: list[dict[str, Any]] = []
    timing_re = re.compile(
        r"\b(bake|cook|simmer|boil|roast|grill|microwave|air\s*fry|prep|total|rest|chill)\b"
        r"[^.\n]{0,35}?((?:\d+(?:\s*(?:-|to)\s*\d+)?)\s*(?:hours?|hrs?|minutes?|mins?)"
        r"(?:\s*(?:and\s*)?\d+(?:\s*(?:-|to)\s*\d+)?\s*(?:minutes?|mins?))?)",
        re.I,
    )
    for tm in timing_re.finditer(raw):
        phrase = tm.group(2).strip()
        mins = _minutes_from(phrase)
        # For a range like "25 to 30 minutes", use the upper number for cook_min.
        nums = [int(x) for x in re.findall(r"\d+", phrase)]
        if re.search(r"\b(?:hours?|hrs?)\b", phrase, re.I):
            # Sum hour + optional minute part, taking upper bounds for ranges.
            hnums = [int(x) for x in re.findall(r"(\d+)\s*(?:hours?|hrs?)\b", phrase, re.I)]
            mnums = [int(x) for x in re.findall(r"(\d+)\s*(?:minutes?|mins?)\b", phrase, re.I)]
            mins = (max(hnums) if hnums else 0) * 60 + (max(mnums) if mnums else 0)
        elif nums:
            mins = max(nums)
        if mins and mins > 0:
            timings.append({"label": tm.group(1).strip().title(), "minutes": int(mins), "text": tm.group(0).strip()})
            if tm.group(1).lower() in ("bake", "roast", "cook", "simmer", "boil") and not settings["cook_min"]:
                settings["cook_min"] = int(mins)
        if re.search(r"\d+\s*(?:-|to)\s*\d+", phrase, re.I):
            uncertain.append(f"Timing is a range — confirm the minutes: {tm.group(0).strip()}")
    # De-duplicate timings by label+minimum
    seen_t: set[tuple[str, int]] = set()
    uniq_t: list[dict[str, Any]] = []
    for t in timings:
        key = (t["label"], t["minutes"])
        if key not in seen_t:
            seen_t.add(key)
            uniq_t.append(t)
    timings = uniq_t[:12]
    if re.search(r"\bmin\b|\bminute", full_low) and not settings["cook_min"] and not settings["prep_min"]:
        uncertain.append("No clear prep or cook time was found — confirm the timings.")

    tags = ["scanned"]
    if temperatures:
        tags.append(re.sub(r"[^a-z0-9]+", "", temperatures[0].lower()))

    draft = {
        "title": title[:160],
        "description": _scan_description(temperatures, timings),
        "servings": settings["servings"],
        "prep_min": int(settings["prep_min"] or 0),
        "cook_min": int(settings["cook_min"] or 0),
        "tags": tags[:12],
        "ingredients": ingredients,
        "steps": steps,
        "temperatures": temperatures,
        "timings": timings,
        "attribution": (attribution or "User-provided scanned recipe card")[:300],
        "source": "import",
    }
    return {"draft": draft, "uncertain": list(dict.fromkeys(uncertain))[:24]}


def parse_recipe_payload(text: str, *, content_type: str = "", source_url: str = "", attribution: str = "") -> dict[str, Any]:
    """Parse a Pocket recipe card or an HTML page with schema.org Recipe JSON-LD."""
    if not text or not text.strip():
        raise ValueError("Empty recipe content")
    if len(text) > 2_000_000:
        raise ValueError("Recipe content is too large")
    ct = (content_type or "").lower()
    stripped = text.lstrip()
    json_candidates: list[str] = []
    if "json" in ct or stripped.startswith("{") or stripped.startswith("["):
        json_candidates = [text]
    else:
        collector = _JsonLdCollector()
        try:
            collector.feed(text)
        except Exception:
            pass
        json_candidates = collector.blocks[:20]
    last_err: Exception | None = None
    for candidate in json_candidates:
        try:
            data = json.loads(candidate)
        except (TypeError, ValueError) as e:
            last_err = e
            continue
        node = _schema_recipe_node(data)
        if node is None:
            # Plain Pocket recipe JSON (not schema.org JSON-LD).
            if isinstance(data, dict):
                looks_like_recipe = bool(data.get("title") or data.get("name")) and bool(
                    data.get("ingredients") or data.get("recipeIngredient")
                )
                if looks_like_recipe:
                    return normalize_recipe(data, source="import", source_url=source_url, attribution=attribution)
            continue
        recipe = normalize_recipe(node, source="import", source_url=source_url, attribution=attribution)
        return recipe
    # Plain Pocket JSON error messages are clearer than JSON-LD misses.
    if json_candidates and last_err is not None:
        raise ValueError("Could not parse recipe JSON: " + str(last_err)[:120])
    raise ValueError("No recipe JSON or schema.org Recipe JSON-LD found")


def _reject_private_host(host: str) -> None:
    h = (host or "").strip().lower()
    if not h:
        raise ValueError("Recipe URL needs a host")
    if h in {"localhost", "localhost.localdomain"} or h.endswith(".local") or h.endswith(".internal"):
        raise ValueError("Recipe import only allows public http(s) URLs")
    try:
        infos = socket.getaddrinfo(h, None)
    except socket.gaierror as e:
        raise ValueError("Could not resolve recipe host: " + h) from e
    for info in infos:
        addr = info[4][0]
        try:
            ip = ipaddress.ip_address(addr.split("%")[0])
        except ValueError:
            continue
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified:
            raise ValueError("Recipe import only allows public http(s) URLs (private/LAN hosts are blocked)")


def fetch_recipe_url(url: str) -> tuple[bytes, str, str]:
    """Fetch a recipe URL with SSRF protection, timeout and size limit."""
    parsed = urllib.parse.urlparse(str(url or "").strip())
    if parsed.scheme not in {"http", "https"}:
        raise ValueError("Recipe URL must start with http:// or https://")
    _reject_private_host(parsed.hostname or "")
    if _FETCHER is not None:
        return _FETCHER(url)
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "PocketCompanion/2.3 recipe-import (user requested)",
            "Accept": "application/json, text/html;q=0.9",
        },
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        ctype = resp.headers.get("Content-Type", "")
        max_bytes = 2_000_000
        data = resp.read(max_bytes + 1)
        if len(data) > max_bytes:
            raise ValueError("Recipe page is larger than 2 MB")
        final_url = resp.geturl() or url
    return data, ctype, final_url


# ---------------------------------------------------------------------------
# Substitutions
# ---------------------------------------------------------------------------

COMMON_SUBSTITUTIONS: list[dict[str, Any]] = [
    {"ingredient": "butter", "swaps": ["Olive oil (¾ the amount)", "Coconut oil", "Margarine"]},
    {"ingredient": "milk", "swaps": ["Oat milk", "Almond milk", "Soy milk", "Water + 1 tbsp milk powder"]},
    {"ingredient": "eggs", "swaps": ["Flax egg (1 tbsp ground flax + 3 tbsp water)", "Applesauce (¼ cup per egg)", "Commercial egg replacer"]},
    {"ingredient": "flour", "swaps": ["Gluten-free 1:1 baking blend", "Whole-wheat flour", "Oat flour (by weight)"]},
    {"ingredient": "sugar", "swaps": ["Honey (¾ amount, lower liquid)", "Maple syrup", "Brown sugar"]},
    {"ingredient": "lemon", "swaps": ["Lime", "1 tbsp white vinegar per ½ lemon"]},
    {"ingredient": "garlic", "swaps": ["⅛ tsp garlic powder per clove", "Shallot"]},
    {"ingredient": "onion", "swaps": ["Shallot", "Leek (white part)", "Onion powder (1 tbsp per onion)"]},
    {"ingredient": "vegetable broth", "swaps": ["Chicken broth", "Water + 1 tsp bouillon paste"]},
    {"ingredient": "cream", "swaps": ["Coconut cream", "Oat cream", "Evaporated milk"]},
    {"ingredient": "soy sauce", "swaps": ["Tamari (gluten-free)", "Coconut aminos"]},
    {"ingredient": "parmesan", "swaps": ["Nutritional yeast", "Pecorino", "Aged white cheddar"]},
    {"ingredient": "pasta", "swaps": ["Gluten-free pasta", "Zucchini noodles", "Rice noodles"]},
    {"ingredient": "rice", "swaps": ["Quinoa", "Cauliflower rice", "Barley"]},
    {"ingredient": "yogurt", "swaps": ["Coconut yogurt", "Skyr", "Sour cream"]},
    {"ingredient": "tahini", "swaps": ["Peanut butter (if no allergy)", "Sunflower seed butter"]},
    {"ingredient": "chickpeas", "swaps": ["White beans", "Lentils", "Green peas"]},
    {"ingredient": "spinach", "swaps": ["Kale", "Swiss chard", "Frozen spinach (thawed, squeezed)"]},
    {"ingredient": "honey", "swaps": ["Maple syrup", "Agave syrup", "Brown sugar"]},
    {"ingredient": "salmon fillets", "swaps": ["Trout fillets", "Firm tofu slabs"]},
]


# ---------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------

def _connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def _ensure(path_key: str | None = None) -> None:
    key = path_key or str(DB_PATH)
    if key in _initialized and DB_PATH.exists():
        with _lock:
            conn = _connect()
            try:
                if conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='recipes'").fetchone():
                    return
            finally:
                conn.close()
    with _lock:
        conn = _connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS life_prefs (
                    profile_id TEXT NOT NULL,
                    device_id TEXT NOT NULL,
                    prefs_json TEXT NOT NULL DEFAULT '{}',
                    updated_at REAL NOT NULL,
                    PRIMARY KEY (profile_id, device_id)
                );
                CREATE TABLE IF NOT EXISTS life_state (
                    profile_id TEXT NOT NULL,
                    mode_id TEXT NOT NULL,
                    key TEXT NOT NULL,
                    value_json TEXT NOT NULL DEFAULT 'null',
                    device_id TEXT NOT NULL DEFAULT '',
                    updated_at REAL NOT NULL,
                    PRIMARY KEY (profile_id, mode_id, key)
                );
                CREATE TABLE IF NOT EXISTS recipes (
                    id TEXT PRIMARY KEY,
                    profile_id TEXT NOT NULL DEFAULT 'default',
                    is_example INTEGER NOT NULL DEFAULT 0,
                    source TEXT NOT NULL DEFAULT 'user',
                    source_url TEXT NOT NULL DEFAULT '',
                    attribution TEXT NOT NULL DEFAULT '',
                    title TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    servings INTEGER NOT NULL DEFAULT 2,
                    prep_min INTEGER NOT NULL DEFAULT 0,
                    cook_min INTEGER NOT NULL DEFAULT 0,
                    tags_json TEXT NOT NULL DEFAULT '[]',
                    ingredients_json TEXT NOT NULL DEFAULT '[]',
                    steps_json TEXT NOT NULL DEFAULT '[]',
                    substitutions_json TEXT NOT NULL DEFAULT '{}',
                    image_json TEXT NOT NULL DEFAULT '{}',
                    dedupe_hash TEXT NOT NULL DEFAULT '',
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS recipe_favorites (
                    profile_id TEXT NOT NULL,
                    recipe_id TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    PRIMARY KEY (profile_id, recipe_id)
                );
                """
            )
            conn.commit()
            _seed_examples(conn)
            conn.commit()
        finally:
            conn.close()
        _initialized.add(key)


def init_db() -> None:
    _ensure()


def _seed_examples(conn: sqlite3.Connection) -> None:
    now = time.time()
    for r in EXAMPLE_RECIPES:
        rid = "example-" + r["slug"]
        exists = conn.execute("SELECT 1 FROM recipes WHERE id=?", (rid,)).fetchone()
        if exists:
            continue
        resolved = [_resolve_ingredient(i) for i in r["ingredients"]]
        h = dedupe_hash(r["title"], resolved)
        conn.execute(
            """INSERT OR IGNORE INTO recipes
            (id, profile_id, is_example, source, source_url, attribution, title, description,
             servings, prep_min, cook_min, tags_json, ingredients_json, steps_json,
             substitutions_json, image_json, dedupe_hash, created_at, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                rid, "__examples__", 1, "original", "", "Pocket Companion original recipe (CC0 1.0)",
                r["title"], r["description"], r["servings"], r["prep_min"], r["cook_min"],
                json.dumps(r["tags"]), json.dumps(resolved), json.dumps(r["steps"]),
                json.dumps(r["substitutions"]), json.dumps(r["image"]), h, now, now,
            ),
        )


def _row_to_recipe(row: sqlite3.Row, favorite: bool = False) -> dict[str, Any]:
    return {
        "id": row["id"],
        "is_example": bool(row["is_example"]),
        "source": row["source"],
        "source_url": row["source_url"],
        "attribution": row["attribution"],
        "title": row["title"],
        "description": row["description"],
        "servings": row["servings"],
        "prep_min": row["prep_min"],
        "cook_min": row["cook_min"],
        "tags": json.loads(row["tags_json"] or "[]"),
        "ingredients": json.loads(row["ingredients_json"] or "[]"),
        "steps": json.loads(row["steps_json"] or "[]"),
        "substitutions": json.loads(row["substitutions_json"] or "{}"),
        "image": json.loads(row["image_json"] or "{}"),
        "favorite": bool(favorite),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _profile(profile_id: str | None) -> str:
    p = str(profile_id or "default").strip()[:80]
    return p or "default"


# ---------------------------------------------------------------------------
# Preferences and state
# ---------------------------------------------------------------------------

def get_prefs(profile_id: str, device_id: str) -> dict[str, Any]:
    _ensure()
    with _lock:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT prefs_json, updated_at FROM life_prefs WHERE profile_id=? AND device_id=?",
                (_profile(profile_id), str(device_id or "desktop")[:80]),
            ).fetchone()
            if not row:
                return {"prefs": {}, "updated_at": 0}
            try:
                prefs = json.loads(row["prefs_json"] or "{}")
            except ValueError:
                prefs = {}
            return {"prefs": prefs, "updated_at": row["updated_at"]}
        finally:
            conn.close()


def save_prefs(profile_id: str, device_id: str, prefs: Any) -> dict[str, Any]:
    if not isinstance(prefs, dict):
        raise ValueError("prefs must be an object")
    raw = json.dumps(prefs)
    if len(raw) > 32_000:
        raise ValueError("prefs payload is too large")
    now = time.time()
    prefs = dict(prefs)
    prefs["updatedAt"] = now
    raw = json.dumps(prefs)
    _ensure()
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                """INSERT INTO life_prefs(profile_id, device_id, prefs_json, updated_at)
                VALUES (?,?,?,?) ON CONFLICT(profile_id, device_id)
                DO UPDATE SET prefs_json=excluded.prefs_json, updated_at=excluded.updated_at""",
                (_profile(profile_id), str(device_id or "desktop")[:80], raw, now),
            )
            conn.commit()
        finally:
            conn.close()
    return {"ok": True, "prefs": prefs, "updated_at": now}


def _valid_mode(mode_id: str) -> str:
    m = str(mode_id or "").strip()
    if not re.fullmatch(r"[a-z0-9_-]{1,40}", m):
        raise ValueError("Invalid mode_id")
    return m


def get_state(profile_id: str, mode_id: str) -> dict[str, Any]:
    m = _valid_mode(mode_id)
    _ensure()
    with _lock:
        conn = _connect()
        try:
            rows = conn.execute(
                "SELECT key, value_json, updated_at FROM life_state WHERE profile_id=? AND mode_id=?",
                (_profile(profile_id), m),
            ).fetchall()
            values: dict[str, Any] = {}
            latest = 0.0
            for row in rows:
                try:
                    values[row["key"]] = json.loads(row["value_json"])
                except ValueError:
                    continue
                latest = max(latest, row["updated_at"])
            return {"profile_id": _profile(profile_id), "mode_id": m, "values": values, "updated_at": latest}
        finally:
            conn.close()


def set_state(profile_id: str, mode_id: str, key: str, value: Any, device_id: str = "") -> dict[str, Any]:
    m = _valid_mode(mode_id)
    k = str(key or "").strip()
    if not k or len(k) > 120:
        raise ValueError("State key must be 1-120 characters")
    raw = json.dumps(value)
    if len(raw) > 65_536:
        raise ValueError("State value is too large (64 KB limit)")
    now = time.time()
    _ensure()
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                """INSERT INTO life_state(profile_id, mode_id, key, value_json, device_id, updated_at)
                VALUES (?,?,?,?,?,?) ON CONFLICT(profile_id, mode_id, key)
                DO UPDATE SET value_json=excluded.value_json, device_id=excluded.device_id, updated_at=excluded.updated_at""",
                (_profile(profile_id), m, k, raw, str(device_id or "")[:80], now),
            )
            conn.commit()
        finally:
            conn.close()
    return {"ok": True, "mode_id": m, "key": k, "updated_at": now}


def delete_state(profile_id: str, mode_id: str, key: str) -> dict[str, Any]:
    m = _valid_mode(mode_id)
    _ensure()
    with _lock:
        conn = _connect()
        try:
            cur = conn.execute(
                "DELETE FROM life_state WHERE profile_id=? AND mode_id=? AND key=?",
                (_profile(profile_id), m, str(key)),
            )
            conn.commit()
            return {"ok": True, "deleted": cur.rowcount > 0}
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# Recipes
# ---------------------------------------------------------------------------

def _favorite_ids(conn: sqlite3.Connection, profile_id: str) -> set[str]:
    rows = conn.execute("SELECT recipe_id FROM recipe_favorites WHERE profile_id=?", (_profile(profile_id),)).fetchall()
    return {r["recipe_id"] for r in rows}


def list_recipes(
    profile_id: str = "default",
    *,
    q: str = "",
    tag: str = "",
    favorite: bool | None = None,
    pantry: bool = False,
    limit: int = 100,
) -> list[dict[str, Any]]:
    _ensure()
    prof = _profile(profile_id)
    with _lock:
        conn = _connect()
        try:
            rows = conn.execute(
                "SELECT * FROM recipes WHERE is_example=1 OR profile_id=? ORDER BY is_example DESC, title COLLATE NOCASE",
                (prof,),
            ).fetchall()
            favs = _favorite_ids(conn, prof)
        finally:
            conn.close()
    qn = str(q or "").strip().lower()
    tn = str(tag or "").strip().lower()
    out: list[dict[str, Any]] = []
    for row in rows:
        rec = _row_to_recipe(row, row["id"] in favs)
        if favorite is True and not rec["favorite"]:
            continue
        if favorite is False and rec["favorite"]:
            continue
        if tn and tn not in rec["tags"]:
            continue
        if qn:
            ing_text = " ".join(
                (i.get("item", "") + " " + i.get("raw", "") + " " + i.get("note", "")) for i in rec["ingredients"]
            ).lower()
            hay = " ".join([
                rec["title"], rec["description"], " ".join(rec["tags"]),
                ing_text if pantry else "",
                "" if pantry else " ".join(rec["steps"]),
            ]).lower()
            if qn not in hay:
                continue
        out.append(rec)
        if len(out) >= max(1, min(200, int(limit or 100))):
            break
    return out


def get_recipe(recipe_id: str, profile_id: str = "default") -> dict[str, Any] | None:
    _ensure()
    prof = _profile(profile_id)
    with _lock:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT * FROM recipes WHERE id=? AND (is_example=1 OR profile_id=?)",
                (str(recipe_id), prof),
            ).fetchone()
            if not row:
                return None
            fav = conn.execute(
                "SELECT 1 FROM recipe_favorites WHERE profile_id=? AND recipe_id=?",
                (prof, row["id"]),
            ).fetchone()
            return _row_to_recipe(row, bool(fav))
        finally:
            conn.close()


def save_recipe(recipe: dict[str, Any], profile_id: str = "default", *, allow_duplicate: bool = False) -> dict[str, Any]:
    """Store a normalized recipe for a profile, deduplicating by title+ingredients."""
    _ensure()
    prof = _profile(profile_id)
    h = dedupe_hash(recipe["title"], recipe["ingredients"])
    with _lock:
        conn = _connect()
        try:
            existing = conn.execute(
                "SELECT * FROM recipes WHERE dedupe_hash=? AND (is_example=1 OR profile_id=?)",
                (h, prof),
            ).fetchone()
            if existing:
                fav = conn.execute(
                    "SELECT 1 FROM recipe_favorites WHERE profile_id=? AND recipe_id=?",
                    (prof, existing["id"]),
                ).fetchone()
                return {"saved": True, "duplicate": True, "recipe": _row_to_recipe(existing, bool(fav))}
            rid = "rcp-" + uuid.uuid4().hex[:12]
            now = time.time()
            conn.execute(
                """INSERT INTO recipes
                (id, profile_id, is_example, source, source_url, attribution, title, description,
                 servings, prep_min, cook_min, tags_json, ingredients_json, steps_json,
                 substitutions_json, image_json, dedupe_hash, created_at, updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (
                    rid, prof, 0, recipe.get("source", "user"), recipe.get("source_url", ""),
                    recipe.get("attribution", ""), recipe["title"], recipe.get("description", ""),
                    int(recipe.get("servings", 2)), int(recipe.get("prep_min", 0)),
                    int(recipe.get("cook_min", 0)), json.dumps(recipe.get("tags", [])),
                    json.dumps(recipe.get("ingredients", [])), json.dumps(recipe.get("steps", [])),
                    json.dumps(recipe.get("substitutions", {})), json.dumps(recipe.get("image", {})),
                    h, now, now,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM recipes WHERE id=?", (rid,)).fetchone()
            return {"saved": True, "duplicate": False, "recipe": _row_to_recipe(row, False)}
        finally:
            conn.close()


def update_recipe(recipe_id: str, profile_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
    _ensure()
    prof = _profile(profile_id)
    with _lock:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT * FROM recipes WHERE id=? AND is_example=0 AND profile_id=?",
                (str(recipe_id), prof),
            ).fetchone()
            if not row:
                return None
            fields: dict[str, Any] = {}
            if "title" in patch:
                t = _clean_text(patch["title"], 160)
                if not t:
                    raise ValueError("Title cannot be empty")
                fields["title"] = t
            if "description" in patch:
                fields["description"] = _clean_text(patch["description"], 1200)
            if "servings" in patch:
                try:
                    fields["servings"] = max(1, min(24, int(patch["servings"])))
                except (TypeError, ValueError):
                    raise ValueError("servings must be a number")
            if "tags" in patch and isinstance(patch["tags"], list):
                fields["tags_json"] = json.dumps([str(t).strip().lower()[:32] for t in patch["tags"] if str(t).strip()][:12])
            if "attribution" in patch:
                fields["attribution"] = _clean_text(patch["attribution"], 300) or "User-provided recipe"
            if "source_url" in patch:
                fields["source_url"] = _clean_text(patch["source_url"], 500)
            if "prep_min" in patch:
                try:
                    fields["prep_min"] = max(0, min(600, int(patch["prep_min"] or 0)))
                except (TypeError, ValueError):
                    raise ValueError("prep_min must be a number")
            if "cook_min" in patch:
                try:
                    fields["cook_min"] = max(0, min(600, int(patch["cook_min"] or 0)))
                except (TypeError, ValueError):
                    raise ValueError("cook_min must be a number")
            if "ingredients" in patch:
                ing_src = patch["ingredients"]
                if isinstance(ing_src, str):
                    ing_src = [x.strip() for x in ing_src.splitlines() if x.strip()]
                if not isinstance(ing_src, list) or not ing_src:
                    raise ValueError("Recipe needs at least one ingredient")
                clean_ings: list[dict[str, Any]] = []
                for entry in ing_src[:80]:
                    if isinstance(entry, dict):
                        raw_text = _clean_text(entry.get("raw") or entry.get("text") or entry.get("name") or "", 200)
                        if raw_text:
                            parsed = parse_ingredient(raw_text)
                            if entry.get("item"):
                                parsed["item"] = _clean_text(entry.get("item"), 140)
                            if isinstance(entry.get("qty"), (int, float)):
                                parsed["qty"] = round(float(entry.get("qty")), 4)
                            if entry.get("unit"):
                                parsed["unit"] = _clean_text(entry.get("unit"), 30)
                            if entry.get("note"):
                                parsed["note"] = _clean_text(entry.get("note"), 160)
                            clean_ings.append(parsed)
                    elif str(entry).strip():
                        clean_ings.append(parse_ingredient(_clean_text(entry, 200)))
                if not clean_ings:
                    raise ValueError("Recipe needs at least one ingredient")
                fields["ingredients_json"] = json.dumps(clean_ings)
            if "steps" in patch:
                st_src = patch["steps"]
                if isinstance(st_src, str):
                    st_src = [x.strip() for x in st_src.splitlines() if x.strip()]
                if not isinstance(st_src, list) or not st_src:
                    raise ValueError("Recipe needs at least one step")
                clean_steps = [_clean_text(re.sub(r"^\d+[\).:]\s*", "", str(x)), 600) for x in st_src[:60]]
                clean_steps = [x for x in clean_steps if x]
                if not clean_steps:
                    raise ValueError("Recipe needs at least one step")
                fields["steps_json"] = json.dumps(clean_steps)
            if fields:
                sets = ", ".join(f"{k}=?" for k in fields)
                conn.execute(
                    f"UPDATE recipes SET {sets}, updated_at=? WHERE id=?",
                    (*fields.values(), time.time(), row["id"]),
                )
                conn.commit()
            return get_recipe(recipe_id, prof)
        finally:
            conn.close()


def delete_recipe(recipe_id: str, profile_id: str) -> bool:
    _ensure()
    prof = _profile(profile_id)
    with _lock:
        conn = _connect()
        try:
            cur = conn.execute(
                "DELETE FROM recipes WHERE id=? AND is_example=0 AND profile_id=?",
                (str(recipe_id), prof),
            )
            conn.execute(
                "DELETE FROM recipe_favorites WHERE profile_id=? AND recipe_id=?",
                (prof, str(recipe_id)),
            )
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


def set_favorite(recipe_id: str, profile_id: str, favorite: bool) -> dict[str, Any] | None:
    rec = get_recipe(recipe_id, profile_id)
    if not rec:
        return None
    _ensure()
    prof = _profile(profile_id)
    with _lock:
        conn = _connect()
        try:
            if favorite:
                conn.execute(
                    "INSERT OR IGNORE INTO recipe_favorites(profile_id, recipe_id, created_at) VALUES (?,?,?)",
                    (prof, rec["id"], time.time()),
                )
            else:
                conn.execute(
                    "DELETE FROM recipe_favorites WHERE profile_id=? AND recipe_id=?",
                    (prof, rec["id"]),
                )
            conn.commit()
        finally:
            conn.close()
    rec["favorite"] = bool(favorite)
    return rec


def import_recipe(
    profile_id: str,
    *,
    data: Any = None,
    text: str = "",
    url: str = "",
    attribution: str = "",
) -> dict[str, Any]:
    """Import a recipe from JSON, pasted text, file content or a public URL."""
    warnings: list[str] = []
    source_url = ""
    if url:
        raw, ctype, final_url = fetch_recipe_url(url)
        source_url = str(final_url or url)[:500]
        text = raw.decode("utf-8", errors="replace")
        parsed = parse_recipe_payload(text, content_type=ctype, source_url=source_url, attribution=attribution)
        if not attribution:
            host = urllib.parse.urlparse(source_url).netloc
            parsed["attribution"] = (parsed.get("attribution") or "").strip()
            if host and host not in parsed["attribution"]:
                parsed["attribution"] = (parsed["attribution"] + " · " + host).strip(" ·")
        warnings.append("Recipe photos were not downloaded or copied. Text and attribution came from the supplied URL.")
    elif data is not None:
        parsed = normalize_recipe(data, source="import", source_url=source_url, attribution=attribution)
    elif text:
        parsed = parse_recipe_payload(text, source_url=source_url, attribution=attribution)
    else:
        raise ValueError("Provide recipe JSON data, pasted text or a URL")
    if not parsed.get("attribution"):
        parsed["attribution"] = "User-provided recipe"
    result = save_recipe(parsed, profile_id)
    result["warnings"] = warnings
    result["attribution"] = parsed["attribution"]
    return result


def search_substitutions(q: str = "") -> list[dict[str, Any]]:
    qn = str(q or "").strip().lower()
    if not qn:
        return list(COMMON_SUBSTITUTIONS)
    out = []
    for entry in COMMON_SUBSTITUTIONS:
        hay = entry["ingredient"] + " " + " ".join(entry["swaps"])
        if qn in hay.lower():
            out.append(entry)
    return out


def substitutions_for_recipe(recipe: dict[str, Any]) -> list[dict[str, Any]]:
    out = list(COMMON_SUBSTITUTIONS)
    recipe_subs = recipe.get("substitutions") or {}
    for key, swaps in recipe_subs.items():
        out.insert(0, {"ingredient": key, "swaps": list(swaps), "recipe_specific": True})
    return out


def consolidate_shopping_list(items: list[dict[str, Any]]) -> dict[str, Any]:
    """Consolidate recipe ingredients into one shopping list with servings scaling."""
    numeric: dict[tuple[str, str], dict[str, Any]] = {}
    other: list[dict[str, Any]] = []
    sources: list[dict[str, Any]] = []
    for entry in items:
        rid = entry.get("recipe_id")
        rec = entry.get("recipe")
        if rec is None and rid:
            rec = get_recipe(str(rid), str(entry.get("profile_id") or "default"))
        if not rec:
            raise ValueError("Unknown recipe in shopping list: " + str(rid))
        base_serv = max(1, int(rec.get("servings") or 2))
        target = max(1, min(48, int(entry.get("servings") or base_serv)))
        scale = target / base_serv
        sources.append({"recipe_id": rec.get("id"), "title": rec.get("title"), "servings": target, "scale": round(scale, 3)})
        for ing in rec.get("ingredients", []):
            qty = ing.get("qty")
            unit = str(ing.get("unit") or "").strip().lower()
            name = str(ing.get("item") or ing.get("raw") or "").strip()
            if qty is not None and isinstance(qty, (int, float)) and name:
                key = (re.sub(r"\s+", " ", name.lower()).strip(), unit)
                row = numeric.get(key)
                if not row:
                    row = {"item": name, "unit": unit, "qty": 0.0, "recipes": []}
                    numeric[key] = row
                row["qty"] += float(qty) * scale
                row["recipes"].append(rec.get("title"))
            else:
                other.append({"item": name or str(ing.get("raw") or ""), "note": ing.get("note", ""), "recipe": rec.get("title")})
    lines = []
    for row in sorted(numeric.values(), key=lambda r: (r["item"].lower(), r["unit"])):
        qty = round(row["qty"], 2)
        if abs(qty - round(qty)) < 0.01:
            qty = int(round(qty))
        else:
            qty = round(qty, 2)
        lines.append({
            "item": row["item"],
            "qty": qty,
            "unit": row["unit"],
            "display": (str(qty) + (" " + row["unit"] if row["unit"] else "") + " " + row["item"]).strip(),
            "recipes": sorted(set(row["recipes"])),
        })
    for row in other:
        lines.append({
            "item": row["item"],
            "qty": None,
            "unit": "",
            "display": row["item"] + ((" — " + row["note"]) if row.get("note") else ""),
            "recipes": [row["recipe"]] if row.get("recipe") else [],
            "note": row.get("note", ""),
        })
    return {"ok": True, "lines": lines, "recipes": sources}


# ---------------------------------------------------------------------------
# FastAPI router
# ---------------------------------------------------------------------------

class PrefsIn(BaseModel):
    profile_id: str = "default"
    device_id: str = "desktop"
    prefs: dict[str, Any] = Field(default_factory=dict)


class StateIn(BaseModel):
    profile_id: str = "default"
    device_id: str = ""
    mode_id: str
    key: str
    value: Any = None


class RecipeIn(BaseModel):
    profile_id: str = "default"
    recipe: dict[str, Any]


class RecipePatchIn(BaseModel):
    profile_id: str = "default"
    title: str | None = None
    description: str | None = None
    servings: int | None = None
    prep_min: int | None = None
    cook_min: int | None = None
    tags: list[str] | None = None
    ingredients: list[Any] | str | None = None
    steps: list[Any] | str | None = None
    attribution: str | None = None
    source_url: str | None = None
    favorite: bool | None = None


class RecipeImportIn(BaseModel):
    profile_id: str = "default"
    data: Any = None
    text: str = ""
    url: str = ""
    attribution: str = ""


class ShoppingItemIn(BaseModel):
    recipe_id: str
    servings: int | None = None
    profile_id: str = "default"


class ShoppingListIn(BaseModel):
    profile_id: str = "default"
    items: list[ShoppingItemIn] = Field(default_factory=list)


def create_router(require_chat_auth, require_admin) -> APIRouter:
    r = APIRouter()

    @r.get("/api/life/modes")
    async def life_modes_meta() -> dict[str, Any]:
        return {
            "ok": True,
            "engine_version": "2.3.0-rc4",
            "modes": [{"id": m, "commands": MODE_COMMANDS[m]} for m in MODE_IDS],
            "cardputer": {
                "protocol": "kpc-life-mode/1",
                "compact": True,
                "hardware_required": False,
                "note": "Documented command protocol for later firmware integration; no hardware is flashed or required.",
            },
        }

    @r.get("/api/life/prefs")
    async def life_prefs_get(profile_id: str = "default", device_id: str = "desktop") -> dict[str, Any]:
        return {"ok": True, **get_prefs(profile_id, device_id)}

    @r.post("/api/life/prefs")
    async def life_prefs_set(body: PrefsIn, _: None = Depends(require_chat_auth)) -> dict[str, Any]:
        try:
            return save_prefs(body.profile_id, body.device_id, body.prefs)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

    @r.get("/api/life/state")
    async def life_state_get(mode_id: str, profile_id: str = "default") -> dict[str, Any]:
        try:
            return {"ok": True, **get_state(profile_id, mode_id)}
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

    @r.post("/api/life/state")
    async def life_state_set(body: StateIn, _: None = Depends(require_chat_auth)) -> dict[str, Any]:
        try:
            return set_state(body.profile_id, body.mode_id, body.key, body.value, body.device_id)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

    @r.delete("/api/life/state/{mode_id}/{key}")
    async def life_state_delete(mode_id: str, key: str, profile_id: str = "default", _: None = Depends(require_chat_auth)) -> dict[str, Any]:
        try:
            return delete_state(profile_id, mode_id, key)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

    @r.get("/api/life/recipes")
    async def life_recipes_list(
        profile_id: str = "default",
        q: str = "",
        tag: str = "",
        favorite: bool | None = None,
        pantry: bool = False,
        limit: int = 100,
    ) -> dict[str, Any]:
        recipes = list_recipes(profile_id, q=q, tag=tag, favorite=favorite, pantry=pantry, limit=limit)
        return {"ok": True, "recipes": recipes, "count": len(recipes)}

    @r.get("/api/life/recipes/substitutions")
    async def life_recipe_substitutions(q: str = "") -> dict[str, Any]:
        return {"ok": True, "substitutions": search_substitutions(q)}

    @r.get("/api/life/recipes/{recipe_id}")
    async def life_recipe_get(recipe_id: str, profile_id: str = "default") -> dict[str, Any]:
        rec = get_recipe(recipe_id, profile_id)
        if not rec:
            raise HTTPException(status_code=404, detail="Recipe not found")
        return {"ok": True, "recipe": rec, "substitutions": substitutions_for_recipe(rec)}

    @r.post("/api/life/recipes")
    async def life_recipe_create(body: RecipeIn, _: None = Depends(require_chat_auth)) -> dict[str, Any]:
        try:
            recipe = normalize_recipe(body.recipe, source="user")
            result = save_recipe(recipe, body.profile_id)
            return {"ok": True, **result}
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

    @r.post("/api/life/recipes/import")
    async def life_recipe_import(body: RecipeImportIn, _: None = Depends(require_chat_auth)) -> dict[str, Any]:
        try:
            result = import_recipe(body.profile_id, data=body.data, text=body.text, url=body.url, attribution=body.attribution)
            return {"ok": True, **result}
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        except OSError as e:
            raise HTTPException(status_code=502, detail="Could not fetch the recipe URL: " + str(e)[:120])

    @r.post("/api/life/recipes/shopping-list")
    async def life_shopping_list(body: ShoppingListIn) -> dict[str, Any]:
        try:
            items = []
            for it in body.items:
                items.append({"recipe_id": it.recipe_id, "servings": it.servings, "profile_id": it.profile_id or body.profile_id})
            return consolidate_shopping_list(items)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

    @r.patch("/api/life/recipes/{recipe_id}")
    async def life_recipe_patch(recipe_id: str, body: RecipePatchIn, _: None = Depends(require_chat_auth)) -> dict[str, Any]:
        try:
            rec = get_recipe(recipe_id, body.profile_id)
            if not rec:
                raise HTTPException(status_code=404, detail="Recipe not found")
            if body.favorite is not None:
                updated = set_favorite(recipe_id, body.profile_id, body.favorite)
            else:
                patch = body.model_dump(exclude={"profile_id", "favorite"}, exclude_none=True)
                if body.favorite is not None:
                    patch["favorite"] = body.favorite
                updated = update_recipe(recipe_id, body.profile_id, patch)
            if not updated:
                raise HTTPException(status_code=404, detail="Recipe not found or is a read-only example (duplicate it to edit)")
            return {"ok": True, "recipe": updated}
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

    @r.delete("/api/life/recipes/{recipe_id}")
    async def life_recipe_delete(recipe_id: str, profile_id: str = "default", _: None = Depends(require_chat_auth)) -> dict[str, Any]:
        if not delete_recipe(recipe_id, profile_id):
            raise HTTPException(status_code=404, detail="Recipe not found or is a read-only example")
        return {"ok": True, "deleted": True}

    return r
