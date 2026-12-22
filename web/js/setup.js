/**
 * Pocket Companion 2.2 — setup wizard and capability dashboard.
 * No external calls, no analytics. Uses only the Pocket server API.
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  let token = "";
  try {
    token = localStorage.getItem("kpc.setup.adminToken") || "";
    if (!token) {
      const raw = localStorage.getItem("kpc.v1");
      if (raw) token = JSON.parse(raw).adminToken || "";
    }
  } catch (_) {}

  const state = {
    status: null,
    resources: null,
    discovery: { endpoints: [] },
    selected: { provider: "", base_url: "", model: "", display_name: "" },
    customEndpoints: [],
  };

  function authHeaders(extra) {
    const h = Object.assign({ "Content-Type": "application/json" }, extra || {});
    if (token) h["X-KPC-Token"] = token;
    return h;
  }

  async function api(path, opts) {
    const response = await fetch(path, Object.assign({ headers: authHeaders() }, opts || {}));
    let data = null;
    try {
      data = await response.json();
    } catch (_) {
      data = null;
    }
    if (!response.ok) {
      const detail = (data && (data.detail || data.error)) || "HTTP " + response.status;
      throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
    }
    return data;
  }

  function text(el, value) {
    if (el) el.textContent = value == null ? "" : String(value);
  }

  function currentMode() {
    const checked = document.querySelector('input[name="setupMode"]:checked');
    return checked ? checked.value : "standalone";
  }

  function renderCapabilities(caps, setup) {
    const grid = $("capabilitiesGrid");
    if (!grid) return;
    grid.innerHTML = "";
    const order = [
      "chat",
      "voice_output",
      "speech_input",
      "vision",
      "ocr",
      "offline_tools",
      "memory",
      "internet",
      "bridge",
    ];
    const labels = {
      chat: "Chat model",
      voice_output: "Voice output",
      speech_input: "Speech input",
      vision: "Vision",
      ocr: "OCR",
      offline_tools: "Offline tools & games",
      memory: "Memory",
      internet: "Internet & weather",
      bridge: "Samwise Bridge (optional)",
    };
    for (const key of order) {
      const cap = (caps || {})[key];
      if (!cap) continue;
      const card = document.createElement("div");
      card.className = "cap-card";
      card.setAttribute("role", "listitem");
      const top = document.createElement("div");
      top.className = "cap-top";
      const title = document.createElement("span");
      title.textContent = labels[key] || key;
      const badge = document.createElement("span");
      badge.className = "cap-state " + cap.state;
      badge.textContent = String(cap.state || "").replace(/_/g, " ");
      top.appendChild(title);
      top.appendChild(badge);
      const detail = document.createElement("div");
      detail.className = "cap-detail";
      detail.textContent = cap.detail || "";
      card.appendChild(top);
      card.appendChild(detail);
      if (cap.action) {
        const action = document.createElement("div");
        action.className = "cap-action";
        action.textContent = cap.action;
        card.appendChild(action);
      }
      grid.appendChild(card);
    }
    const badge = $("setupStateBadge");
    if (badge) {
      badge.textContent = setup && setup.completed ? "Setup complete" : "Setup needed";
    }
    const hint = $("dashboardHint");
    if (hint) {
      const msgs = [];
      if (setup && setup.existing_configuration) msgs.push(setup.notice || "Existing configuration preserved.");
      else if (setup && !setup.completed) msgs.push("Welcome. Run the short wizard below to connect your own AI model.");
      else msgs.push("You can change any provider later; a config backup is written before each change.");
      if ((caps || {}).internet && caps.internet.state === "intentionally_disabled") {
        msgs.push("Offline internet mode is intentional, not a failure.");
      }
      hint.textContent = msgs.join(" ");
    }
    const banner = $("setupBanner");
    if (banner) {
      if (setup && setup.existing_configuration) {
        banner.hidden = false;
        banner.textContent = setup.notice || "Existing configuration preserved.";
      } else if (setup && !setup.completed) {
        banner.hidden = false;
        banner.textContent = "First run: finish this short setup so Pocket can talk to a model on your system.";
      } else {
        banner.hidden = true;
        banner.textContent = "";
      }
    }
  }

  function renderResources(system) {
    if (!system) return;
    const total = (system.ram && system.ram.total_gb) || 0;
    const avail = (system.ram && system.ram.available_gb) || 0;
    const cpu = system.cpu || {};
    const gpus = system.gpus || [];
    text(
      $("resourceSummary"),
      `Tier: ${system.tier || "unknown"} — ${system.recommendation ? system.recommendation.summary : ""}`
    );
    const list = $("resourceList");
    if (list) {
      list.innerHTML = "";
      const rows = [
        `CPU: ${cpu.model || "unknown"} (${cpu.count || "?"} logical cores)`,
        `Memory: ${total ? total + " GB total, " + avail + " GB available" : "unknown"}`,
        gpus.length
          ? `GPU: ${gpus.map((g) => g.name + (g.memory_gb ? " (" + g.memory_gb + " GB)" : "")).join(", ")}`
          : "GPU: none detected (CPU inference is supported)",
      ];
      if (system.recommendation && system.recommendation.suggested_models) {
        rows.push("Suggested models: " + system.recommendation.suggested_models.join(", "));
      }
      for (const row of rows) {
        const li = document.createElement("li");
        li.textContent = row;
        list.appendChild(li);
      }
    }
    text($("recommendNote"), system.recommendation ? system.recommendation.note || "" : "");
  }

  function fillForm(status) {
    const cur = (status && status.current) || {};
    const p = cur.providers || {};
    const dep = (status && status.setup) || {};
    const mode = dep.mode === "lan" ? "lan" : "standalone";
    const radio = document.querySelector(`input[name="setupMode"][value="${mode}"]`);
    if (radio) radio.checked = true;
    $("voiceEnabled").checked = !!(p.kayock_voice && p.kayock_voice.base_url);
    $("voiceUrl").value = (p.kayock_voice && p.kayock_voice.base_url) || "";
    $("voiceName").value = (p.kayock_voice && p.kayock_voice.default_voice) || "";
    $("sttEnabled").checked = !!(p.stt && p.stt.base_url);
    $("sttUrl").value = (p.stt && p.stt.base_url) || "";
    const v = cur.vision || {};
    $("visionEnabled").checked = !!v.enabled;
    $("visionTransport").value = v.transport || "portable_ssh";
    $("visionHost").value = v.ssh_host || "";
    $("visionUrl").value = v.base_url || "";
    const tools = cur.tools || {};
    $("internetEnabled").checked = !!tools.internet_enabled;
    $("weatherLocation").value = tools.weather_location || "";
    const setupProvider = (status.preview_provider || "") || "";
    const lc = p.llama_cpp || {};
    const ol = p.ollama || {};
    let provider = setupProvider;
    if (!provider) {
      if (dep.chat_provider) provider = dep.chat_provider;
      else if (lc.base_url && lc.default_model) provider = "llama_cpp";
      else if (ol.base_url) provider = "ollama";
    }
    if (provider && provider !== "none") {
      $("providerSelect").value = provider;
      const chosen = provider === "llama_cpp" ? lc : ol;
      $("baseUrlInput").value = chosen.base_url || "";
      state.selected = {
        provider,
        base_url: chosen.base_url || "",
        model: chosen.default_model || "",
        display_name: lc.display_name || "",
      };
      if (chosen.default_model) {
        const sel = $("modelSelect");
        sel.innerHTML = "";
        const opt = document.createElement("option");
        opt.value = chosen.default_model;
        opt.textContent = chosen.default_model + " (current)";
        sel.appendChild(opt);
        sel.value = chosen.default_model;
      } else if (provider === "ollama" || provider === "llama_cpp") {
        state.selected = { provider, base_url: chosen.base_url || "", model: "", display_name: "" };
      }
      if (provider === "llama_cpp") {
        $("displayNameField").hidden = false;
        if (lc.display_name) $("displayNameInput").value = lc.display_name;
      }
    }
    toggleOptionalFields();
  }

  function toggleOptionalFields() {
    $("voiceFields").hidden = !$("voiceEnabled").checked;
    $("sttFields").hidden = !$("sttEnabled").checked;
    $("visionFields").hidden = !$("visionEnabled").checked;
    $("internetFields").hidden = !$("internetEnabled").checked;
    const http = $("visionTransport").value === "http";
    $("visionUrlField").hidden = !http;
    $("visionHost").closest(".field").hidden = http;
    $("displayNameField").hidden = $("providerSelect").value !== "llama_cpp";
  }

  function endpointCard(ep) {
    const card = document.createElement("div");
    card.className = "endpoint-card";
    card.setAttribute("role", "listitem");
    const usable = !!ep.usable;
    if (state.selected.base_url && ep.url === state.selected.base_url) card.classList.add("selected");
    const head = document.createElement("div");
    head.className = "endpoint-head";
    const left = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = ep.ok ? (ep.kind === "ollama" ? "Ollama" : "OpenAI-compatible (llama.cpp)") + " · " + ep.url : ep.url;
    const meta = document.createElement("div");
    meta.className = "endpoint-meta";
    meta.textContent = (ep.detail || "") + (ep.latency_ms != null ? " · " + Math.round(ep.latency_ms) + " ms" : "") +
      (ep.source ? " · " + ep.source : "") + (ep.local ? " · this computer" : " · LAN");
    left.appendChild(title);
    left.appendChild(meta);
    head.appendChild(left);
    if (ep.ok && usable) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "secondary";
      btn.textContent = "Use this server";
      btn.style.minHeight = "40px";
      btn.onclick = () => selectEndpoint(ep);
      head.appendChild(btn);
    } else if (ep.ok && !usable) {
      const note = document.createElement("span");
      note.className = "cap-state intentionally_disabled";
      note.textContent = "not usable in LAN mode";
      head.appendChild(note);
    }
    card.appendChild(head);
    if (ep.ok && (ep.models || []).length) {
      const row = document.createElement("div");
      row.className = "model-chip-row";
      for (const m of ep.models) {
        if (m.embedding_only) continue;
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "model-chip" +
          (state.selected.base_url === ep.url && state.selected.model === m.id ? " selected" : "");
        chip.textContent = m.name || m.id;
        chip.title = [m.parameter_size, m.quantization, m.size_bytes ? Math.round(m.size_bytes / 1e9) + " GB" : ""]
          .filter(Boolean)
          .join(" · ");
        chip.onclick = () => {
          selectEndpoint(ep);
          state.selected.model = m.id;
          syncModelOptions(ep);
          renderEndpoints();
        };
        row.appendChild(chip);
      }
      card.appendChild(row);
    } else if (ep.ok) {
      const empty = document.createElement("div");
      empty.className = "endpoint-meta";
      empty.textContent = "No models listed. Pull or serve a model, then scan again.";
      card.appendChild(empty);
    }
    return card;
  }

  function selectEndpoint(ep) {
    state.selected.provider = ep.kind === "ollama" ? "ollama" : "llama_cpp";
    state.selected.base_url = ep.url;
    state.selected.model = "";
    $("providerSelect").value = state.selected.provider;
    $("baseUrlInput").value = ep.url;
    syncModelOptions(ep);
    toggleOptionalFields();
    updateReview();
  }

  function syncModelOptions(ep) {
    const sel = $("modelSelect");
    sel.innerHTML = "";
    const models = (ep.models || []).filter((m) => !m.embedding_only);
    if (!models.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No chat models listed";
      sel.appendChild(opt);
      return;
    }
    for (const m of models) {
      const opt = document.createElement("option");
      opt.value = m.id;
      const parts = [m.name || m.id];
      if (m.parameter_size) parts.push(m.parameter_size);
      if (m.quantization) parts.push(m.quantization);
      if (m.size_bytes) parts.push(Math.round(m.size_bytes / 1e9) + " GB");
      opt.textContent = parts.join(" · ");
      sel.appendChild(opt);
    }
    if (state.selected.model && models.some((m) => m.id === state.selected.model)) {
      sel.value = state.selected.model;
    } else {
      state.selected.model = models[0].id;
      sel.value = models[0].id;
    }
  }

  function renderEndpoints() {
    const box = $("endpointList");
    if (!box) return;
    box.innerHTML = "";
    const eps = (state.discovery && state.discovery.endpoints) || [];
    if (!eps.length) {
      const p = document.createElement("p");
      p.className = "hint";
      p.textContent = "No scan run yet. Press Scan for model servers.";
      box.appendChild(p);
      return;
    }
    for (const ep of eps) box.appendChild(endpointCard(ep));
  }

  async function scan() {
    const btn = $("scanBtn");
    btn.disabled = true;
    text($("scanState"), "Scanning configured and local endpoints…");
    try {
      const mode = currentMode();
      const res = await api("/api/setup/discover", {
        method: "POST",
        body: JSON.stringify({ mode, endpoints: state.customEndpoints }),
      });
      state.discovery = res;
      const usable = (res.endpoints || []).filter((e) => e.usable);
      const reachable = (res.endpoints || []).filter((e) => e.ok);
      let msg = `Scanned ${(res.endpoints || []).length} endpoint(s): ${usable.length} usable, ${reachable.length} reachable.`;
      if (mode === "lan") {
        const local = reachable.filter((e) => e.local && !e.usable);
        if (local.length) msg += " Local services were found but are blocked in Distributed LAN mode. Choose Single computer to use them.";
      }
      text($("scanState"), msg);
      renderEndpoints();
      if (usable.length && !state.selected.base_url) {
        selectEndpoint(usable[0]);
        renderEndpoints();
      }
      if (!usable.length) {
        text(
          $("scanState"),
          msg + " Start Ollama or llama.cpp, then scan again. You can also enter a LAN server address."
        );
      }
    } catch (e) {
      text($("scanState"), "Scan failed: " + e.message);
    } finally {
      btn.disabled = false;
      updateReview();
    }
  }

  async function addManualEndpoint() {
    const url = ($("manualEndpoint").value || "").trim();
    if (!url) return;
    if (!state.customEndpoints.includes(url)) state.customEndpoints.push(url);
    $("manualEndpoint").value = "";
    await scan();
  }

  function buildPayload() {
    const provider = $("providerSelect").value;
    const mode = currentMode();
    const payload = {
      mode,
      provider,
      base_url: ($("baseUrlInput").value || "").trim(),
      model: ($("modelSelect").value || state.selected.model || "").trim(),
      display_name: ($("displayNameInput").value || "").trim(),
      voice: {
        enabled: $("voiceEnabled").checked,
        base_url: ($("voiceUrl").value || "").trim(),
        default_voice: ($("voiceName").value || "").trim(),
      },
      stt: {
        enabled: $("sttEnabled").checked,
        base_url: ($("sttUrl").value || "").trim(),
      },
      vision: {
        enabled: $("visionEnabled").checked,
        transport: $("visionTransport").value,
        ssh_host: ($("visionHost").value || "").trim(),
        base_url: ($("visionUrl").value || "").trim(),
      },
      tools: {
        internet_enabled: $("internetEnabled").checked,
        weather_location: ($("weatherLocation").value || "").trim(),
      },
    };
    if (provider === "none") {
      payload.base_url = "";
      payload.model = "";
    }
    return payload;
  }

  function updateReview() {
    const p = buildPayload();
    const lines = [];
    lines.push("Mode: " + (p.mode === "standalone" ? "Single computer (local inference allowed)" : "Distributed LAN (remote-only)"));
    if (p.provider === "none") lines.push("Chat model: none yet (offline tools only)");
    else lines.push(`Chat: ${p.provider} · ${p.model || "(no model selected)"} @ ${p.base_url || "(no server URL)"}`);
    lines.push("Voice output: " + (p.voice.enabled ? p.voice.base_url || "(URL missing)" : "off (text-only)"));
    lines.push("Speech input: " + (p.stt.enabled ? p.stt.base_url || "(URL missing)" : "off (text-only)"));
    lines.push(
      "Vision/OCR: " +
        (p.vision.enabled
          ? p.vision.transport === "http"
            ? p.vision.base_url || "(URL missing)"
            : p.vision.ssh_host || "(host missing)"
          : "off (optional)")
    );
    lines.push("Internet/weather: " + (p.tools.internet_enabled ? "enabled" : "off (intentional offline mode)"));
    text($("reviewBox"), lines.join("\n"));
  }

  async function testConnection() {
    const p = buildPayload();
    $("testOutput").textContent = "Testing connection…";
    if (p.provider === "none") {
      $("testOutput").textContent = "No chat model selected. You can still save in offline/text-only mode; offline tools will work.";
      return;
    }
    if (!p.base_url) {
      $("testOutput").textContent = "Enter a model server URL first.";
      return;
    }
    $("testBtn").disabled = true;
    try {
      const res = await api("/api/setup/test", {
        method: "POST",
        body: JSON.stringify({ mode: p.mode, provider: p.provider, base_url: p.base_url, model: p.model }),
      });
      const lines = [res.ok ? "PASS — " : "PROBLEM — " + res.detail];
      const steps = res.steps || {};
      if (steps.reachability) {
        lines.push(`Reachability: ${steps.reachability.ok ? "ok" : "failed"} — ${steps.reachability.detail || ""}`);
      }
      if (steps.model) {
        lines.push(`Model: ${steps.model.ok ? "ok" : "failed"} — ${steps.model.detail || ""}`);
      }
      if (steps.provider_mismatch) lines.push("Provider: " + steps.provider_mismatch);
      if ((res.models || []).length) {
        lines.push("Catalog: " + res.models.map((m) => m.name || m.id).join(", "));
      }
      $("testOutput").textContent = lines.join("\n");
    } catch (e) {
      $("testOutput").textContent = "Test failed: " + e.message;
    } finally {
      $("testBtn").disabled = false;
    }
  }

  async function applySetup() {
    const p = buildPayload();
    $("applyBtn").disabled = true;
    text($("saveMsg"), "Saving setup and writing a config backup…");
    try {
      const res = await api("/api/setup/apply", { method: "POST", body: JSON.stringify(p) });
      text(
        $("saveMsg"),
        "Saved. " + (res.note || "") + (res.backup_file ? " Backup: " + res.backup_file : "")
      );
      await loadStatus();
      if (res.capabilities) renderCapabilities(res.capabilities, res.setup || {});
      $("stepReview").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      text($("saveMsg"), "Could not save: " + e.message);
    } finally {
      $("applyBtn").disabled = false;
      updateReview();
    }
  }

  async function loadStatus() {
    const data = await api("/api/setup/status");
    state.status = data;
    state.resources = data.system;
    renderCapabilities(data.capabilities || {}, data.setup || {});
    renderResources(data.system || {});
    fillForm(data);
    updateReview();
    return data;
  }

  function wire() {
    $("adminToken").value = token;
    $("adminToken").addEventListener("change", (e) => {
      token = (e.target.value || "").trim();
      try {
        localStorage.setItem("kpc.setup.adminToken", token);
      } catch (_) {}
    });
    document.querySelectorAll('input[name="setupMode"]').forEach((el) => {
      el.addEventListener("change", () => {
        updateReview();
        // A mode change may make a previously local endpoint invalid. Re-scan on request.
      });
    });
    $("scanBtn").addEventListener("click", scan);
    $("addEndpointBtn").addEventListener("click", addManualEndpoint);
    $("providerSelect").addEventListener("change", () => {
      state.selected.provider = $("providerSelect").value;
      toggleOptionalFields();
      updateReview();
    });
    $("baseUrlInput").addEventListener("input", () => {
      state.selected.base_url = ($("baseUrlInput").value || "").trim();
      updateReview();
    });
    $("modelSelect").addEventListener("change", () => {
      state.selected.model = $("modelSelect").value;
      updateReview();
    });
    ["voiceEnabled", "sttEnabled", "visionEnabled", "internetEnabled", "visionTransport"].forEach((id) => {
      $(id).addEventListener("change", () => {
        toggleOptionalFields();
        updateReview();
      });
    });
    ["voiceUrl", "voiceName", "sttUrl", "visionHost", "visionUrl", "weatherLocation", "displayNameInput"].forEach((id) => {
      $(id).addEventListener("input", updateReview);
    });
    $("testBtn").addEventListener("click", testConnection);
    $("applyBtn").addEventListener("click", applySetup);
    $("refreshStatusBtn").addEventListener("click", () => {
      loadStatus().catch((e) => text($("dashboardHint"), "Refresh failed: " + e.message));
    });
    $("openWizardBtn").addEventListener("click", () => {
      $("setupWizard").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    toggleOptionalFields();
  }

  async function init() {
    wire();
    try {
      const data = await loadStatus();
      const incomplete = !(data.setup && data.setup.completed);
      if (!incomplete) {
        $("setupWizard").classList.add("collapsed-ready");
      }
      // Show the dashboard first; the wizard stays accessible for later edits.
      renderEndpoints();
    } catch (e) {
      text($("dashboardHint"), "Could not load setup status: " + e.message);
      if (/401|403|token/i.test(e.message)) {
        $("setupBanner").hidden = false;
        $("setupBanner").textContent = "Admin token required. Enter it in the top-right field and refresh.";
      }
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
