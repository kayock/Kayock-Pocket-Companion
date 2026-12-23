"""Pocket Companion 2.3.0-rc4 — Life Modes backend, recipes and static contracts.

Synthetic tests: local SQLite temp database, mocked URL fetcher, local files.
No network access and no physical hardware are required.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from server import life_modes
from server.main import app

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
ALL_MODES = (
    "bedtime", "desk", "thinking", "kitchen", "dining", "party",
    "movie", "study", "stargazer", "adventure", "pet", "date",
)

client = TestClient(app)


@pytest.fixture(autouse=True)
def _life_db(tmp_path, monkeypatch):
    monkeypatch.setattr(life_modes, "DB_PATH", tmp_path / "life.db")
    life_modes._initialized.clear()
    life_modes.init_db()
    yield
    life_modes._initialized.clear()


# ---------------------------------------------------------------------------
# Mode metadata / prefs / state
# ---------------------------------------------------------------------------

def test_modes_metadata_lists_all_twelve_and_cardputer_protocol():
    r = client.get("/api/life/modes")
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True
    assert body["engine_version"] == "2.3.0-rc4"
    ids = [m["id"] for m in body["modes"]]
    assert ids == list(ALL_MODES)
    for m in body["modes"]:
        assert m["commands"], f"missing Cardputer commands for {m['id']}"
    cp = body["cardputer"]
    assert cp["protocol"] == "kpc-life-mode/1"
    assert cp["compact"] is True
    assert cp["hardware_required"] is False


def test_prefs_are_per_device_and_profile():
    r = client.post("/api/life/prefs", json={
        "profile_id": "alice", "device_id": "phone", "prefs": {"lastMode": "kitchen", "volume": 0.5},
    })
    assert r.status_code == 200
    assert r.json()["prefs"]["lastMode"] == "kitchen"

    got = client.get("/api/life/prefs", params={"profile_id": "alice", "device_id": "phone"}).json()
    assert got["prefs"]["lastMode"] == "kitchen"
    assert got["prefs"]["volume"] == 0.5
    assert got["updated_at"] > 0

    # Different device, same profile: isolated.
    other_dev = client.get("/api/life/prefs", params={"profile_id": "alice", "device_id": "station"}).json()
    assert other_dev["prefs"] == {}

    # Different profile, same device name: isolated.
    other_prof = client.get("/api/life/prefs", params={"profile_id": "bob", "device_id": "phone"}).json()
    assert other_prof["prefs"] == {}


def test_state_roundtrip_delete_and_validation():
    r = client.post("/api/life/state", json={
        "profile_id": "alice", "mode_id": "kitchen", "key": "activeRecipe", "value": {"id": "x", "step": 2},
    })
    assert r.status_code == 200
    got = client.get("/api/life/state", params={"mode_id": "kitchen", "profile_id": "alice"}).json()
    assert got["values"]["activeRecipe"] == {"id": "x", "step": 2}

    # Overwrite.
    client.post("/api/life/state", json={
        "profile_id": "alice", "mode_id": "kitchen", "key": "activeRecipe", "value": {"id": "x", "step": 3},
    })
    got = client.get("/api/life/state", params={"mode_id": "kitchen", "profile_id": "alice"}).json()
    assert got["values"]["activeRecipe"]["step"] == 3

    # Delete.
    r = client.delete("/api/life/state/kitchen/activeRecipe", params={"profile_id": "alice"})
    assert r.status_code == 200 and r.json()["deleted"] is True
    got = client.get("/api/life/state", params={"mode_id": "kitchen", "profile_id": "alice"}).json()
    assert "activeRecipe" not in got["values"]

    # Bad mode id / empty key / oversized value are rejected.
    assert client.get("/api/life/state", params={"mode_id": "../bad"}).status_code == 400
    assert client.post("/api/life/state", json={"mode_id": "kitchen", "key": "", "value": 1}).status_code == 400
    big = "x" * 70_000
    assert client.post("/api/life/state", json={"mode_id": "kitchen", "key": "big", "value": big}).status_code == 400


# ---------------------------------------------------------------------------
# Recipes: examples, search, favorites, edit, delete
# ---------------------------------------------------------------------------

def test_original_examples_seeded_with_cc0_attribution():
    body = client.get("/api/life/recipes").json()
    assert body["count"] >= 8
    for rec in body["recipes"]:
        assert rec["is_example"] is True
        assert rec["source"] == "original"
        assert "CC0 1.0" in rec["attribution"]
        assert rec["ingredients"] and rec["steps"]
        # No copyrighted photo URLs are bundled: only emoji/vector descriptors.
        assert not re.search(r"https?://", json.dumps(rec["image"]))


def test_recipe_search_tag_and_pantry_semantics():
    # Full-text search includes steps and ingredients.
    body = client.get("/api/life/recipes", params={"q": "oats"}).json()
    assert body["count"] >= 1
    assert any("oat" in r["title"].lower() or any("oat" in i["item"].lower() for r in body["recipes"] for i in r["ingredients"]) for r in body["recipes"])

    tags = client.get("/api/life/recipes", params={"tag": "vegetarian"}).json()["recipes"]
    assert tags and all("vegetarian" in r["tags"] for r in tags)

    # Pantry search matches ingredient names only, not instructions.
    pantry = client.get("/api/life/recipes", params={"q": "simmer", "pantry": True}).json()["recipes"]
    assert not any("simmer" in " ".join(i.get("raw", "") for i in r["ingredients"]).lower() for r in pantry)


def test_create_dedupe_favorite_edit_and_delete_user_recipe():
    payload = {
        "profile_id": "alice",
        "recipe": {
            "title": "Test Lemon Pasta",
            "description": "A tiny synthetic test recipe.",
            "servings": 2,
            "prep_min": 5,
            "cook_min": 10,
            "tags": ["quick", "vegetarian"],
            "ingredients": ["200 g pasta", "1 lemon", "2 tbsp olive oil"],
            "steps": ["Boil pasta.", "Toss with lemon and oil."],
            "image": {"kind": "bowl", "label": "🍋"},
        },
    }
    r = client.post("/api/life/recipes", json=payload)
    assert r.status_code == 200
    created = r.json()
    assert created["duplicate"] is False
    rid = created["recipe"]["id"]
    assert len(created["recipe"]["ingredients"]) == 3
    assert created["recipe"]["ingredients"][1]["item"].lower() == "lemon"

    # Same title + ingredients is deduplicated regardless of whitespace/case.
    dup = client.post("/api/life/recipes", json={
        "profile_id": "alice",
        "recipe": {**payload["recipe"], "title": "  test lemon pasta ", "ingredients": ["200g pasta", "1 lemon", "2 tbsp olive oil"]},
    }).json()
    assert dup["duplicate"] is True
    assert dup["recipe"]["id"] == rid

    # Another profile does not see alice's user recipe.
    assert client.get(f"/api/life/recipes/{rid}", params={"profile_id": "bob"}).status_code == 404

    # Favorite toggle persists and filters.
    fav = client.patch(f"/api/life/recipes/{rid}", json={"profile_id": "alice", "favorite": True}).json()
    assert fav["recipe"]["favorite"] is True
    favs = client.get("/api/life/recipes", params={"profile_id": "alice", "favorite": True}).json()["recipes"]
    assert {r["id"] for r in favs} == {rid}

    # Patch editable fields.
    patched = client.patch(f"/api/life/recipes/{rid}", json={"profile_id": "alice", "title": "Updated Lemon Pasta", "servings": 4}).json()
    assert patched["recipe"]["title"] == "Updated Lemon Pasta"
    assert patched["recipe"]["servings"] == 4

    # Example recipes are read-only for editing and deletion.
    example_id = "example-moonlit-oat-porridge"
    assert client.patch(f"/api/life/recipes/{example_id}", json={"profile_id": "alice", "title": "Hacked"}).status_code == 404
    assert client.delete(f"/api/life/recipes/{example_id}", params={"profile_id": "alice"}).status_code == 404

    # Delete user recipe (and its favorite row).
    assert client.delete(f"/api/life/recipes/{rid}", params={"profile_id": "alice"}).json()["deleted"] is True
    assert client.get(f"/api/life/recipes/{rid}", params={"profile_id": "alice"}).status_code == 404


# ---------------------------------------------------------------------------
# Import: JSON, schema.org JSON-LD, URL fetch + SSRF guard
# ---------------------------------------------------------------------------

def test_import_schema_org_json_ld_keeps_attribution():
    html_doc = """
    <html><head><script type="application/ld+json">
    {
      "@context": "https://schema.org",
      "@type": "Recipe",
      "name": "Open Licence Soup",
      "description": "Imported synthetic fixture.",
      "recipeYield": "4 servings",
      "prepTime": "PT10M",
      "cookTime": "PT20M",
      "recipeIngredient": ["2 cups vegetable broth", "1 cup lentils", "1 onion"],
      "recipeInstructions": [
        {"@type": "HowToStep", "text": "Chop the onion."},
        {"@type": "HowToStep", "text": "Simmer everything for 20 minutes."}
      ],
      "keywords": "soup, vegan"
    }
    </script></head><body>Recipe page</body></html>
    """
    r = client.post("/api/life/recipes/import", json={
        "profile_id": "alice", "text": html_doc, "attribution": "Example Open Recipes (CC BY 4.0)",
    })
    assert r.status_code == 200
    body = r.json()
    rec = body["recipe"]
    assert rec["title"] == "Open Licence Soup"
    assert rec["servings"] == 4
    assert rec["prep_min"] == 10 and rec["cook_min"] == 20
    assert "Example Open Recipes (CC BY 4.0)" in rec["attribution"]
    assert any("lentils" in i["item"].lower() for i in rec["ingredients"])
    assert len(rec["steps"]) == 2


def test_import_url_uses_fetcher_adds_host_warning_and_no_photos(monkeypatch):
    async def fake_fetcher(url, *, attribution=""):
        from server import life_modes as lm
        payload = {"title": "URL Imported Toast", "ingredients": ["2 slices bread"], "steps": ["Toast the bread."]}
        # Call through the same import helper with injected fetcher.
        return lm.import_recipe("alice", data=payload, attribution=attribution)

    # Simulate fetch_recipe_url for the router path.
    recipe_json = json.dumps({"title": "URL Imported Toast", "ingredients": ["2 slices bread"], "steps": ["Toast the bread."]})
    called = {}
    def fake_fetch(url):
        called["url"] = url
        return recipe_json.encode(), "application/json", url
    monkeypatch.setattr(life_modes, "fetch_recipe_url", fake_fetch)

    r = client.post("/api/life/recipes/import", json={"profile_id": "alice", "url": "https://recipes.example.org/toast"})
    assert r.status_code == 200
    body = r.json()
    assert called["url"] == "https://recipes.example.org/toast"
    rec = body["recipe"]
    assert rec["source"] == "import"
    assert rec["source_url"] == "https://recipes.example.org/toast"
    assert "recipes.example.org" in rec["attribution"]
    assert any("not downloaded" in w.lower() for w in body["warnings"])
    assert rec["image"] == {} or "http" not in json.dumps(rec["image"])


@pytest.mark.parametrize("url", [
    "ftp://example.org/recipe.json",
    "javascript:alert(1)",
    "http://127.0.0.1/recipe.json",
    "http://localhost:8000/recipe.json",
    "http://10.0.0.5/recipe.json",
    "http://192.168.1.10/secret",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/recipe.json",
])
def test_import_url_rejects_unsafe_or_private_targets(url, monkeypatch):
    called = []
    def should_not_fetch(u):
        called.append(u)
        raise AssertionError("private/invalid URL must be rejected before fetch")
    monkeypatch.setattr(life_modes, "_FETCHER", should_not_fetch)
    with pytest.raises(ValueError):
        life_modes.fetch_recipe_url(url)
    assert called == []


def test_import_rejects_empty_and_invalid_payloads():
    assert client.post("/api/life/recipes/import", json={"profile_id": "alice"}).status_code == 400
    assert client.post("/api/life/recipes/import", json={"profile_id": "alice", "text": "just plain words"}).status_code == 400
    assert client.post("/api/life/recipes/import", json={"profile_id": "alice", "data": {"title": "No ingredients"}}).status_code == 400


# ---------------------------------------------------------------------------
# Substitutions and shopping list
# ---------------------------------------------------------------------------

def test_substitutions_search_and_recipe_specific():
    subs = client.get("/api/life/recipes/substitutions", params={"q": "butter"}).json()["substitutions"]
    assert any(s["ingredient"] == "butter" for s in subs)
    rec = client.get("/api/life/recipes/example-moonlit-oat-porridge").json()
    assert rec["substitutions"]
    assert any(s["ingredient"] == "milk" for s in rec["substitutions"])


def test_shopping_list_scales_and_consolidates():
    # Moonlit Oat Porridge uses 1 cup rolled oats and 2 cups milk for 2 servings.
    porridge = client.get("/api/life/recipes/example-moonlit-oat-porridge").json()["recipe"]
    r = client.post("/api/life/recipes/shopping-list", json={
        "profile_id": "default",
        "items": [
            {"recipe_id": "example-moonlit-oat-porridge", "servings": 4},
        ],
    })
    assert r.status_code == 200
    body = r.json()
    assert body["recipes"][0]["scale"] == 2.0
    lines = {line["item"].lower(): line for line in body["lines"]}
    assert lines["rolled oats"]["qty"] == 2 and lines["rolled oats"]["unit"] == "cup"
    assert lines["milk or oat milk"]["qty"] == 4

    # Two recipes with overlapping ingredient (milk) consolidate quantities.
    second = client.post("/api/life/recipes", json={
        "recipe": {
            "title": "Test Milk Drink", "servings": 2,
            "ingredients": ["2 cups milk or oat milk", "1 tbsp honey"], "steps": ["Mix."],
        },
    }).json()["recipe"]
    combo = client.post("/api/life/recipes/shopping-list", json={
        "items": [
            {"recipe_id": "example-moonlit-oat-porridge", "servings": 2},
            {"recipe_id": second["id"], "servings": 2},
        ],
    }).json()
    milk_line = next(l for l in combo["lines"] if l["item"].lower() == "milk or oat milk")
    assert milk_line["qty"] == 4
    assert len(milk_line["recipes"]) == 2

    # Unknown recipe -> 400.
    assert client.post("/api/life/recipes/shopping-list", json={"items": [{"recipe_id": "nope"}]}).status_code == 400


def test_ingredient_parser_handles_fractions_and_units():
    p = life_modes.parse_ingredient("1/2 tsp ground cinnamon")
    assert p["qty"] == 0.5 and p["unit"] == "tsp"
    p = life_modes.parse_ingredient("2 cups milk")
    assert p["qty"] == 2 and p["unit"] in ("cup", "cups")
    p = life_modes.parse_ingredient("1 pinch salt")
    assert p["qty"] == 1 and p["unit"] == "pinch"
    p = life_modes.parse_ingredient("Salt to taste")
    assert p["item"].lower() == "salt to taste"


# ---------------------------------------------------------------------------
# Static PWA / asset licensing / mode contracts
# ---------------------------------------------------------------------------

def test_shell_includes_all_life_mode_assets_and_files_exist():
    sw = (WEB / "sw.js").read_text(encoding="utf-8")
    index = (WEB / "index.html").read_text(encoding="utf-8")
    assert 'CACHE = "kpc-shell-v2.3.0-rc4"' in sw
    assert "2.3.0-rc4" in index
    for mode in ALL_MODES:
        js = WEB / "js" / "modes" / f"{mode}.js"
        css = WEB / "css" / "modes" / f"{mode}.css"
        assert js.exists() and js.stat().st_size > 2000, f"missing/empty {js.name}"
        assert css.exists() and css.stat().st_size > 200, f"missing/empty {css.name}"
        assert f"/js/modes/{mode}.js" in sw
        assert f"/css/modes/{mode}.css" in sw
        assert f"/js/modes/{mode}.js?v=2.3.0-rc4" in index
    assert "/js/mode-engine.js" in sw and "/css/life-modes.css" in sw
    assert "/assets/astronomy/bright_stars.json" in sw

    catalog = json.loads((WEB / "assets" / "astronomy" / "bright_stars.json").read_text(encoding="utf-8"))
    assert len(catalog["stars"]) >= 100
    assert len(catalog["constellations"]) >= 40
    ids = [s["id"] for s in catalog["stars"]]
    assert len(ids) == len(set(ids))
    for s in catalog["stars"][:20]:
        assert 0 <= s["ra"] < 24 and -90 <= s["dec"] <= 90


def test_new_mode_sounds_are_local_and_credited():
    lib = (WEB / "js" / "sound-library.js").read_text(encoding="utf-8")
    assert 'license: "CC0 1.0"' in lib
    for name in (
        "mode_eat_crunch", "mode_sip", "mode_cheers_clink", "mode_sleepy_yawn",
        "mode_focus_pulse", "mode_appreciate_hum", "mode_excited_pop",
        "mode_dice_roll", "mode_bell_chime", "mode_timer_done",
    ):
        f = WEB / "assets" / "sounds" / f"{name}.mp3"
        assert f.exists() and f.stat().st_size > 4000, f"missing/empty {f.name}"
        assert name in lib
    # Signature giggle + robot palette still present.
    for required in ("giggle_soft", "giggle_cute", "giggle_chuckle", "robot_happy"):
        assert required in lib
    # Kitchen uses original recipes only and does not scrape HelloFresh.
    for rel in ("server/life_modes.py", "web/js/modes/kitchen.js"):
        src = (ROOT / rel).read_text(encoding="utf-8")
        assert "hellofresh.com" not in src.lower()
        assert "HelloFreshCrawler" not in src


def test_recipe_examples_have_no_copyrighted_photo_refs():
    for rec in life_modes.EXAMPLE_RECIPES:
        blob = json.dumps(rec)
        assert not re.search(r"https?://", blob), "example recipes must not reference external assets"
        assert rec["steps"] and rec["ingredients"]
