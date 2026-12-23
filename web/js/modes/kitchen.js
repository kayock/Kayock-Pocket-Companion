/**
 * Pocket Companion 2.3 — Kitchen Life Mode.
 * Recipes (original examples + local library), large readable cooking steps,
 * servings scaling, named timers, pantry search, substitutions, shopping lists,
 * JSON/URL/file import with attribution, and hands-free step controls.
 */
(function (global) {
  "use strict";
  if (typeof document === "undefined" || !global.KPCModes) return;

  const FALLBACK_RECIPES = [
    {
      id: "fallback-toast-eggs",
      title: "Quick Toast & Eggs",
      description: "Simple toast with soft scrambled eggs. Original offline example.",
      servings: 2,
      prep_min: 3,
      cook_min: 5,
      tags: ["breakfast", "quick", "vegetarian"],
      attribution: "Pocket Companion original recipe (CC0 1.0)",
      source: "original",
      favorite: false,
      image: { kind: "skillet", label: "🍳", tone: "gold" },
      ingredients: [
        { item: "Eggs", qty: 3, unit: "", raw: "3 eggs", note: "" },
        { item: "Bread slices", qty: 2, unit: "slices", raw: "2 slices bread", note: "" },
        { item: "Butter", qty: 1, unit: "tbsp", raw: "1 tbsp butter", note: "" },
        { item: "Salt", qty: 1, unit: "pinch", raw: "1 pinch salt", note: "" },
      ],
      steps: [
        "Toast the bread until golden.",
        "Melt butter in a pan over medium-low heat.",
        "Whisk eggs with salt, pour in and stir slowly until just set.",
        "Serve the soft eggs on the toast.",
      ],
      substitutions: { butter: ["Olive oil"], bread: ["Tortilla", "Rice cakes"] },
    },
    {
      id: "fallback-lemon-pasta",
      title: "Lemon Olive-Oil Pasta",
      description: "A pantry pasta with lemon, garlic and olive oil. Original offline example.",
      servings: 2,
      prep_min: 5,
      cook_min: 12,
      tags: ["dinner", "vegetarian", "quick"],
      attribution: "Pocket Companion original recipe (CC0 1.0)",
      source: "original",
      favorite: false,
      image: { kind: "bowl", label: "🍝", tone: "amber" },
      ingredients: [
        { item: "Pasta", qty: 7, unit: "oz", raw: "7 oz pasta", note: "" },
        { item: "Olive oil", qty: 3, unit: "tbsp", raw: "3 tbsp olive oil", note: "" },
        { item: "Garlic", qty: 2, unit: "cloves", raw: "2 cloves garlic", note: "thinly sliced" },
        { item: "Lemon", qty: 0.5, unit: "", raw: "1/2 lemon", note: "juiced" },
        { item: "Salt", qty: 1, unit: "tsp", raw: "1 tsp salt", note: "" },
      ],
      steps: [
        "Boil pasta in salted water until al dente. Keep 1/2 cup pasta water.",
        "Warm olive oil and garlic over low heat for 2 minutes.",
        "Add pasta, lemon juice and a splash of pasta water. Toss until glossy.",
        "Season with salt and serve warm.",
      ],
      substitutions: { pasta: ["Gluten-free pasta", "Zucchini noodles"] },
    },
  ];

  function fmtQty(n) {
    if (!isFinite(n)) return "";
    const whole = Math.floor(n + 1e-9);
    const frac = n - whole;
    const table = [
      [0.125, "1/8"], [0.25, "1/4"], [1 / 3, "1/3"], [0.375, "3/8"], [0.5, "1/2"],
      [0.625, "5/8"], [2 / 3, "2/3"], [0.75, "3/4"], [0.875, "7/8"],
    ];
    if (frac < 0.03) return String(whole);
    if (frac > 0.97) return String(whole + 1);
    for (const [v, s] of table) {
      if (Math.abs(frac - v) < 0.035) return (whole ? whole + " " : "") + s;
    }
    return String(Math.round(n * 100) / 100);
  }

  function scaledIngredient(ing, scale) {
    const qty = typeof ing.qty === "number" ? ing.qty * scale : null;
    if (qty != null) {
      const unit = ing.unit ? " " + ing.unit : "";
      const note = ing.note ? " — " + ing.note : "";
      return fmtQty(qty) + unit + " " + (ing.item || ing.raw || "") + note;
    }
    return (ing.raw || ing.item || "") + (ing.note ? " — " + ing.note : "");
  }

  function parseMinutes(clean) {
    const m = clean.match(/(\d+(?:\.\d+)?)\s*(second|sec|minute|min|hour|hr)?/);
    if (!m) return null;
    const n = Number(m[1]);
    if (!isFinite(n) || n <= 0) return null;
    const unit = m[2] || "minute";
    if (/sec/.test(unit)) return n / 60;
    if (/hour|hr/.test(unit)) return n * 60;
    return n;
  }

  let mounted = false;
  let ctx = null;
  let mode = null;
  let recipes = [];
  let offline = false;
  let selectedId = null;
  let currentRecipe = null;
  let detailSubstitutions = [];
  let servings = 2;
  let stepIndex = 0;
  let timers = [];
  let timerTick = null;
  let timerRows = {};
  let shoppingSelection = {};
  let shoppingChecked = {};
  let shoppingLines = [];
  let handsFree = false;
  let handsFreeCleanup = false;
  let el = {};
  let searchQuery = "";
  let filterFavorites = false;
  let pantryMode = false;

  function h(tag, attrs, children) {
    return ctx.el(tag, attrs, children);
  }

  function saveTimers() {
    ctx.setState("timers", timers);
  }
  function loadLibraryFromState() {
    const cached = ctx.getState("recipes", null);
    if (Array.isArray(cached) && cached.length) return cached;
    return [];
  }

  async function loadRecipes() {
    offline = false;
    try {
      const r = await ctx.lifeApi("/api/life/recipes");
      const list = (r && r.recipes) || [];
      if (list.length) {
        recipes = list;
        ctx.setState("recipes", recipes);
        return true;
      }
    } catch (e) {
      offline = true;
    }
    const cached = loadLibraryFromState();
    if (cached.length) {
      recipes = cached;
      offline = true;
    } else {
      recipes = FALLBACK_RECIPES.slice();
      offline = true;
    }
    return false;
  }

  function filteredRecipes() {
    const q = searchQuery.trim().toLowerCase();
    return recipes.filter((r) => {
      if (filterFavorites && !r.favorite) return false;
      if (!q) return true;
      const ing = (r.ingredients || []).map((i) => `${i.item || ""} ${i.raw || ""} ${i.note || ""}`).join(" ");
      const hay = pantryMode
        ? ing.toLowerCase()
        : `${r.title || ""} ${r.description || ""} ${(r.tags || []).join(" ")} ${ing} ${(r.steps || []).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }

  function dishArt(recipe, big) {
    const img = recipe.image || {};
    const kind = img.kind || "plate";
    const tone = img.tone || "blue";
    return h("div", { class: "kitchen-dish kind-" + kind + " tone-" + tone + (big ? " big" : ""), "aria-hidden": "true" }, [
      h("span", { class: "kitchen-dish-emoji", text: img.label || "🍽️" }),
      h("span", { class: "kitchen-dish-shine" }),
    ]);
  }

  function renderLibrary() {
    if (!el.libraryList) return;
    const list = filteredRecipes();
    el.libraryList.textContent = "";
    el.libraryStatus.textContent =
      (offline ? "Offline library — saved recipes still work. " : "") +
      (pantryMode && searchQuery.trim() ? `Pantry matches for “${searchQuery.trim()}”: ` : "") +
      `${list.length} recipe${list.length === 1 ? "" : "s"}`;
    if (!list.length) {
      el.libraryList.appendChild(
        h("p", { class: "kitchen-empty", text: pantryMode ? "No saved recipe has those ingredients yet. Try a smaller pantry word." : "No recipes match this search. Clear the search or import a recipe." })
      );
      return;
    }
    for (const r of list) {
      const card = h("article", { class: "kitchen-card" + (r.id === selectedId ? " selected" : "") }, [
        dishArt(r, false),
        h("div", { class: "kitchen-card-body" }, [
          h("h4", { text: r.title }),
          h("p", { class: "kitchen-card-desc", text: r.description || "" }),
          h("div", { class: "kitchen-card-meta" }, [
            h("span", { class: "lm-pill", text: `${(r.prep_min || 0) + (r.cook_min || 0)} min` }),
            h("span", { class: "lm-pill", text: `serves ${r.servings || 2}` }),
            ...(r.tags || []).slice(0, 3).map((t) => h("span", { class: "lm-pill", text: t })),
          ]),
          h("div", { class: "kitchen-card-actions" }, [
            h("button", { type: "button", class: "primary", text: "Open recipe", "aria-label": "Open recipe " + r.title, onclick: () => openRecipe(r.id) }),
            h("button", {
              type: "button",
              "aria-pressed": r.favorite ? "true" : "false",
              "aria-label": (r.favorite ? "Remove favorite " : "Favorite ") + r.title,
              text: r.favorite ? "★ Favorite" : "☆ Favorite",
              onclick: () => toggleFavorite(r),
            }),
          ]),
        ]),
      ]);
      el.libraryList.appendChild(card);
    }
  }

  async function toggleFavorite(recipe) {
    const next = !recipe.favorite;
    recipe.favorite = next;
    ctx.setState("recipes", recipes);
    renderLibrary();
    try {
      await ctx.lifeApi("/api/life/recipes/" + encodeURIComponent(recipe.id), {
        method: "PATCH",
        body: { profile_id: ctx.profileId(), favorite: next },
      });
      ctx.toast(next ? "Favorite saved" : "Favorite removed");
    } catch (e) {
      ctx.toast(offline ? "Saved in the offline library" : "Favorite not saved on server: " + (e.message || e));
    }
  }

  async function openRecipe(id) {
    const cached = recipes.find((r) => r.id === id) || null;
    if (!cached) return;
    selectedId = id;
    currentRecipe = cached;
    servings = Number(cached.servings || 2);
    const savedSteps = ctx.getState("stepProgress", {}) || {};
    stepIndex = Math.min(Math.max(0, Number(savedSteps[id] || 0)), Math.max(0, (cached.steps || []).length - 1));
    detailSubstitutions = [];
    el.librarySection.hidden = true;
    el.detailSection.hidden = false;
    el.shoppingSection.hidden = true;
    renderDetail();
    renderLibrary();
    try {
      const r = await ctx.lifeApi("/api/life/recipes/" + encodeURIComponent(id));
      if (selectedId === id && r && r.recipe) {
        currentRecipe = r.recipe;
        detailSubstitutions = r.substitutions || [];
        renderDetail();
      }
    } catch {
      // Offline: cached recipe and its own substitutions still work.
    }
  }

  function closeRecipe() {
    selectedId = null;
    currentRecipe = null;
    el.detailSection.hidden = true;
    el.librarySection.hidden = false;
    el.shoppingSection.hidden = false;
    renderLibrary();
  }

  function saveStepProgress() {
    if (!currentRecipe) return;
    const map = ctx.getState("stepProgress", {}) || {};
    map[currentRecipe.id] = stepIndex;
    ctx.setState("stepProgress", map);
  }

  function setStep(next, announce) {
    if (!currentRecipe) return null;
    const steps = currentRecipe.steps || [];
    const idx = Math.min(Math.max(0, next), steps.length - 1);
    if (idx === stepIndex && announce) {
      // still announce current step on repeat
    }
    stepIndex = idx;
    saveStepProgress();
    renderDetail();
    const text = steps[idx] || "";
    if (announce) {
      ctx.say(`Step ${idx + 1} of ${steps.length}. ${text}`);
      ctx.status(`Step ${idx + 1} of ${steps.length}`);
    }
    return text;
  }

  function nextStep() {
    if (!currentRecipe) return "Open a recipe first";
    const steps = currentRecipe.steps || [];
    if (stepIndex >= steps.length - 1) {
      ctx.toast("Last step reached");
      return "Last step";
    }
    setStep(stepIndex + 1, true);
    return `Step ${stepIndex + 1} of ${steps.length}`;
  }
  function prevStep() {
    if (!currentRecipe) return "Open a recipe first";
    if (stepIndex <= 0) {
      ctx.toast("First step reached");
      return "First step";
    }
    setStep(stepIndex - 1, true);
    return `Step ${stepIndex + 1}`;
  }
  function repeatStep() {
    if (!currentRecipe) return "Open a recipe first";
    setStep(stepIndex, true);
    return `Repeating step ${stepIndex + 1}`;
  }

  function changeServings(delta) {
    if (!currentRecipe) return servings;
    servings = Math.max(1, Math.min(48, Math.round(servings + delta)));
    ctx.setState("servings", Object.assign({}, ctx.getState("servings", {}) || {}, { [currentRecipe.id]: servings }));
    renderDetail();
    return servings;
  }
  function setServingsValue(v) {
    if (!currentRecipe) return;
    const n = Number(v);
    if (!isFinite(n)) return;
    servings = Math.max(1, Math.min(48, Math.round(n)));
    ctx.setState("servings", Object.assign({}, ctx.getState("servings", {}) || {}, { [currentRecipe.id]: servings }));
    renderDetail();
  }

  function openEditRecipe(recipe) {
    if (!el.detailBody || !recipe) return;
    const r = recipe;
    el.detailBody.textContent = "";
    const titleIn = h("input", { type: "text", value: r.title || "", "aria-label": "Recipe title" });
    const descIn = h("textarea", { rows: "3", "aria-label": "Recipe description, temperatures and timings", text: r.description || "" });
    const servIn = h("input", { type: "number", min: "1", max: "48", value: String(r.servings || 2), "aria-label": "Servings" });
    const prepIn = h("input", { type: "number", min: "0", max: "600", value: String(r.prep_min || 0), "aria-label": "Prep minutes" });
    const cookIn = h("input", { type: "number", min: "0", max: "600", value: String(r.cook_min || 0), "aria-label": "Cook minutes" });
    const tagsIn = h("input", { type: "text", value: (r.tags || []).join(", "), "aria-label": "Tags" });
    const attrIn = h("input", { type: "text", value: r.attribution || "", "aria-label": "Attribution" });
    const ingIn = h("textarea", { rows: String(Math.min(12, Math.max(4, (r.ingredients || []).length + 1))), "aria-label": "Ingredients, one per line", text: (r.ingredients || []).map((i) => i.raw || i.item || "").join("\n") });
    const stepIn = h("textarea", { rows: String(Math.min(14, Math.max(4, (r.steps || []).length + 1))), "aria-label": "Steps, one per line", text: (r.steps || []).join("\n") });
    const status = h("p", { class: "lm-muted", "aria-live": "polite" });
    el.detailBody.appendChild(
      h("section", { class: "kitchen-card kitchen-edit" }, [
        h("div", { class: "kitchen-detail-top" }, [
          h("button", { type: "button", text: "← Cancel edit", onclick: () => renderDetail() }),
          h("h3", { text: "Edit recipe" }),
        ]),
        h("div", { class: "lm-col kitchen-scan-form" }, [
          h("label", { text: "Title" }), titleIn,
          h("label", { text: "Description, temperatures and timings" }), descIn,
          h("div", { class: "lm-row" }, [
            h("label", { text: "Servings" }), servIn,
            h("label", { text: "Prep min" }), prepIn,
            h("label", { text: "Cook min" }), cookIn,
          ]),
          h("label", { text: "Tags (comma separated)" }), tagsIn,
          h("label", { text: "Attribution / source" }), attrIn,
          h("label", { text: "Ingredients (one per line)" }), ingIn,
          h("label", { text: "Steps (one per line)" }), stepIn,
          h("div", { class: "lm-row" }, [
            h("button", { type: "button", class: "primary", text: "Save changes", onclick: async () => {
              const title = titleIn.value.trim();
              const ingredients = ingIn.value.split(/\r?\n+/).map((x) => x.trim()).filter(Boolean);
              const steps = stepIn.value.split(/\r?\n+/).map((x) => x.trim()).filter(Boolean);
              if (!title) { status.textContent = "Enter a title before saving."; return; }
              if (!ingredients.length) { status.textContent = "Add at least one ingredient."; return; }
              if (!steps.length) { status.textContent = "Add at least one step."; return; }
              status.textContent = "Saving…";
              try {
                const res = await ctx.lifeApi("/api/life/recipes/" + encodeURIComponent(r.id), {
                  method: "PATCH",
                  body: {
                    profile_id: ctx.profileId(),
                    title,
                    description: descIn.value.trim(),
                    servings: Math.max(1, Math.min(48, Number(servIn.value) || 2)),
                    prep_min: Math.max(0, Number(prepIn.value) || 0),
                    cook_min: Math.max(0, Number(cookIn.value) || 0),
                    tags: tagsIn.value.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 12),
                    attribution: attrIn.value.trim() || "User-provided recipe",
                    ingredients,
                    steps,
                  },
                });
                await loadRecipes();
                currentRecipe = (res && res.recipe) || recipes.find((x) => x.id === r.id) || r;
                servings = Number(currentRecipe.servings || 2);
                renderDetail();
                renderLibrary();
                ctx.toast("Recipe updated");
              } catch (e) {
                let msg = e && e.message ? e.message : String(e);
                try { const parsed = JSON.parse(msg); if (parsed && parsed.detail) msg = parsed.detail; } catch {}
                status.textContent = "Could not save: " + String(msg).slice(0, 200);
              }
            } }),
            h("button", { type: "button", text: "Cancel", onclick: () => renderDetail() }),
          ]),
          status,
        ]),
      ])
    );
  }

  function renderDetail() {
    if (!el.detailBody || !currentRecipe) return;
    const r = currentRecipe;
    const steps = r.steps || [];
    const scale = servings / Math.max(1, Number(r.servings || 2));
    el.detailBody.textContent = "";
    const editable = !(r.source === "original" || String(r.id || "").startsWith("fallback-"));
    el.detailBody.appendChild(
      h("div", { class: "kitchen-detail-top" }, [
        h("button", { type: "button", text: "← Back to recipes", onclick: closeRecipe }),
        editable ? h("button", { type: "button", class: "kitchen-edit-recipe", text: "✎ Edit recipe", onclick: () => openEditRecipe(r) }) : null,
        h("span", { class: "lm-pill", text: offline ? "Offline copy" : (r.source === "import" ? "Imported recipe" : r.source === "original" ? "Original example" : "My recipe") }),
      ])
    );
    el.detailBody.appendChild(
      h("div", { class: "kitchen-hero-row" }, [
        dishArt(r, true),
        h("div", { class: "kitchen-hero-text" }, [
          h("h3", { class: "kitchen-recipe-title", text: r.title }),
          h("p", { class: "kitchen-desc", text: r.description || "" }),
          h("div", { class: "lm-chips" }, [
            h("span", { class: "lm-pill", text: `Prep ${r.prep_min || 0} min` }),
            h("span", { class: "lm-pill", text: `Cook ${r.cook_min || 0} min` }),
            ...(r.tags || []).map((t) => h("span", { class: "lm-pill", text: t })),
          ]),
          h("p", { class: "lm-muted", text: "Source: " + (r.attribution || "User-provided recipe") + (r.source_url ? " · " + r.source_url : "") }),
        ]),
      ])
    );

    // Servings control
    el.detailBody.appendChild(
      h("div", { class: "kitchen-card kitchen-servings" }, [
        h("strong", { text: "Servings" }),
        h("div", { class: "lm-row" }, [
          h("button", { type: "button", text: "−", "aria-label": "Fewer servings", onclick: () => changeServings(-1) }),
          h("input", {
            type: "number",
            min: "1",
            max: "48",
            value: String(servings),
            "aria-label": "Number of servings",
            onchange: (ev) => setServingsValue(ev.target.value),
            class: "kitchen-servings-input",
          }),
          h("button", { type: "button", text: "+", "aria-label": "More servings", onclick: () => changeServings(1) }),
          h("span", { class: "lm-muted", text: scale === 1 ? "Original amounts" : `Scaled ×${Math.round(scale * 100) / 100} from ${r.servings} servings` }),
        ]),
      ])
    );

    // Ingredients
    const ingList = h("ul", { class: "kitchen-ingredients" });
    for (const ing of r.ingredients || []) {
      ingList.appendChild(h("li", { text: scaledIngredient(ing, scale) }));
    }
    el.detailBody.appendChild(h("section", { class: "kitchen-card" }, [h("h4", { text: "Ingredients" }), ingList]));

    // Steps with big Next/Back/Repeat
    const stepText = steps[stepIndex] || "No steps saved.";
    const controls = h("div", { class: "kitchen-step-controls" }, [
      h("button", { type: "button", text: "◀ Back", onclick: () => prevStep(), disabled: stepIndex <= 0, "aria-label": "Previous step" }),
      h("button", { type: "button", class: "primary kitchen-step-big", text: "Next ▶", onclick: () => nextStep(), disabled: stepIndex >= steps.length - 1, "aria-label": "Next step" }),
      h("button", { type: "button", text: "↻ Repeat", onclick: () => repeatStep(), "aria-label": "Repeat current step" }),
    ]);
    const stepDots = h("div", { class: "kitchen-step-dots lm-row" });
    steps.forEach((_, i) => {
      stepDots.appendChild(
        h("button", {
          type: "button",
          class: "kitchen-step-dot" + (i === stepIndex ? " active" : ""),
          text: String(i + 1),
          "aria-label": `Go to step ${i + 1}`,
          "aria-current": i === stepIndex ? "step" : null,
          onclick: () => setStep(i, false),
        })
      );
    });
    el.detailBody.appendChild(
      h("section", { class: "kitchen-card kitchen-step-card", "aria-live": "polite" }, [
        h("div", { class: "lm-spread" }, [
          h("h4", { text: `Step ${stepIndex + 1} of ${steps.length}` }),
          h("span", { class: "lm-muted", text: "Say “next”, “back” or “repeat” hands-free" }),
        ]),
        h("p", { class: "kitchen-step-text", text: stepText }),
        controls,
        stepDots,
      ])
    );

    // Hands-free toggle
    el.detailBody.appendChild(
      h("section", { class: "kitchen-card" }, [
        h("div", { class: "lm-row" }, [
          h("button", {
            type: "button",
            "aria-pressed": handsFree ? "true" : "false",
            class: handsFree ? "primary" : "",
            text: handsFree ? "Hands-free listening: ON" : "Hands-free listening: OFF",
            onclick: toggleHandsFree,
          }),
          h("span", { class: "lm-muted", text: "Uses your microphone listening setting. Say next, back, repeat, start timer 5 minutes, or exit mode." }),
        ]),
        h("p", { class: "lm-muted", text: "Voice commands are handled locally. Chat still works when you ask something else." }),
      ])
    );

    // Substitutions
    const subBox = h("div", { class: "kitchen-subs" });
    const subs = detailSubstitutions.length ? detailSubstitutions : Object.entries(r.substitutions || {}).map(([ingredient, swaps]) => ({ ingredient, swaps }));
    const relevant = subs.filter((s) => {
      const name = String(s.ingredient || "").toLowerCase();
      if (!name) return false;
      if (s.recipe_specific) return true;
      return (r.ingredients || []).some((i) => `${i.item || ""} ${i.raw || ""}`.toLowerCase().includes(name));
    });
    if (!relevant.length) {
      subBox.appendChild(h("p", { class: "lm-muted", text: "No substitutions listed for this recipe. Use the substitution search below." }));
    } else {
      for (const s of relevant.slice(0, 12)) {
        subBox.appendChild(h("div", { class: "kitchen-sub-row" }, [
          h("strong", { text: s.ingredient }),
          h("span", { text: " → " + (s.swaps || []).join(", ") }),
        ]));
      }
    }
    const subQuery = h("input", { type: "search", placeholder: "Substitution search (e.g. butter)", "aria-label": "Search substitutions" });
    const subOut = h("div", { class: "kitchen-sub-out", "aria-live": "polite" });
    const runSubSearch = async () => {
      const q = subQuery.value.trim();
      if (!q) {
        subOut.textContent = "";
        return;
      }
      try {
        const res = await ctx.api("/api/life/recipes/substitutions?q=" + encodeURIComponent(q));
        subOut.textContent = "";
        const list = (res && res.substitutions) || [];
        if (!list.length) subOut.appendChild(h("p", { class: "lm-muted", text: "No common swap found for “" + q + "”." }));
        for (const s of list) subOut.appendChild(h("div", { class: "kitchen-sub-row" }, [h("strong", { text: s.ingredient }), h("span", { text: " → " + (s.swaps || []).join(", ") })]));
      } catch {
        subOut.appendChild(h("p", { class: "lm-muted", text: "Substitution search needs the local server. Common swaps above still work offline." }));
      }
    };
    el.detailBody.appendChild(
      h("section", { class: "kitchen-card" }, [
        h("h4", { text: "Substitutions" }),
        subBox,
        h("div", { class: "lm-row" }, [subQuery, h("button", { type: "button", text: "Find swaps", onclick: runSubSearch })]),
        subOut,
      ])
    );

    // Add to shopping list
    el.detailBody.appendChild(
      h("section", { class: "kitchen-card lm-row" }, [
        h("button", {
          type: "button",
          class: "primary",
          text: "Add to shopping list",
          onclick: () => {
            shoppingSelection[r.id] = servings;
            ctx.setState("shoppingSelection", shoppingSelection);
            ctx.toast(`${r.title} added for ${servings} servings`);
            renderShopping();
            el.shoppingSection.scrollIntoView({ behavior: "smooth", block: "start" });
          },
        }),
      ])
    );
  }

  // ---------- timers ----------
  function newTimer(name, ms) {
    const t = {
      id: "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: name || "Timer",
      totalMs: ms,
      endAt: Date.now() + ms,
      remainingMs: ms,
      state: "running",
      alarmed: false,
    };
    timers.push(t);
    saveTimers();
    renderTimers();
    ctx.sound("focus");
    ctx.status(`${t.name} timer started`);
    return t;
  }
  function timerRemaining(t) {
    if (t.state === "running") return Math.max(0, t.endAt - Date.now());
    return Math.max(0, Number(t.remainingMs || 0));
  }
  function fmtMs(ms) {
    const total = Math.ceil(ms / 1000);
    const hh = Math.floor(total / 3600);
    const mm = Math.floor((total % 3600) / 60);
    const ss = total % 60;
    const p = (n) => String(n).padStart(2, "0");
    return (hh ? hh + ":" : "") + p(mm) + ":" + p(ss);
  }
  function pauseTimer(t) {
    if (t.state !== "running") return;
    t.remainingMs = timerRemaining(t);
    t.endAt = null;
    t.state = "paused";
    saveTimers();
    renderTimers();
  }
  function resumeTimer(t) {
    if (t.state !== "paused") return;
    t.endAt = Date.now() + Math.max(0, t.remainingMs);
    t.state = "running";
    saveTimers();
    renderTimers();
  }
  function resetTimer(t) {
    t.state = "running";
    t.remainingMs = t.totalMs;
    t.endAt = Date.now() + t.totalMs;
    t.alarmed = false;
    saveTimers();
    renderTimers();
  }
  function removeTimer(t) {
    timers = timers.filter((x) => x.id !== t.id);
    saveTimers();
    renderTimers();
  }
  function fireTimer(t) {
    t.state = "done";
    t.remainingMs = 0;
    t.alarmed = true;
    ctx.react("excitement", "excited");
    Promise.resolve(ctx.sound("timer_done")).catch(() => {});
    ctx.say(`${t.name} timer is done.`);
    ctx.toast(`${t.name} timer finished`);
    ctx.status(`${t.name} timer done`);
    saveTimers();
    renderTimers();
  }
  function tickTimers() {
    let changed = false;
    for (const t of timers) {
      if (t.state === "running" && t.endAt != null && Date.now() >= t.endAt && !t.alarmed) {
        fireTimer(t);
        changed = true;
      }
    }
    if (changed) return;
    for (const t of timers) {
      const row = timerRows[t.id];
      if (row && row.time) row.time.textContent = fmtMs(timerRemaining(t));
    }
  }
  function renderTimers() {
    if (!el.timerList) return;
    el.timerList.textContent = "";
    timerRows = {};
    const active = timers.filter((t) => t.state !== "done");
    const done = timers.filter((t) => t.state === "done");
    const ordered = active.concat(done);
    if (!ordered.length) {
      el.timerList.appendChild(h("p", { class: "lm-muted", text: "No timers yet. Add one above — timers keep running in the background and survive a reload." }));
      return;
    }
    for (const t of ordered) {
      const timeEl = h("span", { class: "kitchen-timer-time", text: fmtMs(timerRemaining(t)), "aria-label": t.name + " time left" });
      const statusEl = h("span", { class: "lm-pill" + (t.state === "done" ? " warn" : t.state === "paused" ? "" : " ok"), text: t.state });
      const row = h("li", { class: "kitchen-timer" + (t.state === "done" ? " done" : "") }, [
        h("div", { class: "kitchen-timer-info" }, [h("strong", { text: t.name }), timeEl, statusEl]),
        h("div", { class: "lm-row" }, [
          t.state === "running"
            ? h("button", { type: "button", text: "Pause", "aria-label": "Pause " + t.name, onclick: () => pauseTimer(t) })
            : null,
          t.state === "paused"
            ? h("button", { type: "button", text: "Resume", "aria-label": "Resume " + t.name, onclick: () => resumeTimer(t) })
            : null,
          h("button", { type: "button", text: "Reset", "aria-label": "Reset " + t.name, onclick: () => resetTimer(t) }),
          h("button", { type: "button", class: "danger", text: "Remove", "aria-label": "Remove " + t.name, onclick: () => removeTimer(t) }),
        ]),
      ]);
      el.timerList.appendChild(row);
      timerRows[t.id] = { time: timeEl, status: statusEl };
    }
  }

  // ---------- shopping list ----------
  function renderShopping() {
    if (!el.shoppingBox) return;
    el.shoppingBox.textContent = "";
    const ids = Object.keys(shoppingSelection);
    if (!ids.length) {
      el.shoppingBox.appendChild(h("p", { class: "lm-muted", text: "Open a recipe and tap “Add to shopping list”. Selected recipes and servings appear here." }));
      return;
    }
    for (const id of ids) {
      const rec = recipes.find((r) => r.id === id) || { title: id, servings: 2 };
      const serv = Number(shoppingSelection[id]) || rec.servings || 2;
      el.shoppingBox.appendChild(
        h("div", { class: "kitchen-shop-pick lm-row" }, [
          h("strong", { text: rec.title }),
          h("span", { class: "lm-muted", text: "for" }),
          h("input", {
            type: "number",
            min: "1",
            max: "48",
            value: String(serv),
            "aria-label": "Shopping servings for " + rec.title,
            class: "kitchen-servings-input",
            onchange: (ev) => {
              shoppingSelection[id] = Math.max(1, Math.min(48, Number(ev.target.value) || 1));
              ctx.setState("shoppingSelection", shoppingSelection);
            },
          }),
          h("button", {
            type: "button",
            class: "danger",
            text: "Remove",
            "aria-label": "Remove " + rec.title + " from shopping selection",
            onclick: () => {
              delete shoppingSelection[id];
              ctx.setState("shoppingSelection", shoppingSelection);
              renderShopping();
            },
          }),
        ])
      );
    }
    el.shoppingBox.appendChild(
      h("div", { class: "lm-row" }, [
        h("button", { type: "button", class: "primary", text: "Build consolidated list", onclick: buildShoppingList }),
        h("button", { type: "button", class: "danger", text: "Clear", onclick: clearShoppingList }),
      ])
    );
    if (shoppingLines.length) {
      const ul = h("ul", { class: "kitchen-shop-lines" });
      shoppingLines.forEach((line, idx) => {
        const key = idx + "::" + line.display;
        const checked = !!shoppingChecked[key];
        ul.appendChild(
          h("li", { class: "kitchen-shop-line" + (checked ? " checked" : "") }, [
            h("label", {}, [
              h("input", {
                type: "checkbox",
                checked: checked,
                onchange: (ev) => {
                  shoppingChecked[key] = ev.target.checked;
                  ctx.setState("shoppingChecked", shoppingChecked);
                  ev.target.closest("li").classList.toggle("checked", ev.target.checked);
                },
              }),
              h("span", { text: line.display }),
            ]),
            line.recipes && line.recipes.length ? h("span", { class: "lm-muted", text: line.recipes.join(", ") }) : null,
          ])
        );
      });
      el.shoppingBox.appendChild(ul);
      el.shoppingBox.appendChild(
        h("div", { class: "lm-row" }, [
          h("button", { type: "button", text: "Copy list", onclick: () => copyShoppingList() }),
          h("button", {
            type: "button",
            text: "Clear checks",
            onclick: () => {
              shoppingChecked = {};
              ctx.setState("shoppingChecked", {});
              renderShopping();
            },
          }),
        ])
      );
    }
  }
  async function buildShoppingList() {
    const items = Object.entries(shoppingSelection).map(([recipe_id, s]) => ({ recipe_id, servings: Number(s) || 2, profile_id: ctx.profileId() }));
    if (!items.length) return;
    el.shopStatus.textContent = "Building list…";
    try {
      const r = await ctx.lifeApi("/api/life/recipes/shopping-list", { method: "POST", body: { profile_id: ctx.profileId(), items } });
      shoppingLines = (r && r.lines) || [];
      shoppingChecked = {};
      ctx.setState("shoppingLines", shoppingLines);
      ctx.setState("shoppingChecked", {});
      el.shopStatus.textContent = `Consolidated ${shoppingLines.length} line${shoppingLines.length === 1 ? "" : "s"} from ${items.length} recipe${items.length === 1 ? "" : "s"}.`;
      renderShopping();
    } catch (e) {
      el.shopStatus.textContent = "Could not build list (offline?). Your recipe selection is saved.";
    }
  }
  function clearShoppingList() {
    shoppingSelection = {};
    shoppingLines = [];
    shoppingChecked = {};
    ctx.setState("shoppingSelection", {});
    ctx.setState("shoppingLines", []);
    ctx.setState("shoppingChecked", {});
    el.shopStatus.textContent = "";
    renderShopping();
  }
  async function copyShoppingList() {
    const text = shoppingLines.map((l) => "- " + l.display).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      ctx.toast("Shopping list copied");
    } catch {
      ctx.toast("Copy unavailable — select the list text to copy");
    }
  }

  // ---------- import ----------
  async function runImport(kind) {
    el.importStatus.textContent = "Importing…";
    let body = { profile_id: ctx.profileId() };
    let attribution = el.importAttribution.value.trim();
    try {
      if (kind === "url") {
        const url = el.importUrl.value.trim();
        if (!url) throw new Error("Enter a recipe URL first");
        body.url = url;
      } else if (kind === "file") {
        const file = el.importFile.files && el.importFile.files[0];
        if (!file) throw new Error("Choose a .json recipe file first");
        if (file.size > 1_500_000) throw new Error("File is too large (1.5 MB limit)");
        body.text = await file.text();
        attribution = attribution || file.name;
      } else {
        const text = el.importText.value.trim();
        if (!text) throw new Error("Paste recipe JSON or text first");
        body.text = text;
      }
      if (attribution) body.attribution = attribution;
      const r = await ctx.lifeApi("/api/life/recipes/import", { method: "POST", body });
      const rec = r.recipe || {};
      await loadRecipes();
      el.importStatus.textContent = (r.duplicate ? "Already in your library (deduplicated): " : "Imported: ") + (rec.title || "") + (rec.attribution ? " — " + rec.attribution : "") + ((r.warnings || []).length ? " · " + r.warnings.join(" ") : "");
      el.importText.value = "";
      el.importUrl.value = "";
      renderLibrary();
      const tags = ["breakfast", "lunch", "dinner", "dessert", "drink", "quick", "soup", "vegetarian"];
      el.importHelp.textContent = "JSON fields: title, description, servings, prep_min, cook_min, tags, ingredients (strings or {qty,unit,item}), steps, substitutions, image {kind,label,tone}. URL import reads schema.org Recipe JSON-LD from public pages only.";
      void tags;
    } catch (e) {
      let msg = e && e.message ? e.message : String(e);
      try {
        const parsed = JSON.parse(msg);
        if (parsed && parsed.detail) msg = parsed.detail;
      } catch {}
      el.importStatus.textContent = "Import failed: " + msg;
    }
  }

  // ---------- hands-free ----------
  function toggleHandsFree() {
    const K = global.KPC || {};
    if (!K.setContinuousListen) {
      ctx.toast("Voice control is not available in this browser");
      return;
    }
    if (!handsFree) {
      if (K.getVideo) {
        try { K.freeCameraForMic && K.freeCameraForMic("kitchen_voice"); } catch {}
      }
      handsFree = true;
      K.setContinuousListen(true);
      ctx.status("Kitchen hands-free on — say next, back, repeat, or start timer 5 minutes");
    } else {
      handsFree = false;
      K.setContinuousListen(false);
      ctx.status("Kitchen hands-free off");
    }
    if (currentRecipe) renderDetail();
  }

  // ---------- voice ----------
  function handleVoice(c, clean, raw) {
    if (/^(next|next step|forward|continue)$/.test(clean)) return nextStep();
    if (/^(back|back step|previous|previous step|go back)$/.test(clean)) return prevStep();
    if (/^(repeat|repeat step|read (?:the )?step|read it again)$/.test(clean)) return repeatStep();
    if (/^(?:exit|close|leave|stop)\s+(?:(?:this|the)\s+)?(?:cooking\s+|kitchen\s+)?mode$/.test(clean)) {
      ctx.exitMode();
      return "Leaving Kitchen mode";
    }
    const servM = clean.match(/^(?:servings?|serves?|scale to)\s+(\d+)/);
    if (servM) {
      if (!currentRecipe) return "Open a recipe first";
      setServingsValue(servM[1]);
      return `Servings set to ${servings}`;
    }
    if (/^(more servings|servings up|double|halve|half servings)$/.test(clean)) {
      if (!currentRecipe) return "Open a recipe first";
      if (clean === "halve" || clean === "half servings") setServingsValue(Math.max(1, Math.ceil(servings / 2)));
      else if (clean === "double") setServingsValue(servings * 2);
      else setServingsValue(servings + 1);
      return `Servings set to ${servings}`;
    }
    const timerM = clean.match(/^(?:start|set|add)\s+(?:a\s+)?(?:timer|reminder)(?:\s+for)?\s+(.+)$/);
    if (timerM) {
      const mins = parseMinutes(timerM[1]);
      if (mins == null) return "Say a time, for example start timer 10 minutes";
      newTimer("Kitchen", Math.round(mins * 60000));
      ctx.say(`Timer started for ${Math.round(mins * 10) / 10} minutes.`);
      return `Timer started: ${Math.round(mins * 10) / 10} min`;
    }
    if (/^(stop|cancel|clear) (?:all )?timers?$/.test(clean)) {
      timers.filter((t) => t.state === "running" || t.state === "paused").forEach((t) => { t.state = "done"; });
      saveTimers();
      renderTimers();
      return "Timers stopped";
    }
    if (/^(favorites?|show favorites?)$/.test(clean)) {
      closeRecipe();
      filterFavorites = true;
      pantryMode = false;
      el.favFilter.setAttribute("aria-pressed", "true");
      el.pantryFilter.setAttribute("aria-pressed", "false");
      renderLibrary();
      return "Showing favorites";
    }
    if (/^(all recipes|show all|library|recipes)$/.test(clean)) {
      closeRecipe();
      filterFavorites = false;
      pantryMode = false;
      searchQuery = "";
      el.searchInput.value = "";
      el.favFilter.setAttribute("aria-pressed", "false");
      el.pantryFilter.setAttribute("aria-pressed", "false");
      renderLibrary();
      return "Recipe library";
    }
    const searchM = clean.match(/^(?:search|find)\s+(?:for\s+)?(.+)$/);
    if (searchM) {
      closeRecipe();
      searchQuery = searchM[1];
      el.searchInput.value = searchQuery;
      filterFavorites = false;
      pantryMode = /pantry|have|ingredient/.test(searchQuery) ? true : pantryMode;
      renderLibrary();
      return "Searching recipes";
    }
    return null;
  }

  mode = {
    id: "kitchen",
    name: "Kitchen",
    icon: "🍳",
    tagline: "Recipes, steps, timers and lists — hands-free.",
    async activate(c) {
      ctx = c;
      mounted = true;
      el = {};
      offline = false;
      searchQuery = "";
      filterFavorites = false;
      pantryMode = false;
      shoppingSelection = ctx.getState("shoppingSelection", {}) || {};
      shoppingChecked = ctx.getState("shoppingChecked", {}) || {};
      shoppingLines = ctx.getState("shoppingLines", []) || [];
      timers = ctx.getState("timers", []) || [];
      handsFree = false;
      if (!handsFreeCleanup) {
        handsFreeCleanup = true;
        ctx.onCleanup(() => {
          try { if (handsFree && global.KPC && global.KPC.setContinuousListen) global.KPC.setContinuousListen(false); } catch {}
          handsFree = false;
        });
      }
      // Normalize timers after restart: elapsed timers are marked done and
      // announced once so the user knows they finished while away.
      let dueWhileAway = [];
      timers = timers.filter((t) => t && t.id).map((t) => {
        const copy = Object.assign({}, t);
        if (copy.state === "running" && copy.endAt != null && Date.now() >= copy.endAt && !copy.alarmed) {
          copy.state = "done";
          copy.remainingMs = 0;
          dueWhileAway.push(copy);
        }
        return copy;
      });

      // Build DOM once
      const wrap = h("div", { class: "kitchen-mode lm-page" });
      el.wrap = wrap;

      // Library section
      const searchInput = h("input", {
        type: "search",
        placeholder: "Search recipes, ingredients, tags…",
        "aria-label": "Search recipes",
        oninput: (ev) => {
          searchQuery = ev.target.value;
          renderLibrary();
        },
      });
      const favFilter = h("button", { type: "button", "aria-pressed": "false", text: "★ Favorites", onclick: () => { filterFavorites = !filterFavorites; favFilter.setAttribute("aria-pressed", filterFavorites ? "true" : "false"); renderLibrary(); } });
      const pantryFilter = h("button", { type: "button", "aria-pressed": "false", text: "Pantry search", title: "Find recipes that use the ingredients you type", onclick: () => { pantryMode = !pantryMode; pantryFilter.setAttribute("aria-pressed", pantryMode ? "true" : "false"); if (!pantryMode) renderLibrary(); else runPantrySearch(); } });
      const pantryBtn = h("button", { type: "button", text: "Find with pantry", onclick: () => { pantryMode = true; pantryFilter.setAttribute("aria-pressed", "true"); runPantrySearch(); } });
      const refreshBtn = h("button", { type: "button", text: "Refresh library", onclick: async () => { await loadRecipes(); renderLibrary(); ctx.toast(offline ? "Offline — using saved recipes" : "Recipe library refreshed"); } });
      const libraryStatus = h("p", { class: "lm-muted", "aria-live": "polite" });
      const libraryList = h("div", { class: "kitchen-library" });
      const librarySection = h("section", { class: "kitchen-library-section", "aria-label": "Recipe library" }, [
        h("div", { class: "lm-card" }, [
          h("div", { class: "lm-row kitchen-search-row" }, [searchInput, favFilter, pantryFilter, pantryBtn, refreshBtn]),
          h("p", { class: "lm-muted", text: "Pantry search matches ingredients only (for example: chickpeas, lemon). Favorites and imported cards stay in your local library." }),
          libraryStatus,
        ]),
        libraryList,
      ]);
      el.searchInput = searchInput;
      el.favFilter = favFilter;
      el.pantryFilter = pantryFilter;
      el.libraryStatus = libraryStatus;
      el.libraryList = libraryList;
      el.librarySection = librarySection;

      // Detail section
      const detailSection = h("section", { class: "kitchen-detail", hidden: true, "aria-label": "Recipe" });
      const detailBody = h("div", { class: "kitchen-detail-body" });
      detailSection.appendChild(detailBody);
      el.detailSection = detailSection;
      el.detailBody = detailBody;

      // Timers section
      const timerName = h("input", { type: "text", placeholder: "Timer name (e.g. Pasta)", "aria-label": "Timer name" });
      const timerMins = h("input", { type: "number", min: "0.1", step: "0.5", value: "5", class: "kitchen-min-input", "aria-label": "Timer minutes" });
      const timerList = h("ul", { class: "kitchen-timers lm-list" });
      const addTimer = () => {
        const mins = Number(timerMins.value);
        if (!isFinite(mins) || mins <= 0) {
          ctx.toast("Enter timer minutes greater than 0");
          return;
        }
        newTimer(timerName.value.trim() || `Timer ${timers.length + 1}`, Math.round(mins * 60000));
        timerName.value = "";
      };
      const timersSection = h("section", { class: "lm-card", id: "kitchenTimers", "aria-label": "Kitchen timers" }, [
        h("h3", { text: "Timers" }),
        h("div", { class: "lm-row" }, [
          timerName,
          timerMins,
          h("span", { class: "lm-muted", text: "min" }),
          h("button", { type: "button", class: "primary", text: "Add timer", onclick: addTimer }),
          ...[1, 3, 5, 10, 15].map((m) =>
            h("button", { type: "button", class: "kitchen-quick-timer", text: m + "m", "aria-label": `Start ${m} minute timer`, onclick: () => newTimer("Kitchen", m * 60000) })
          ),
        ]),
        h("p", { class: "lm-muted", text: "Timers use the wall clock, keep running while you browse recipes, and survive a reload." }),
        timerList,
      ]);
      el.timerList = timerList;

      // Shopping section
      const shoppingBox = h("div", { class: "kitchen-shopping-box" });
      const shopStatus = h("p", { class: "lm-muted", "aria-live": "polite" });
      const shoppingSection = h("section", { class: "lm-card", id: "kitchenShopping", "aria-label": "Shopping list" }, [
        h("h3", { text: "Shopping list" }),
        shoppingBox,
        shopStatus,
      ]);
      el.shoppingBox = shoppingBox;
      el.shopStatus = shopStatus;
      el.shoppingSection = shoppingSection;

      // Import section
      const importUrl = h("input", { type: "url", placeholder: "https://public-site.example/recipe-page", "aria-label": "Recipe page URL" });
      const importAttribution = h("input", { type: "text", placeholder: "Attribution / source note (optional)", "aria-label": "Recipe attribution" });
      const importText = h("textarea", { placeholder: "Paste Pocket recipe JSON or schema.org Recipe JSON…", "aria-label": "Paste recipe JSON or text" });
      const importFile = h("input", { type: "file", accept: ".json,application/json,.txt,text/plain", "aria-label": "Choose recipe text or JSON file" });
      const importStatus = h("p", { class: "lm-muted", "aria-live": "polite" });
      const importHelp = h("p", { class: "lm-muted", text: "Import your own cards, JSON or public recipe pages with schema.org Recipe data. Pocket never copies copyrighted recipe photos and keeps attribution with every import." });
      const importSection = h("details", { class: "lm-card kitchen-import" }, [
        h("summary", { text: "Import a recipe (JSON, file or URL)" }),
        h("div", { class: "lm-col kitchen-import-body" }, [
          h("div", { class: "lm-row" }, [importUrl, h("button", { type: "button", text: "Import URL", onclick: () => runImport("url") })]),
          importAttribution,
          h("div", { class: "lm-row" }, [importFile, h("button", { type: "button", text: "Import file", onclick: () => runImport("file") })]),
          importText,
          h("div", { class: "lm-row" }, [h("button", { type: "button", class: "primary", text: "Import pasted recipe", onclick: () => runImport("text") })]),
          importStatus,
          importHelp,
          h("p", { class: "lm-muted", text: "URL import only accepts public http(s) pages and blocks private/LAN addresses. Images are not downloaded." }),
        ]),
      ]);
      el.importUrl = importUrl;
      el.importAttribution = importAttribution;
      el.importText = importText;
      el.importFile = importFile;
      el.importStatus = importStatus;
      el.importHelp = importHelp;

      // ---------- recipe-card scan (photo or PDF, private owned cards) ----------
      let scanCameraOn = false;
      let scanBusy = false;
      let scanDraftData = null;
      let scanPages = [];
      let scanTicker = null;
      let scanStartedAt = 0;
      let scanStatusBase = "";
      const scanAttr = h("input", { type: "text", placeholder: "Source / attribution note (for example: Grandma's card, or a store meal-kit card I own)", "aria-label": "Scanned recipe attribution" });
      const scanFile = h("input", { type: "file", multiple: true, accept: "image/*,application/pdf,.pdf", "aria-label": "Choose recipe card photos or PDFs (front and back)" });
      const scanCamBtn = h("button", { type: "button", "aria-pressed": "false", text: "Use camera for card scan: OFF" });
      const scanCaptureBtn = h("button", { type: "button", class: "primary", text: "Capture card photo", disabled: true });
      const scanUploadBtn = h("button", { type: "button", class: "primary", text: "Scan captured pages", disabled: true });
      const scanPagesList = h("ul", { class: "kitchen-scan-pages lm-list" });
      const scanPagesWrap = h("div", { class: "kitchen-scan-staged", hidden: true }, [
        h("p", { class: "lm-muted", text: "Captured card sides are staged in memory only (up to 6 pages). Add the front, turn the card over, then capture the back." }),
        scanPagesList,
      ]);
      const scanStatus = h("p", { class: "lm-muted kitchen-scan-status", "aria-live": "polite", text: "Choose one or more photos/PDFs (front and back) or use the camera. Only text is extracted into an editable draft." });
      const scanDraftBox = h("div", { class: "kitchen-scan-draft", hidden: true });
      const scanSection = h("section", { class: "lm-card kitchen-scan", id: "kitchenScan", "aria-label": "Scan a recipe card" }, [
        h("h3", { text: "Scan a recipe card (photo or PDF)" }),
        h("p", { class: "lm-muted", text: "Use your own card, a family recipe, or a card you own. Images go only to the LAN Portable vision/OCR worker. PDFs are read locally by text extraction. Nothing is stored until you review and save." }),
        h("div", { class: "lm-col kitchen-scan-inputs" }, [
          scanAttr,
          h("div", { class: "lm-row" }, [scanFile, h("button", { type: "button", class: "primary", text: "Scan photo or PDF", onclick: () => runScanFile() })]),
          h("div", { class: "lm-row" }, [scanCamBtn, scanCaptureBtn, scanUploadBtn]),
          scanPagesWrap,
        ]),
        scanStatus,
        scanDraftBox,
        h("p", { class: "lm-muted", text: "Uncertain readings are flagged for correction before saving. Pocket does not bundle or copy proprietary recipe cards or photos." }),
      ]);
      el.scanAttr = scanAttr;
      el.scanFile = scanFile;
      el.scanCamBtn = scanCamBtn;
      el.scanCaptureBtn = scanCaptureBtn;
      el.scanUploadBtn = scanUploadBtn;
      el.scanStatus = scanStatus;
      el.scanDraftBox = scanDraftBox;

      function scanLines(text) {
        return String(text || "").split(/\r?\n+/).map((x) => x.trim()).filter(Boolean);
      }
      function scanErrorText(e) {
        let msg = e && e.message ? e.message : String(e);
        let obj = e && e.body && typeof e.body === "object" ? e.body : null;
        if (!obj) {
          try { obj = JSON.parse(msg); } catch {}
        }
        if (obj && obj.detail) {
          const d = obj.detail;
          if (typeof d === "string") return d;
          if (typeof d === "object") {
            const bits = [];
            if (d.detail) bits.push(String(d.detail));
            if (d.hint && d.hint !== d.detail) bits.push(String(d.hint));
            if (d.error && !bits.length) bits.push(String(d.error));
            if (Array.isArray(d.page_errors) && d.page_errors.length) {
              bits.push("Page notes: " + d.page_errors.map((pe) => `page ${pe.page || "?"}: ${pe.detail || pe.error || "error"}`).join("; "));
            }
            if (bits.length) return bits.join(" ");
            return JSON.stringify(d);
          }
        }
        if (obj && obj.error) return String(obj.error);
        return msg;
      }
      function setScanStatus(text) {
        scanStatusBase = String(text || "");
        scanStatus.textContent = scanStatusBase;
      }
      function stopScanTicker() {
        if (scanTicker) {
          try { ctx.clearInterval(scanTicker); } catch { clearInterval(scanTicker); }
          scanTicker = null;
        }
      }
      function startScanTicker(base) {
        stopScanTicker();
        scanStartedAt = Date.now();
        setScanStatus(base);
        if (typeof ctx.setInterval === "function") {
          scanTicker = ctx.setInterval(() => {
            if (!scanBusy) return;
            const sec = Math.max(0, Math.round((Date.now() - scanStartedAt) / 1000));
            scanStatus.textContent = scanStatusBase + ` (${sec}s elapsed)`;
          }, 1000);
        }
      }
      function renderScanPages() {
        scanPagesList.textContent = "";
        scanPagesWrap.hidden = !scanPages.length;
        scanPages.forEach((pg, idx) => {
          const li = h("li", { class: "kitchen-scan-page lm-row" }, [
            h("span", { text: `Page ${idx + 1}: ${pg.filename || "photo"}` }),
            h("button", { type: "button", text: "Remove", "aria-label": `Remove captured page ${idx + 1}`, onclick: () => {
              if (scanBusy) return;
              scanPages.splice(idx, 1);
              renderScanPages();
              setScanStatus(scanPages.length ? `${scanPages.length} captured page(s) ready. Add another side or tap Scan captured pages.` : "Captured page removed. Nothing was sent.");
            } }),
          ]);
          scanPagesList.appendChild(li);
        });
        scanUploadBtn.disabled = !scanPages.length || scanBusy;
        scanUploadBtn.textContent = scanPages.length ? `Scan captured pages (${scanPages.length})` : "Scan captured pages";
      }
      function scanCameraUi() {
        scanCamBtn.setAttribute("aria-pressed", scanCameraOn ? "true" : "false");
        scanCamBtn.textContent = scanCameraOn ? "Use camera for card scan: ON" : "Use camera for card scan: OFF";
        scanCamBtn.classList.toggle("primary", scanCameraOn);
        scanCaptureBtn.disabled = !scanCameraOn || scanBusy;
        scanUploadBtn.disabled = !scanPages.length || scanBusy;
      }
      function stopScanCamera() {
        scanCameraOn = false;
        try { ctx.setCamera(false); } catch {}
        scanCameraUi();
      }
      function captureScanFrame() {
        const video = ctx.getVideo();
        if (!video || !video.videoWidth) return Promise.resolve(null);
        const canvas = document.createElement("canvas");
        const maxW = 1600;
        const scale = Math.min(1, maxW / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const c2d = canvas.getContext("2d");
        c2d.drawImage(video, 0, 0, canvas.width, canvas.height);
        return new Promise((resolve) => {
          try { canvas.toBlob((b) => resolve(b), "image/jpeg", 0.9); } catch { resolve(null); }
        });
      }
      async function uploadScan(pages) {
        const list = (pages || []).filter(Boolean);
        if (!list.length) {
          setScanStatus("Choose a JPEG/PNG/WebP photo or a text PDF first.");
          return;
        }
        if (list.length > 6) {
          setScanStatus("Choose up to 6 photos or PDF pages at once.");
          return;
        }
        const fd = new FormData();
        if (list.length === 1) {
          fd.append("file", list[0].blob, list[0].filename);
        } else {
          list.forEach((pg) => fd.append("files", pg.blob, pg.filename));
        }
        fd.append("profile_id", ctx.profileId());
        fd.append("attribution", (el.scanAttr.value || "").trim());
        const allPdf = list.every((pg) => /\.pdf$/i.test(pg.filename || "") || (pg.blob.type || "").includes("pdf"));
        const baseMsg = allPdf
          ? "Reading PDF text locally…"
          : list.length > 1
            ? `Scanning ${list.length} pages with the LAN Portable vision/OCR worker… This can take 1–2 minutes per photo; keep this screen open.`
            : "Scanning the card with the LAN Portable vision/OCR worker… This can take about 1–2 minutes; keep this screen open.";
        startScanTicker(baseMsg);
        try {
          const res = await ctx.api("/api/life/recipes/scan", { method: "POST", body: fd });
          scanDraftData = res;
          renderScanDraft(res);
          const w = (res && res.worker) || {};
          const detail = (w.page_details && w.page_details[0]) || {};
          const workerBits = [w.model, w.worker].filter(Boolean).join(" @ ");
          const bits = ["Draft ready — review every field, fix flagged items, then save."];
          if (workerBits) bits.push("Worker: " + workerBits);
          if (detail.ocr_layout) bits.push("OCR layout: " + detail.ocr_layout + (detail.ocr_rotation ? " (rotation " + detail.ocr_rotation + "°)" : ""));
          if (res && res.sources && res.sources.primary) bits.push("Primary text: " + res.sources.primary);
          if (res && res.partial) bits.push("Partial result — check the page notes");
          if (res && res.worker && res.worker.ocr === false) bits.push("OCR unavailable");
          bits.push("No frame or file was retained.");
          stopScanTicker();
          setScanStatus(bits.join(" · "));
          scanPages = [];
          renderScanPages();
          try { el.scanFile.value = ""; } catch {}
        } catch (e) {
          stopScanTicker();
          const msg = scanErrorText(e).slice(0, 500);
          setScanStatus("Scan failed: " + msg);
          ctx.toast("Recipe scan failed — see the message under Scan a recipe card");
        }
      }
      async function runScanFile() {
        if (scanBusy) return;
        const selected = Array.from((el.scanFile && el.scanFile.files) || []);
        if (!selected.length) {
          setScanStatus("Choose a JPEG/PNG/WebP photo or a text PDF first.");
          return;
        }
        if (selected.length > 6) {
          setScanStatus("Choose up to 6 photos or PDF pages at once (for example front and back).");
          return;
        }
        const tooBig = selected.find((f) => f.size > 8 * 1024 * 1024);
        if (tooBig) {
          setScanStatus(`That file (${tooBig.name || "selected file"}) is larger than 8 MB. Use a smaller photo or PDF.`);
          return;
        }
        scanBusy = true;
        scanCameraUi();
        try {
          await uploadScan(selected.map((f, i) => ({ blob: f, filename: f.name || `recipe-card-${i + 1}.jpg` })));
        } finally {
          scanBusy = false;
          stopScanTicker();
          scanCameraUi();
        }
      }
      async function captureScanPage() {
        if (scanBusy) return;
        if (scanPages.length >= 6) {
          setScanStatus("You already captured 6 pages. Remove one or scan the captured pages before adding more.");
          return;
        }
        scanBusy = true;
        scanCameraUi();
        try {
          const blob = await captureScanFrame();
          if (!blob) throw new Error("No camera frame yet. Wait a moment after turning the camera on.");
          stopScanCamera();
          scanPages.push({ blob, filename: `recipe-card-page-${scanPages.length + 1}.jpg` });
          renderScanPages();
          setScanStatus(`Captured page ${scanPages.length}. Turn the card over and capture the back, or tap Scan captured pages. Nothing was saved yet.`);
        } catch (e) {
          setScanStatus("Capture failed: " + scanErrorText(e).slice(0, 300));
        } finally {
          scanBusy = false;
          scanCameraUi();
        }
      }
      async function uploadCapturedPages() {
        if (scanBusy || !scanPages.length) return;
        scanBusy = true;
        scanCameraUi();
        try {
          await uploadScan(scanPages.slice());
        } finally {
          scanBusy = false;
          stopScanTicker();
          scanCameraUi();
        }
      }
      function renderScanDraft(res) {
        const box = el.scanDraftBox;
        box.textContent = "";
        box.hidden = false;
        const d = (res && res.draft) || {};
        const uncertain = (res && res.uncertain) || [];
        const titleIn = h("input", { type: "text", value: d.title || "", "aria-label": "Scanned recipe title", class: "kitchen-scan-title" });
        const descIn = h("textarea", { rows: "3", "aria-label": "Scanned recipe description, temperatures and timings", text: d.description || "" });
        const servIn = h("input", { type: "number", min: "1", max: "48", value: String(d.servings || 2), "aria-label": "Scanned servings" });
        const prepIn = h("input", { type: "number", min: "0", max: "600", value: String(d.prep_min || 0), "aria-label": "Scanned prep minutes" });
        const cookIn = h("input", { type: "number", min: "0", max: "600", value: String(d.cook_min || 0), "aria-label": "Scanned cook minutes" });
        const tagsIn = h("input", { type: "text", value: (d.tags || []).join(", "), "aria-label": "Scanned recipe tags" });
        const attrIn = h("input", { type: "text", value: d.attribution || "", "aria-label": "Scanned recipe attribution" });
        const ingIn = h("textarea", { rows: String(Math.min(12, Math.max(4, (d.ingredients || []).length + 1))), "aria-label": "Scanned ingredients, one per line", text: (d.ingredients || []).map((i) => i.raw || i.item || "").join("\n") });
        const stepIn = h("textarea", { rows: String(Math.min(14, Math.max(4, (d.steps || []).length + 1))), "aria-label": "Scanned preparation steps, one per line", text: (d.steps || []).join("\n") });
        const status = h("p", { class: "lm-muted", "aria-live": "polite" });
        const metaBits = [];
        if (res && res.source_kind) metaBits.push("Source: " + res.source_kind);
        if (res && res.worker) {
          const wb = [res.worker.model, res.worker.worker].filter(Boolean).join(" @ ");
          if (wb) metaBits.push("Worker: " + wb);
          if (res.worker.pages) metaBits.push(res.worker.pages + " page(s)");
          if (res.worker.ocr === false) metaBits.push("OCR text unavailable");
          if (res.worker.total_ms) metaBits.push("Worker time: " + (Math.round(Number(res.worker.total_ms) / 100) / 10) + "s");
        }
        if (res && res.sources && res.sources.primary) metaBits.push("Primary text: " + res.sources.primary);
        if (res && res.partial) metaBits.push("Partial result — check flagged page notes");
        if (res && res.lan_only) metaBits.push("LAN-only · no Station inference · frame not retained");
        if (metaBits.length) box.appendChild(h("p", { class: "lm-muted kitchen-scan-meta", text: metaBits.join(" · ") }));
        if (uncertain.length) {
          const warn = h("div", { class: "kitchen-scan-uncertain", role: "alert" }, [
            h("strong", { text: "Check these flagged readings:" }),
            h("ul", { class: "lm-list" }, uncertain.map((u) => h("li", { text: String(u) }))),
          ]);
          box.appendChild(warn);
        }
        if ((d.temperatures || []).length || (d.timings || []).length) {
          box.appendChild(h("p", { class: "lm-muted", text: "Extracted temperatures: " + ((d.temperatures || []).join(", ") || "none") + " · Timings: " + ((d.timings || []).map((t) => t.text).join("; ") || "none") + ". These are kept in the description and can be edited there." }));
        }
        box.appendChild(h("div", { class: "lm-col kitchen-scan-form" }, [
          h("label", { text: "Title" }), titleIn,
          h("label", { text: "Description, temperatures and timings" }), descIn,
          h("div", { class: "lm-row" }, [
            h("label", { text: "Servings" }), servIn,
            h("label", { text: "Prep min" }), prepIn,
            h("label", { text: "Cook min" }), cookIn,
          ]),
          h("label", { text: "Tags (comma separated)" }), tagsIn,
          h("label", { text: "Attribution / source" }), attrIn,
          h("label", { text: "Ingredients (one per line — fix flagged items)" }), ingIn,
          h("label", { text: "Steps (one per line — fix flagged items)" }), stepIn,
          h("div", { class: "lm-row" }, [
            h("button", { type: "button", class: "primary kitchen-scan-save", text: "Save to cookbook", onclick: async () => {
              const title = titleIn.value.trim();
              const ingredients = scanLines(ingIn.value);
              const steps = scanLines(stepIn.value);
              if (!title) { status.textContent = "Enter a recipe title before saving."; return; }
              if (!ingredients.length) { status.textContent = "Add at least one ingredient before saving."; return; }
              if (!steps.length) { status.textContent = "Add at least one preparation step before saving."; return; }
              const recipe = {
                title,
                description: descIn.value.trim(),
                servings: Math.max(1, Math.min(48, Number(servIn.value) || 2)),
                prep_min: Math.max(0, Number(prepIn.value) || 0),
                cook_min: Math.max(0, Number(cookIn.value) || 0),
                tags: tagsIn.value.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 12),
                attribution: attrIn.value.trim() || "User-provided scanned recipe card",
                ingredients,
                steps,
                image: { kind: "plate", label: "📷", tone: "blue" },
              };
              status.textContent = "Saving…";
              try {
                const saved = await ctx.lifeApi("/api/life/recipes", { method: "POST", body: { profile_id: ctx.profileId(), recipe } });
                await loadRecipes();
                renderLibrary();
                box.hidden = true;
                box.textContent = "";
                scanDraftData = null;
                scanStatus.textContent = (saved && saved.duplicate ? "Already in your cookbook: " : "Saved to your cookbook: ") + title;
                ctx.toast("Scanned recipe saved");
                if (saved && saved.recipe && saved.recipe.id) openRecipe(saved.recipe.id);
              } catch (e) {
                status.textContent = "Could not save: " + scanErrorText(e).slice(0, 200);
              }
            } }),
            h("button", { type: "button", text: "Discard draft", onclick: () => {
              box.hidden = true;
              box.textContent = "";
              scanDraftData = null;
              setScanStatus("Draft discarded. Nothing was saved.");
            } }),
          ]),
          status,
        ]));
      }
      scanCamBtn.addEventListener("click", () => {
        if (scanBusy) return;
        scanCameraOn = !scanCameraOn;
        if (scanCameraOn) {
          ctx.setCamera(true);
          setScanStatus("Camera on — hold one side of the recipe card steady in good light, then tap Capture card photo. Capture the front, then flip the card for the back.");
        } else {
          ctx.setCamera(false);
          setScanStatus("Camera off — hardware released. No frame was saved.");
        }
        scanCameraUi();
      });
      scanCaptureBtn.addEventListener("click", captureScanPage);
      scanUploadBtn.addEventListener("click", uploadCapturedPages);
      renderScanPages();
      scanCameraUi();

      wrap.append(librarySection, detailSection, timersSection, shoppingSection, scanSection, importSection);
      ctx.root.appendChild(wrap);

      async function runPantrySearch() {
        const q = (el.searchInput.value || "").trim();
        if (!q) {
          renderLibrary();
          return;
        }
        try {
          const r = await ctx.lifeApi("/api/life/recipes?pantry=1&q=" + encodeURIComponent(q));
          const list = (r && r.recipes) || [];
          const merged = recipes.slice();
          for (const rec of list) {
            const i = merged.findIndex((x) => x.id === rec.id);
            if (i >= 0) merged[i] = rec;
            else merged.push(rec);
          }
          recipes = merged;
          ctx.setState("recipes", recipes);
          offline = false;
          renderLibrary();
        } catch {
          offline = true;
          renderLibrary();
        }
      }

      searchInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" && pantryMode) runPantrySearch();
      });

      await loadRecipes();
      renderLibrary();
      renderTimers();
      renderShopping();
      timerTick = ctx.setInterval(tickTimers, 250);
      // Re-read server-synced state after local render.
      ctx.stateReady().then(() => {
        if (!mounted) return;
        const remote = ctx.getState("timers", null);
        if (Array.isArray(remote) && remote.length && !timers.length) {
          timers = remote;
          renderTimers();
        }
      });
      for (const t of dueWhileAway) {
        ctx.toast(`${t.name} timer finished while you were away`);
        Promise.resolve(ctx.sound("timer_done")).catch(() => {});
      }
      ctx.react("happiness", "appreciate");
    },
    async deactivate() {
      mounted = false;
      if (timerTick) {
        try { ctx.clearInterval(timerTick); } catch {}
        timerTick = null;
      }
      if (handsFree) {
        handsFree = false;
        try { if (global.KPC && global.KPC.setContinuousListen) global.KPC.setContinuousListen(false); } catch {}
      }
      if (ctx && ctx.cameraInUse && ctx.cameraInUse()) {
        try { ctx.setCamera(false); } catch {}
      }
      ctx = null;
      mode = null;
    },
    handleVoice(c, clean, raw) {
      if (!ctx || !el.librarySection) return null;
      return handleVoice(c, clean, raw);
    },
  };

  global.KPCModes.register(mode);
})(typeof window !== "undefined" ? window : globalThis);
