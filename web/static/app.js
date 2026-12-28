(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const ICONS = {
    spark: "i-spark", chat: "i-chat", image: "i-image", plus: "i-plus", paperclip: "i-paperclip",
    arrow: "i-arrow-up", stop: "i-stop", copy: "i-copy", refresh: "i-refresh", download: "i-download",
    trash: "i-trash", x: "i-x", file: "i-file", sendFile: "i-send-file", check: "i-check", wand: "i-wand", bolt: "i-bolt",
    mic: "i-mic", music: "i-music", video: "i-video",
  };
  const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "bmp", "gif", "tif", "tiff"]);
  const STORAGE_KEY = "local-studio-settings-v1";
  const DEFAULT_SETTINGS = {
    text: {
      tier: "fast",
      fast: { temperature: 0.6, maxTokens: 2048 },
      quality: { temperature: 0.7, maxTokens: 2048 },
    },
    image: { width: 1024, height: 1024, seed: "", engine: "turbo" },
    video: { seconds: 5 },
  };

  const state = {
    mode: ["text", "image", "voice", "music", "video"].includes(localStorage.getItem("local-studio-last-mode")) ? localStorage.getItem("local-studio-last-mode") : "text",
    chats: [],
    chat: null,
    messages: [],
    pending: [],
    drafts: { text: "", image: "", voice: "", music: "", video: "" },
    settings: loadSettings(),
    busy: false,
    busyMode: null,
    abort: null,
    progressTimer: null,
    health: null,
  };

  const els = {
    messages: $("#messages"),
    chatList: $("#chatList"),
    input: $("#input"),
    sendBtn: $("#sendBtn"),
    attachBtn: $("#attachBtn"),
    fileInput: $("#fileInput"),
    pendingBar: $("#pendingBar"),
    composer: $("#composer"),
    composerHint: $("#composerHint"),
    newChatBtn: $("#newChatBtn"),
    settingsBtn: $("#settingsBtn"),
    settingsPanel: $("#settingsPanel"),
    closeSettings: $("#closeSettings"),
    temperature: $("#temperature"),
    temperatureOut: $("#temperatureOut"),
    maxTokens: $("#maxTokens"),
    seedInput: $("#seedInput"),
    aspectGrid: $("#aspectGrid"),
    dropOverlay: $("#dropOverlay"),
    lightbox: $("#lightbox"),
    lightboxImg: $("#lightboxImg"),
    lightboxDownload: $("#lightboxDownload"),
    lightboxClose: $("#lightboxClose"),
    toasts: $("#toasts"),
    engineCard: $("#engineCard"),
    engineOptions: $("#engineOptions"),
    engineModeLabel: $("#engineModeLabel"),
    tierSwitch: $("#tierSwitch"),
    imageTierSwitch: $("#imageTierSwitch"),
    videoDurationSwitch: $("#videoDurationSwitch"),
    clearHistoryBtn: $("#clearHistoryBtn"),
  };

  function icon(name, cls = "") {
    return `<svg class="${cls}" aria-hidden="true"><use href="#${ICONS[name] || name}"></use></svg>`;
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  function escapeAttr(value) {
    return escapeHtml(value).replace(/\n/g, " ");
  }

  function loadSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!raw) return structuredClone(DEFAULT_SETTINGS);
      const oldText = raw.text || {};
      const oldFlat = oldText.fast === undefined && oldText.temperature !== undefined;
      const fast = { ...DEFAULT_SETTINGS.text.fast, ...(oldFlat ? { temperature: oldText.temperature, maxTokens: oldText.maxTokens } : (oldText.fast || {})) };
      const quality = { ...DEFAULT_SETTINGS.text.quality, ...(oldText.quality || {}) };
      return {
        text: { tier: oldText.tier === "quality" ? "quality" : "fast", fast, quality },
        image: { ...DEFAULT_SETTINGS.image, ...(raw.image || {}) },
        video: { seconds: [5, 10, 15, 30].includes(Number(raw.video?.seconds)) ? Number(raw.video.seconds) : 5 },
      };
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  function currentTextParams() {
    return state.settings.text[state.settings.text.tier === "quality" ? "quality" : "fast"];
  }

  function tierMeta(tier) {
    return tier === "quality"
      ? { key: "quality", label: "Qwen3.8 · 27B", chip: "локально · умнее" }
      : { key: "fast", label: "Gemma 4 · 12B", chip: "локально" };
  }

  function renderEngineCard() {
    if (!els.engineCard || !els.engineOptions) return;
    const supported = state.mode === "text" || state.mode === "image";
    els.engineCard.hidden = !supported;
    if (!supported) return;
    const isImage = state.mode === "image";
    els.engineCard.classList.toggle("image-mode", isImage);
    els.engineModeLabel.textContent = isImage ? "Картинки" : "Текст";
    const selected = isImage
      ? (["max", "ultra", "editor"].includes(state.settings.image.engine) ? state.settings.image.engine : "turbo")
      : (state.settings.text.tier === "quality" ? "quality" : "fast");
    const health = state.health;
    const textTiers = health?.ollama?.tiers || {};
    const imageTiers = health?.comfyui?.tiers || {};
    const rows = isImage ? [
      {
        key: "turbo", name: "Qwen-Image Omni", badge: "Быстрее", accent: "",
        detail: "8 шагов · Turbo", stat: "~1 мин",
        available: health ? Boolean(health.comfyui?.installed && imageTiers.turbo) : true,
      },
      {
        key: "max", name: "Noct-Q V4", badge: "Максимум", accent: "warm",
        detail: "25 шагов · CFG 3", stat: "1.5–3 мин",
        available: health ? Boolean(health.comfyui?.installed && imageTiers.max) : true,
      },
      {
        key: "ultra", name: "Krea 2 Noct V4", badge: "Ультра", accent: "ultra",
        detail: "16 шагов · Hi-Res", stat: "2–3 мин",
        available: health ? Boolean(health.comfyui?.installed && imageTiers.ultra) : true,
      },
      {
        key: "editor", name: "Qwen Edit 2511", badge: "Редактор", accent: "editor",
        detail: "Rapid-AIO v23 · фото", stat: "~1.5 мин",
        available: health ? Boolean(health.comfyui?.installed && imageTiers.editor) : true,
      },
    ] : [
      {
        key: "fast", name: "Gemma 4 · 12B", badge: "Быстрее", accent: "",
        detail: "32K контекст", stat: "~32 ток/с",
        available: health ? Boolean(health.ollama?.running && health.ollama?.installed && textTiers.fast) : true,
      },
      {
        key: "quality", name: "Qwen3.8 · 27B", badge: "Умнее", accent: "warm",
        detail: "16K контекст", stat: "~4 ток/с",
        available: health ? Boolean(health.ollama?.running && health.ollama?.installed && textTiers.quality) : true,
      },
    ];
    els.engineOptions.innerHTML = rows.map((row) => {
      const active = row.key === selected;
      const unavailable = !row.available;
      const disabled = unavailable || state.busy;
      const sub = unavailable ? "не установлена" : `${active ? "выбрана" : "резерв"} · ${row.detail}`;
      const title = unavailable
        ? `${row.name} недоступна`
        : state.busy ? "Дождись окончания текущей генерации" : `${row.name}: переключить на режим «${row.badge}»`;
      return `<button class="engine-option ${active ? "active" : ""}" type="button" data-engine-tier="${row.key}" aria-pressed="${active ? "true" : "false"}" ${disabled ? "disabled" : ""} title="${escapeAttr(title)}">
        <span class="engine-dot" aria-hidden="true"></span>
        <span class="engine-main"><span class="engine-title-line"><span class="engine-name">${row.name}</span><span class="engine-tier ${row.accent}">${row.badge}</span></span><span class="engine-sub">${sub}</span></span>
        <span class="engine-stat">${unavailable ? "—" : row.stat}</span>
      </button>`;
    }).join("");
  }

  function saveSettings() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings));
  }

  function uid() {
    return (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`).replaceAll("-", "");
  }

  function fmtBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} Б`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} КБ`;
    return `${(n / 1024 / 1024).toFixed(1)} МБ`;
  }

  function extOf(name) {
    const parts = String(name || "").split(".");
    if (parts.length < 2) return "FILE";
    return parts.pop().slice(0, 4).toUpperCase() || "FILE";
  }

  function toast(text, type = "", ms = 3600) {
    const node = document.createElement("div");
    node.className = `toast ${type}`;
    node.textContent = text;
    els.toasts.appendChild(node);
    setTimeout(() => {
      node.classList.add("out");
      setTimeout(() => node.remove(), 280);
    }, ms);
  }

  async function api(path, options = {}) {
    const opts = { method: options.method || "GET", headers: { ...(options.headers || {}) } };
    if (options.body !== undefined) {
      if (options.body instanceof FormData) {
        opts.body = options.body;
      } else {
        opts.headers["Content-Type"] = "application/json";
        opts.body = JSON.stringify(options.body);
      }
    }
    const response = await fetch(path, opts);
    if (!response.ok) {
      let message = `Ошибка ${response.status}`;
      try {
        const data = await response.json();
        if (data.detail) message = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      } catch {
        try { message = (await response.text()) || message; } catch { /* ignore */ }
      }
      throw new Error(message);
    }
    return response.json();
  }

  // ───────────────────────────── Markdown ─────────────────────────────

  function inlineFormat(raw) {
    let s = escapeHtml(raw);
    const codes = [];
    s = s.replace(/`([^`\n]+)`/g, (_, code) => {
      codes.push(`<code>${code}</code>`);
      return `\u0000${codes.length - 1}\u0000`;
    });
    s = s.replace(/\*\*\*([^*\n]+)\*\*\*/g, "<strong><em>$1</em></strong>");
    s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/__([^_\n]+)__/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    s = s.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
    s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)]);
    return s;
  }

  function renderTextBlocks(text) {
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    let html = "";
    let paragraph = [];
    let i = 0;
    const flush = () => {
      if (!paragraph.length) return;
      html += `<p>${inlineFormat(paragraph.join("\n")).replace(/\n/g, "<br>")}</p>`;
      paragraph = [];
    };
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed) { flush(); i += 1; continue; }
      const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (heading) {
        flush();
        const level = heading[1].length;
        html += `<h${level}>${inlineFormat(heading[2])}</h${level}>`;
        i += 1; continue;
      }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) { flush(); html += "<hr>"; i += 1; continue; }
      if (/^\s*[-*+]\s+/.test(line)) {
        flush();
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(`<li>${inlineFormat(lines[i].replace(/^\s*[-*+]\s+/, ""))}</li>`);
          i += 1;
        }
        html += `<ul>${items.join("")}</ul>`; continue;
      }
      if (/^\s*\d+[.)]\s+/.test(line)) {
        flush();
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(`<li>${inlineFormat(lines[i].replace(/^\s*\d+[.)]\s+/, ""))}</li>`);
          i += 1;
        }
        html += `<ol>${items.join("")}</ol>`; continue;
      }
      if (/^\s*>\s?/.test(line)) {
        flush();
        const quote = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          quote.push(lines[i].replace(/^\s*>\s?/, ""));
          i += 1;
        }
        html += `<blockquote>${inlineFormat(quote.join("\n")).replace(/\n/g, "<br>")}</blockquote>`; continue;
      }
      paragraph.push(line);
      i += 1;
    }
    flush();
    return html;
  }

  function renderMarkdown(source) {
    const text = String(source ?? "").replace(/\r\n?/g, "\n");
    const parts = text.split("```");
    let html = "";
    parts.forEach((part, index) => {
      if (index % 2 === 0) {
        html += renderTextBlocks(part);
      } else {
        let lang = "код";
        let code = part;
        const nl = part.indexOf("\n");
        if (nl >= 0) {
          const first = part.slice(0, nl).trim();
          if (first && first.length <= 24 && !first.includes(" ")) { lang = first; code = part.slice(nl + 1); }
        }
        if (code.endsWith("\n")) code = code.slice(0, -1);
        html += `<div class="code-block"><div class="code-head"><span>${escapeHtml(lang)}</span><button class="code-copy" type="button" data-copy-code>${icon("copy")}Копировать</button></div><pre><code>${escapeHtml(code)}</code></pre></div>`;
      }
    });
    return html;
  }

  // ───────────────────────────── Chats / navigation ─────────────────────────────

  function activeKey(mode = state.mode) { return `local-studio-active-${mode}`; }

  function upsertChat(chat) {
    if (!chat) return;
    const index = state.chats.findIndex((c) => c.id === chat.id);
    if (index >= 0) state.chats[index] = { ...state.chats[index], ...chat }; else state.chats.unshift(chat);
    state.chats.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    renderChatList();
  }

  async function refreshChats() {
    try {
      const data = await api("/api/chats");
      state.chats = data.chats || [];
      renderChatList();
    } catch (error) {
      console.error(error);
    }
  }

  function chatModelLabel(c) {
    const isActiveDraft = c.id === state.chat?.id && !c.message_count;
    if (c.mode === "voice") return "Голос · Qwen3-TTS";
    if (c.mode === "music") return "Музыка · ACE-Step";
    if (c.mode === "video") return "Видео · локальная генерация";
    if (c.mode === "image") {
      const engine = c.last_engine || (isActiveDraft ? state.settings.image.engine : "turbo");
      if (engine === "editor") return "Картинки · Qwen Edit";
      if (engine === "ultra") return "Картинки · Krea Ultra";
      return engine === "max" ? "Картинки · Noct-Q V4" : "Картинки · Qwen Omni";
    }
    const tier = c.last_tier || (isActiveDraft ? state.settings.text.tier : "fast");
    return tier === "quality" ? "Текст · Qwen3.8 27B" : "Текст · Gemma 4 12B";
  }

  function renderChatList() {
    const visible = state.chats.filter((c) => c.message_count !== 0 || c.id === state.chat?.id);
    if (els.clearHistoryBtn) {
      els.clearHistoryBtn.disabled = state.busy || !state.chats.length;
      els.clearHistoryBtn.title = state.chats.length ? `Очистить всю историю (${state.chats.length})` : "История уже пуста";
    }
    if (!visible.length) {
      els.chatList.innerHTML = '<div class="chat-empty">Пока пусто. Начни первый разговор — он останется здесь.</div>';
      return;
    }
    els.chatList.innerHTML = visible.map((c) => {
      const active = c.id === state.chat?.id;
      const iconName = c.mode === "image" ? "image" : (c.mode === "voice" ? "mic" : c.mode === "music" ? "music" : c.mode === "video" ? "video" : "chat");
      const sub = escapeHtml(chatModelLabel(c));
      return `<div class="chat-item ${active ? "active" : ""}" data-chat-id="${escapeAttr(c.id)}" data-chat-mode="${escapeAttr(c.mode)}" role="button" tabindex="0">
        <span class="chat-icon">${icon(iconName)}</span>
        <span class="chat-info"><span class="chat-title">${escapeHtml(c.title)}</span><span class="chat-sub">${sub}</span></span>
        <button class="chat-delete" type="button" title="Удалить чат" aria-label="Удалить чат">${icon("trash")}</button>
      </div>`;
    }).join("");
    revealActiveChat();
  }

  // Прокручиваем только историю и только если активный чат вышел за её видимую область.
  // Сама колонка и карточка «Движки» при этом остаются на месте.
  function revealActiveChat() {
    const active = els.chatList.querySelector(".chat-item.active");
    if (!active || !els.chatList.clientHeight) return;
    const view = els.chatList.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    const insetTop = 4;
    const insetBottom = 10;
    if (item.top < view.top + insetTop) {
      els.chatList.scrollTop -= (view.top + insetTop - item.top);
    } else if (item.bottom > view.bottom - insetBottom) {
      els.chatList.scrollTop += item.bottom - (view.bottom - insetBottom);
    }
  }

  async function openChat(id, force = false) {
    if (state.busy && !force) { toast("Сначала дождись окончания текущей генерации"); return; }
    try {
      const data = await api(`/api/chats/${encodeURIComponent(id)}`);
      clearPending();
      state.chat = data.chat;
      state.messages = data.messages || [];
      state.mode = data.chat.mode;
      localStorage.setItem("local-studio-last-mode", state.mode);
      state.drafts[state.mode] = "";
      els.input.value = "";
      autoResize();
      updateSendButton();
      localStorage.setItem(activeKey(state.mode), data.chat.id);
      applyModeUI();
      renderChatList();
      renderMessages();
      scrollToBottom(true);
      closeSettingsPanel();
    } catch (error) { toast(error.message, "error"); }
  }

  async function deleteChat(id) {
    const chat = state.chats.find((c) => c.id === id);
    if (!window.confirm(`Удалить чат «${chat?.title || "без названия"}»? История сообщений исчезнет.`)) return;
    try {
      await api(`/api/chats/${encodeURIComponent(id)}`, { method: "DELETE" });
      state.chats = state.chats.filter((c) => c.id !== id);
      if (state.chat?.id === id) {
        localStorage.removeItem(activeKey(state.mode));
        state.chat = null;
        state.messages = [];
        renderMessages();
      }
      renderChatList();
      toast("Чат удалён");
    } catch (error) { toast(error.message, "error"); }
  }

  async function clearAllHistory() {
    if (state.busy) { toast("Сначала дождись окончания текущей генерации"); return; }
    const count = state.chats.length;
    if (!count) return;
    const ok = window.confirm(
      `Очистить ВСЮ историю — ${count} ${count === 1 ? "чат" : count < 5 ? "чата" : "чатов"}?\n\n` +
      "Будут безвозвратно удалены все сообщения, загруженные файлы, сгенерированные картинки, аудио и видео, а также история всех вкладок.\n\nЭто действие нельзя отменить."
    );
    if (!ok) return;
    try {
      const data = await api("/api/chats", { method: "DELETE" });
      clearPending();
      state.chats = [];
      state.chat = null;
      state.messages = [];
      localStorage.removeItem(activeKey("text"));
      localStorage.removeItem(activeKey("image"));
      renderChatList();
      renderMessages();
      updateSendButton();
      toast(`История полностью очищена: ${data.chats || 0} чатов, ${data.messages || 0} сообщений`);
    } catch (error) { toast(error.message, "error"); }
  }

  function newChat() {
    if (state.busy) { toast("Сначала дождись окончания текущей генерации"); return; }
    clearPending();
    state.chat = null;
    state.messages = [];
    state.drafts[state.mode] = "";
    els.input.value = "";
    localStorage.removeItem(activeKey(state.mode));
    autoResize();
    renderChatList();
    renderMessages();
    updateSendButton();
    els.input.focus();
  }

  async function loadActiveForMode(mode) {
    const id = localStorage.getItem(activeKey(mode));
    if (id && state.chats.some((c) => c.id === id && c.mode === mode)) {
      await openChat(id);
    } else {
      state.chat = null;
      state.messages = [];
      renderMessages();
    }
  }

  async function switchMode(mode) {
    if (state.mode === mode) return;
    if (state.busy) { toast("Дождись окончания генерации — потом переключим вкладку"); return; }
    state.drafts[state.mode] = els.input.value;
    clearPending();
    state.mode = mode;
    localStorage.setItem("local-studio-last-mode", mode);
    els.input.value = state.drafts[mode] || "";
    applyModeUI();
    autoResize();
    await loadActiveForMode(mode);
    renderChatList();
    updateSendButton();
    closeSettingsPanel();
  }

  function applyModeUI() {
    const mode = state.mode;
    const isMedia = ["voice", "music", "video"].includes(mode);
    document.body.classList.toggle("studio-image-mode", mode !== "text");
    $$(".mode-tab").forEach((tab) => {
      const active = tab.dataset.mode === mode;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
    });
    els.composer.classList.toggle("image-mode", mode === "image");
    els.sendBtn.classList.toggle("image-send", mode === "image");
    els.tierSwitch.hidden = mode !== "text";
    els.imageTierSwitch.hidden = mode !== "image";
    els.videoDurationSwitch.hidden = mode !== "video";
    els.settingsBtn.hidden = isMedia;
    els.attachBtn.hidden = isMedia;
    els.fileInput.accept = mode === "image" ? "image/png,image/jpeg,image/webp,image/bmp,image/gif,image/tiff" : "";
    els.fileInput.multiple = mode !== "image";
    if (mode === "image") {
      els.input.placeholder = state.settings.image.engine === "editor" ? "Прикрепи фото и напиши, что заменить или изменить…" : "Опиши картинку словами… или прикрепи фото для правки";
      els.composerHint.textContent = imageComposerHint();
    } else if (mode === "voice") {
      els.input.placeholder = "Напиши текст, который нужно озвучить…";
      els.composerHint.textContent = "Голос — Qwen3-TTS 1.7B VoiceDesign · русский и ещё 9 языков · локально на GPU в BF16. Можно начать с «Голос: тёплый, слегка игривый женский голос, живая разговорная интонация…», затем с новой строки — текст.";
    } else if (mode === "music") {
      els.input.placeholder = "Опиши стиль и жанр музыки…";
      els.composerHint.textContent = "Музыка — ACE-Step 1.5 XL SFT BF16 · 50 шагов, CFG 7 · локально. Первая строка или абзац — стиль, инструменты, настроение; после пустой строки — текст песни с пометками [Куплет], [Припев]. Русский вокал поддерживается; без текста — инструментал.";
    } else if (mode === "video") {
      els.input.placeholder = "Опиши видео: герой, действие, камера, свет…";
      els.composerHint.textContent = videoComposerHint();
    } else {
      els.input.placeholder = "Напиши сообщение… Можно прикрепить файл или вставить локальный путь";
      els.composerHint.innerHTML = "Enter — отправить · Shift+Enter — новая строка. Файлы: скрепка или перетаскивание; локальный путь — в кавычках, с @ или отдельной строкой.";
    }
    $$(".settings-group").forEach((group) => { group.hidden = group.dataset.for !== mode; });
    renderEngineCard();
    if (!state.messages.length) renderMessages();
  }

  function imageComposerHint() {
    const engine = state.settings.image.engine;
    if (engine === "editor") {
      return "Редактор — Qwen-Image-Edit 2511: прикрепи фото и напиши словами, что заменить, убрать или добавить. Он сохраняет сцену и меняет только запрошенное. Для рисования с нуля выбери «Быстрее», «Максимум» или «Ультра».";
    }
    if (engine === "ultra") {
      return "Ультра — Krea 2 Noct V4: рисует только с нуля и в повышенном разрешении. Прикрепи фото — студия сама переключит специализированный «Редактор» Qwen-Image-Edit.";
    }
    const target = engine === "max" ? "Noct-Q V4" : "Qwen-Image Omni";
    return `Обычный текст — Gemma 4 12B переведёт и обогатит запрос для ${target}. Скрепка или перетаскивание — картинка-референс для редактирования.`;
  }

  function videoComposerHint() {
    const seconds = Number(state.settings.video.seconds);
    const timing = { 5: "Первый ролик обычно около 11 минут.", 10: "Один проход H3 на 10 секунд: ориентир около получаса на RTX 3060.", 15: "Максимум одного прохода H3; на 3060 ориентир — около трёх четвертей часа.", 30: "Три связанных плана по ~10 секунд: каждый продолжает последний кадр предыдущего, затем плавная склейка. Реально на 3060 это около 1,5–2 часов." }[seconds] || "";
    return `Видео и звук — MiniMax H3 · 10Eros-Max · 1024×576, 24 fps, 8 шагов. ${timing} Опиши действие и движение камеры; для речи укажи язык, фразу в кавычках и голос. Не закрывай вкладку во время генерации.`;
  }

  // ───────────────────────────── Messages rendering ─────────────────────────────

  function userMessageHtml(m) {
    const atts = (m.attachments || []).map((a) => `<span class="bubble-att">${icon(a.kind === "image" ? "image" : "file")}<span>${escapeHtml(a.name)}${a.truncated ? " · показана часть" : ""}</span></span>`).join("");
    return `<div class="msg user" data-msg-id="${escapeAttr(m.id ?? "")}">
      ${atts ? `<div class="bubble-atts">${atts}</div>` : ""}
      <div class="user-bubble">${escapeHtml(m.content || "")}</div>
    </div>`;
  }

  function textAssistantHtml(m, index, canRegenerate) {
    const meta = m.meta || {};
    const isQuality = meta.tier === "quality" || String(meta.model || "").includes("qwen38");
    const author = meta.label || (isQuality ? "Qwen3.8 · 27B" : "Gemma 4 · 12B");
    const chip = isQuality ? "локально · умнее" : "локально";
    let info = "";
    if (meta.tokens_per_sec) info += ` · ${meta.tokens_per_sec} ток/с`;
    if (meta.stopped) info += " · остановлено";
    if (meta.error) info += " · оборвано";
    const actions = `<div class="msg-actions">
      <button class="action-btn" type="button" data-action="copy" data-index="${index}">${icon("copy")}Копировать</button>
      ${canRegenerate ? `<button class="action-btn" type="button" data-action="regenerate" data-index="${index}">${icon("refresh")}Ещё вариант</button>` : ""}
      ${info ? `<span class="msg-meta">${escapeHtml(info.replace(/^ · /, ""))}</span>` : ""}
    </div>`;
    return `<div class="msg assistant ${isQuality ? "quality" : ""}" data-msg-id="${escapeAttr(m.id)}">
      <div class="msg-avatar">${icon("spark")}</div>
      <div class="msg-body">
        <div class="msg-author">${escapeHtml(author)} <span class="local-chip">${chip}</span></div>
        <div class="markdown">${renderMarkdown(m.content || "")}</div>
        ${meta.error ? `<div class="error-bubble">${escapeHtml(meta.error)}</div>` : ""}
        ${actions}
      </div>
    </div>`;
  }

  function imageAssistantHtml(m) {
    const meta = m.meta || {};
    const isMax = meta.engine === "max";
    const isUltra = meta.engine === "ultra";
    const isEditor = meta.engine === "editor";
    const author = meta.label || (isEditor ? "Qwen-Image-Edit · редактор" : isUltra ? "Krea 2 Noct V4" : isMax ? "Noct-Q V4" : "Qwen-Image 2.1");
    const chip = `локально${meta.edited ? " · редактирование" : ""}${isEditor ? "" : isUltra ? " · ультра" : isMax ? " · максимум" : ""}`;
    const url = meta.image_url || "";
    const filename = meta.filename || "image.png";
    const wall = typeof meta.wall_sec === "number" ? `${Math.round(meta.wall_sec)} с` : "";
    const promptUsed = meta.prompt_used || meta.user_prompt || "";
    const targetModel = isEditor ? "Qwen-Image-Edit 2511" : isUltra ? "Krea 2 Noct V4" : isMax ? "Noct-Q V4" : "Qwen-Image Omni";
    const details = promptUsed ? `<details class="prompt-details"><summary>Промпт для ${targetModel}${meta.translated ? " · переведён Gemma 4 12B" : ""}</summary><div class="prompt-details-body">${escapeHtml(promptUsed)}</div></details>` : "";
    return `<div class="msg assistant image-assistant ${isEditor ? "editor-mode" : isUltra ? "ultra-mode" : isMax ? "max-mode" : ""}" data-msg-id="${escapeAttr(m.id)}">
      <div class="msg-avatar">${icon("image")}</div>
      <div class="msg-body">
        <div class="msg-author">${escapeHtml(author)} <span class="local-chip">${chip}</span></div>
        <div class="image-card">
          <div class="image-frame"><img src="${escapeAttr(url)}" width="${Number(meta.width) || 1024}" height="${Number(meta.height) || 1024}" alt="${escapeAttr(String(meta.user_prompt || "Сгенерированная картинка").slice(0, 180))}" loading="lazy" data-lightbox data-full="${escapeAttr(url)}" data-download="${escapeAttr(filename)}"></div>
          <div class="image-footer">
            <div class="image-meta"><span><b>${Number(meta.width) || ""} × ${Number(meta.height) || ""}</b></span>${meta.seed !== undefined && meta.seed !== null ? `<span>seed <b>${escapeHtml(meta.seed)}</b></span>` : ""}${meta.steps ? `<span><b>${meta.steps} шагов</b>${meta.cfg !== undefined && meta.cfg !== null ? ` · CFG ${meta.cfg}` : ""}</span>` : ""}${wall ? `<span><b>${wall}</b></span>` : ""}</div>
            <div class="image-actions">
              <button class="pill-btn" type="button" data-action="reuse-image-prompt" data-index="${m._index}">${icon("wand")}Повторить</button>
              <a class="pill-btn primary" href="${escapeAttr(url)}" download="${escapeAttr(filename)}">${icon("download")}Скачать</a>
            </div>
          </div>
          ${details}
        </div>
      </div>
    </div>`;
  }

  function emptyStateHtml() {
    if (["voice", "music", "video"].includes(state.mode)) {
      const e = {
        voice: { icon: "mic", title: "Озвучь что угодно", sub: "Qwen3-TTS 1.7B VoiceDesign · тёплый живой голос, русский язык, эмоции и манера речи. Опиши голос и напиши текст — аудио останется здесь." },
        music: { icon: "music", title: "Придумай песню или трек", sub: "ACE-Step 1.5 XL SFT BF16 · полноценная модель качества, 50 шагов, CFG 7. Стиль и инструменты — первый абзац, после пустой строки — слова песни с [Куплет] и [Припев]. Русский вокал проверен." },
        video: { icon: "video", title: "Оживи кадр — со звуком", sub: "MiniMax H3 · 10Eros-Max Turbo Hybrid Beta5 · текст → видео и синхронный звук. До 15 секунд при 24 fps, речь, эмоции и естественные движения. Полностью локально; генерация долгая." },
      }[state.mode];
      return `<div class="empty-state"><div class="orb image-orb">${icon(e.icon)}</div><h1 class="empty-title">${e.title}</h1><p class="empty-sub">${e.sub}</p></div>`;
    }
    if (state.mode === "image") {
      const engine = state.settings.image.engine;
      const isMax = engine === "max";
      const isUltra = engine === "ultra";
      const isEditor = engine === "editor";
      const hero = isEditor
        ? '<span class="editor-text">Qwen-Image-Edit 2511 Uncensored Rapid-AIO NSFW v23</span> · специализированный редактор фотографий. Прикрепи снимок скрепкой или перетащи его сюда, затем напиши, что изменить: «замени кота на человека», «убери лишний предмет», «добавь…». Редактор старается сохранить фон, ракурс, свет и всё, что не просили менять. Рисовать с нуля он не умеет — для этого есть «Быстрее», «Максимум» и «Ультра».'
        : isUltra
        ? '<span class="ultra-text">Krea 2 Noct V4 Uncensored Realism</span> · 16 шагов · CFG 1 · высокое разрешение 1536–2048 px. Живой фотореализм, естественный свет и детализация; генерация дольше обычной. Можно писать по-русски. Ультра рисует только с нуля — прикрепи фото, и студия сама включит специализированный «Редактор».'
        : isMax
        ? '<span class="warm-text">Noct-Q V4 Uncensored Realism</span> · 25 шагов · CFG 3. Фотореализм и максимум качества, генерация дольше. Можно писать по-русски. Прикрепи картинку — и она станет референсом для правки.'
        : '<span class="warm-text">Qwen-Image 2.1 Uncensored</span> · 8 шагов · Turbo. Можно писать по-русски. Прикрепи картинку — и она станет референсом для правки.';
      return `<div class="empty-state">
        <div class="orb image-orb">${icon("image")}</div>
        <h1 class="empty-title">${isEditor ? "Прикрепи фото — Редактор изменит" : `Опиши словами — ${isUltra ? "Krea Ultra" : isMax ? "Noct-Q" : "Qwen"} нарисует`}</h1>
        <p class="empty-sub">${hero}</p>
        ${isEditor ? "" : `<div class="suggestions image-suggestions">
          <button class="suggestion" type="button" data-suggest="Рыжий кот-инженер в круглых синих очках сидит за деревянным верстаком с ноутбуком в уютной мастерской, тёплый свет лампы, фотореалистично"><span class="suggestion-icon">${icon("wand")}</span><span>Рыжий кот-инженер в синих очках за ноутбуком<small>Фотореализм · 1024 × 1024</small></span></button>
          <button class="suggestion" type="button" data-suggest="Уютная книжная лавка внутри старого маяка в штормовую ночь, золотые лампы, дождь стекает по высоким окнам, пушистый кот спит на стопке книг, кинематографичный свет"><span class="suggestion-icon">${icon("image")}</span><span>Книжная лавка внутри старого маяка<small>Атмосфера · портрет</small></span></button>
          <button class="suggestion" type="button" data-suggest="Портрет вымышленной взрослой женщины-путешественницы во времени в неоновом киберпанк-городе под дождём, короткая кожаная куртка, решительный взгляд, кинематографичный кадр, высокая детализация"><span class="suggestion-icon">${icon("spark")}</span><span>Вымышленная путешественница во времени<small>Кинематографичный портрет</small></span></button>
        </div>`}
      </div>`;
    }
    const isQuality = state.settings.text.tier === "quality";
    const textHero = isQuality
      ? '<span class="accent-text">Qwen3.8 · 27B Uncensored Aggressive</span> работает прямо на твоём компьютере. Отвечает не спеша, зато глубже. Пиши как обычно — или прикрепи документ, картинку, код.'
      : '<span class="accent-text">Gemma 4 · 12B Uncensored</span> работает прямо на твоём компьютере. Пиши как обычно — или прикрепи документ, картинку, код.';
    return `<div class="empty-state">
      <div class="orb">${icon("spark")}</div>
      <h1 class="empty-title">Чем займёмся?</h1>
      <p class="empty-sub">${textHero}</p>
      <div class="suggestions">
        <button class="suggestion" type="button" data-suggest="Придумай атмосферный рассказ о смотрителе заброшенной обсерватории, который однажды ночью услышал ответ на свой сигнал. Начни сразу с текста."><span class="suggestion-icon">${icon("spark")}</span><span>Атмосферный рассказ<small>Творчество без цензуры</small></span></button>
        <button class="suggestion" type="button" data-suggest="Прикрепи документ и попроси кратко пересказать главную мысль."><span class="suggestion-icon">${icon("file")}</span><span>Разобрать документ<small>PDF, DOCX, XLSX, TXT и другие</small></span></button>
        <button class="suggestion" type="button" data-suggest="Что изображено на этой картинке? Опиши подробно и заметь необычные детали."><span class="suggestion-icon">${icon("image")}</span><span>Обсудить картинку<small>Модель умеет смотреть изображения</small></span></button>
      </div>
    </div>`;
  }

  function mediaAssistantHtml(m) {
    const meta = m.meta || {};
    const kind = m.kind || meta.media_kind || "voice";
    const legacyWan = kind === "video" && (String(meta.model || "").toLowerCase().includes("wan") || meta.audio !== true);
    const legacyMusic = kind === "music" && meta.model && !String(meta.model).includes("XL");
    const cfg = {
      voice: { icon: "mic", author: "Qwen3-TTS · голос", chip: "локально · речь", model: meta.model || "Qwen3-TTS 1.7B VoiceDesign" },
      music: legacyMusic
        ? { icon: "music", author: "ACE-Step 1.5 Turbo · черновик", chip: "локально · турбо", model: meta.model }
        : { icon: "music", author: "ACE-Step 1.5 XL · музыка", chip: "локально · качество", model: meta.model || "ACE-Step 1.5 XL SFT · BF16 · 50 шагов" },
      video: legacyWan
        ? { icon: "video", author: "Wan 2.2 · черновик", chip: "локально · без звука", model: meta.model || "Wan 2.2 Rapid Mega AIO" }
        : { icon: "video", author: "MiniMax H3 · видео", chip: "локально · видео + звук", model: meta.model || "10Eros-Max Turbo Hybrid Beta5 · MiniMax H3" },
    }[kind] || { icon: "music", author: "Медиа", chip: "локально", model: "" };
    const url = meta.media_url || "";
    const filename = meta.filename || "media";
    let player = "";
    let facts = [];
    if (kind === "video") {
      player = `<video class="generated-video" controls playsinline preload="metadata" src="${escapeAttr(url)}"></video>`;
      facts = [meta.width && meta.height ? `${meta.width} × ${meta.height}` : "", meta.seconds ? `${Number(meta.seconds).toFixed(2)} с` : "", meta.fps ? `${meta.fps} fps` : "", meta.audio ? "стерео со звуком" : "без звука", meta.mode === "long" && Array.isArray(meta.segments) ? `${meta.segments.length} плана · плавная склейка` : "", meta.steps ? `${meta.steps} шагов` : "", meta.seed != null ? `seed ${meta.seed}` : ""];
    } else {
      player = `<div class="audio-shell ${kind === "music" ? "music-shell" : ""}">${icon(cfg.icon)}<audio controls preload="metadata" src="${escapeAttr(url)}"></audio></div>`;
      facts = [meta.duration_sec ? `${Number(meta.duration_sec).toFixed(1)} с` : "", meta.bpm ? `${meta.bpm} BPM` : "", meta.sample_rate ? `${meta.sample_rate} Гц` : "", meta.seed != null ? `seed ${meta.seed}` : ""];
    }
    const wall = typeof meta.wall_sec === "number" ? `${Math.round(meta.wall_sec)} с` : "";
    return `<div class="msg assistant media-assistant ${kind}-assistant" data-msg-id="${escapeAttr(m.id)}">
      <div class="msg-avatar">${icon(cfg.icon)}</div>
      <div class="msg-body">
        <div class="msg-author">${escapeHtml(cfg.author)} <span class="local-chip">${cfg.chip}</span></div>
        <div class="media-card">${player}
          <div class="media-facts"><span>${escapeHtml(facts.filter(Boolean).join(" · "))}</span><a class="pill-btn primary" href="${escapeAttr(url)}" download="${escapeAttr(filename)}">${icon("download")}Скачать</a></div>
          <div class="media-model">${escapeHtml(cfg.model)}${wall ? ` · ${wall}` : ""}</div>
        </div>
      </div>
    </div>`;
  }

  function renderMessages() {
    if (!state.messages.length) {
      els.messages.innerHTML = emptyStateHtml();
      return;
    }
    const lastIndex = state.messages.length - 1;
    const last = state.messages[lastIndex];
    els.messages.innerHTML = state.messages.map((m, index) => {
      if (m.role === "user") return userMessageHtml(m);
      if (m.kind === "image") { m._index = index; return imageAssistantHtml(m); }
      if (["voice", "music", "video"].includes(m.kind)) return mediaAssistantHtml(m);
      const canRegenerate = index === lastIndex && last.role === "assistant" && last.kind === "text" && state.mode === "text";
      return textAssistantHtml(m, index, canRegenerate);
    }).join("");
  }

  function scrollToBottom(force = false) {
    requestAnimationFrame(() => {
      if (force) { els.messages.scrollTop = els.messages.scrollHeight; return; }
      const distance = els.messages.scrollHeight - els.messages.scrollTop - els.messages.clientHeight;
      if (distance < 150) els.messages.scrollTop = els.messages.scrollHeight;
    });
  }

  // ───────────────────────────── Attachments ─────────────────────────────

  function clearPending() {
    state.pending.forEach((p) => { if (p.previewUrl) URL.revokeObjectURL(p.previewUrl); });
    state.pending = [];
    renderPending();
  }

  function renderPending() {
    if (!state.pending.length) {
      els.pendingBar.hidden = true;
      els.pendingBar.innerHTML = "";
      updateSendButton();
      return;
    }
    els.pendingBar.hidden = false;
    els.pendingBar.innerHTML = state.pending.map((p) => {
      const thumb = p.previewUrl ? `<img class="pending-thumb" src="${escapeAttr(p.previewUrl)}" alt="">` : `<span class="pending-thumb">${p.uploading ? icon("refresh") : escapeHtml(extOf(p.name))}</span>`;
      const status = p.uploading ? "загружаю…" : p.failed ? (p.error || "ошибка") : fmtBytes(p.size);
      return `<div class="pending-chip ${p.uploading ? "uploading" : ""} ${p.failed ? "failed" : ""}" data-pending-key="${escapeAttr(p.key)}">
        ${thumb}<span class="pending-info"><span class="pending-name">${escapeHtml(p.name)}</span><span class="pending-size">${escapeHtml(status)}</span></span>
        <button class="pending-remove" type="button" title="Убрать" aria-label="Убрать вложение" data-remove-pending="${escapeAttr(p.key)}">${icon("x")}</button>
      </div>`;
    }).join("");
    updateSendButton();
  }

  function removePending(key) {
    const item = state.pending.find((p) => p.key === key);
    if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
    state.pending = state.pending.filter((p) => p.key !== key);
    renderPending();
  }

  async function uploadOne(file) {
    const pending = {
      key: uid(), name: file.name || "файл", size: file.size || 0, uploading: true, failed: false,
      token: null, kind: null, error: "", previewUrl: IMAGE_EXTS.has(extOf(file.name).toLowerCase()) ? URL.createObjectURL(file) : null,
    };
    state.pending.push(pending);
    renderPending();
    try {
      const form = new FormData();
      form.append("file", file, file.name || "file");
      const data = await api("/api/uploads", { method: "POST", body: form });
      pending.token = data.id; pending.kind = data.kind; pending.name = data.name; pending.size = data.size;
      pending.uploading = false;
    } catch (error) {
      pending.uploading = false; pending.failed = true; pending.error = error.message;
      toast(`Не удалось прикрепить ${file.name}: ${error.message}`, "error", 5000);
    }
    renderPending();
  }

  async function handleFiles(fileList) {
    let files = Array.from(fileList || []);
    if (!files.length) return;
    if (state.mode === "image") {
      files = files.filter((f) => IMAGE_EXTS.has(extOf(f.name).toLowerCase()));
      if (!files.length) { toast("Для редактирования нужна картинка: PNG, JPG, WebP, BMP или GIF", "error"); return; }
      const editorReady = state.health?.comfyui?.installed !== false && state.health?.comfyui?.tiers?.editor !== false;
      if (editorReady && state.settings.image.engine !== "editor") {
        state.settings.image.engine = "editor";
        saveSettings();
        syncSettingsUI();
        toast("Фото прикреплено — включил специализированный «Редактор» Qwen-Image-Edit.");
      }
      if (state.pending.length) clearPending();
      await uploadOne(files[0]);
      return;
    }
    if (state.pending.length + files.length > 10) { toast("Максимум 10 вложений в одном сообщении", "error"); files = files.slice(0, Math.max(0, 10 - state.pending.length)); }
    for (const file of files) await uploadOne(file);
  }

  function pendingReadyTokens() {
    return state.pending.filter((p) => p.token && !p.uploading && !p.failed).map((p) => p.token);
  }

  function pendingPublic() {
    return state.pending.filter((p) => p.token && !p.uploading && !p.failed).map((p) => ({ id: p.token, name: p.name, kind: p.kind, size: p.size, ext: extOf(p.name).toLowerCase(), truncated: false }));
  }

  // ───────────────────────────── Composer state ─────────────────────────────

  function autoResize() {
    els.input.style.height = "auto";
    els.input.style.height = `${Math.min(els.input.scrollHeight, 190)}px`;
  }

  function updateSendButton() {
    if (state.busy && state.busyMode === "text") {
      els.sendBtn.disabled = false;
      els.sendBtn.className = "send-btn stop-btn";
      els.sendBtn.innerHTML = icon("stop");
      els.sendBtn.setAttribute("aria-label", "Остановить генерацию");
      els.sendBtn.title = "Остановить";
      return;
    }
    els.sendBtn.className = `send-btn ${state.mode === "image" ? "image-send" : ""}`;
    els.sendBtn.innerHTML = icon("arrow");
    els.sendBtn.setAttribute("aria-label", state.mode === "image" ? (state.settings.image.engine === "editor" ? "Редактировать фото" : "Сгенерировать картинку") : "Отправить");
    els.sendBtn.title = "";
    const uploading = state.pending.some((p) => p.uploading);
    els.sendBtn.disabled = state.busy || !els.input.value.trim() || uploading;
  }

  function setBusy(busy, mode = null) {
    state.busy = busy;
    state.busyMode = busy ? mode : null;
    els.attachBtn.disabled = busy;
    els.newChatBtn.disabled = busy;
    if (els.clearHistoryBtn) els.clearHistoryBtn.disabled = busy || !state.chats.length;
    if (!busy) state.abort = null;
    updateSendButton();
    renderEngineCard();
  }

  // ───────────────────────────── SSE reader ─────────────────────────────

  async function readSSE(response, onEvent) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary;
      while ((boundary = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const dataLines = frame.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart());
        if (!dataLines.length) continue;
        try { onEvent(JSON.parse(dataLines.join("\n"))); } catch (error) { console.warn("bad SSE", frame, error); }
      }
    }
  }

  function liveAssistantShell(tier = "fast") {
    const t = tierMeta(tier);
    return `<div class="msg assistant ${t.key === "quality" ? "quality" : ""}" data-streaming="1">
      <div class="msg-avatar">${icon("spark")}</div>
      <div class="msg-body"><div class="msg-author">${t.label} <span class="local-chip">${t.chip}</span></div>
      <div class="markdown"><span class="typing-cursor"></span></div></div>
    </div>`;
  }

  // ───────────────────────────── Send text ─────────────────────────────

  async function sendText() {
    if (state.busy && state.busyMode === "text") { stopStreaming(); return; }
    if (state.busy) return;
    const prompt = els.input.value.trim();
    if (!prompt) return;
    if (state.pending.some((p) => p.uploading)) { toast("Дождись окончания загрузки вложений"); return; }
    const tokens = pendingReadyTokens();
    const attachmentsForUi = pendingPublic();
    const draftBefore = els.input.value;
    const pendingBefore = [...state.pending];
    const tier = state.settings.text.tier === "quality" ? "quality" : "fast";
    const params = currentTextParams();
    try {
      if (!state.chat) {
        const data = await api("/api/chats", { method: "POST", body: { mode: "text" } });
        state.chat = data.chat;
        state.messages = [];
        upsertChat({ ...data.chat, message_count: 0 });
        localStorage.setItem(activeKey("text"), state.chat.id);
      }
    } catch (error) { toast(error.message, "error"); return; }

    const optimistic = { id: "tmp-user", role: "user", kind: "text", content: prompt, attachments: attachmentsForUi };
    state.messages.push(optimistic);
    els.input.value = "";
    state.pending = [];
    autoResize();
    renderPending();
    renderMessages();
    els.messages.insertAdjacentHTML("beforeend", liveAssistantShell(tier));
    scrollToBottom(true);
    const live = $("[data-streaming]");
    const liveMd = $(".markdown", live);
    let accumulated = "";
    const controller = new AbortController();
    state.abort = controller;
    setBusy(true, "text");
    let streamError = null;
    let gotDone = false;
    try {
      const opts = {
        temperature: Number(params.temperature), max_tokens: Number(params.maxTokens), tier,
      };
      const response = await fetch(`/api/chats/${encodeURIComponent(state.chat.id)}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt, attachment_ids: tokens, ...opts }), signal: controller.signal,
      });
      if (!response.ok) {
        let msg = `Ошибка ${response.status}`;
        try { const data = await response.json(); msg = data.detail || msg; } catch { /* ignore */ }
        throw new Error(msg);
      }
      await readSSE(response, (event) => {
        if (event.type === "status") {
          liveMd.innerHTML = `<span class="thinking-hint">${escapeHtml(event.text || "Модель думает…")}</span>`;
          scrollToBottom(false);
        } else if (event.type === "token") {
          accumulated += event.delta || "";
          liveMd.innerHTML = renderMarkdown(accumulated) + '<span class="typing-cursor"></span>';
          scrollToBottom(false);
        } else if (event.type === "user") {
          state.messages[state.messages.length - 1] = event.message;
          if (event.chat) { state.chat = event.chat; upsertChat(event.chat); }
        } else if (event.type === "done") {
          gotDone = true;
          if (event.message) state.messages.push(event.message);
          if (event.chat) { state.chat = event.chat; upsertChat(event.chat); }
          if (event.warning) toast(event.warning, "error", 5000);
        } else if (event.type === "error") {
          streamError = event.message || "Неизвестная ошибка";
        }
      });
      if (streamError) throw new Error(streamError);
      if (!gotDone) throw new Error("Поток завершился без ответа");
      renderMessages();
      scrollToBottom(true);
      refreshChats();
    } catch (error) {
      if (error.name === "AbortError") {
        toast("Генерация остановлена");
        await new Promise((resolve) => setTimeout(resolve, 350));
        if (state.chat) { try { await openChat(state.chat.id, true); } catch { /* ignore */ } }
      } else {
        // Если запрос не был принят сервером, возвращаем текст и вложения в поле ввода.
        if (state.messages[state.messages.length - 1]?.id === "tmp-user") {
          state.messages.pop();
          if (!els.input.value.trim()) { els.input.value = draftBefore; state.pending = pendingBefore; }
          autoResize(); renderPending(); renderMessages();
        }
        toast(error.message || String(error), "error", 6500);
        if (state.chat) {
          try {
            const fresh = await api(`/api/chats/${encodeURIComponent(state.chat.id)}`);
            state.chat = fresh.chat; state.messages = fresh.messages || [];
            upsertChat(fresh.chat); renderMessages(); scrollToBottom(true);
          } catch { /* ignore */ }
        }
      }
    } finally {
      setBusy(false);
      updateSendButton();
      els.input.focus();
    }
  }

  function stopStreaming() {
    if (state.abort) state.abort.abort();
  }

  async function regenerateText(index) {
    if (state.busy || !state.chat) return;
    const msg = state.messages[index];
    if (!msg || msg.role !== "assistant" || msg.kind !== "text") return;
    const tier = state.settings.text.tier === "quality" ? "quality" : "fast";
    const params = currentTextParams();
    const wrapper = $(`.msg.assistant[data-msg-id="${CSS.escape(String(msg.id))}"]`);
    if (wrapper) wrapper.outerHTML = liveAssistantShell(tier);
    else { els.messages.insertAdjacentHTML("beforeend", liveAssistantShell(tier)); }
    const liveMd = $("[data-streaming] .markdown");
    let accumulated = "";
    const controller = new AbortController();
    state.abort = controller;
    setBusy(true, "text");
    let gotDone = false;
    try {
      const response = await fetch(`/api/chats/${encodeURIComponent(state.chat.id)}/regenerate`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ temperature: Number(params.temperature), max_tokens: Number(params.maxTokens), tier }),
        signal: controller.signal,
      });
      if (!response.ok) {
        let m = `Ошибка ${response.status}`; try { m = (await response.json()).detail || m; } catch { /* ignore */ }
        throw new Error(m);
      }
      let streamError = null;
      let newMessage = null;
      await readSSE(response, (event) => {
        if (event.type === "status") {
          liveMd.innerHTML = `<span class="thinking-hint">${escapeHtml(event.text || "Модель думает…")}</span>`;
          scrollToBottom(false);
        } else if (event.type === "token") {
          accumulated += event.delta || "";
          liveMd.innerHTML = renderMarkdown(accumulated) + '<span class="typing-cursor"></span>';
          scrollToBottom(false);
        } else if (event.type === "done") {
          gotDone = true; newMessage = event.message; if (event.chat) upsertChat(event.chat);
          if (event.warning) toast(event.warning, "error", 5000);
        } else if (event.type === "error") streamError = event.message || "Ошибка";
      });
      if (streamError) throw new Error(streamError);
      if (!gotDone || !newMessage) throw new Error("Поток завершился без ответа");
      state.messages[index] = newMessage;
      renderMessages(); scrollToBottom(true); refreshChats();
    } catch (error) {
      if (error.name === "AbortError") { toast("Генерация остановлена"); await new Promise((r) => setTimeout(r, 350)); }
      else toast(error.message || String(error), "error", 6500);
      try { await openChat(state.chat.id, true); } catch { /* ignore */ }
    } finally { setBusy(false); updateSendButton(); }
  }

  // ───────────────────────────── Image generation ─────────────────────────────

  function progressShell(width, height, engine = "turbo") {
    const ratio = Math.max(0.58, Math.min(1.65, width / height));
    const isMax = engine === "max";
    const isUltra = engine === "ultra";
    const isEditor = engine === "editor";
    const author = isEditor ? "Qwen-Image-Edit · редактор" : isUltra ? "Krea 2 Noct V4" : isMax ? "Noct-Q V4" : "Qwen-Image 2.1";
    const chip = isEditor ? "локально · редактирование" : isUltra ? "локально · ультра" : isMax ? "локально · максимум" : "локально · генерация";
    const sub = isEditor ? "Rapid-AIO NSFW v23 · 8 шагов · CFG 1 · правка по фото" : isUltra ? "16 шагов · CFG 1 · Hi-Res 1536–2048 px · обычно 2–4 минуты" : isMax ? "25 шагов · CFG 3 · это может занять несколько минут" : "обычно 50–70 секунд";
    return `<div class="msg assistant image-assistant ${isEditor ? "editor-mode" : isUltra ? "ultra-mode" : isMax ? "max-mode" : ""}" data-image-progress="1">
      <div class="msg-avatar">${icon("image")}</div>
      <div class="msg-body"><div class="msg-author">${author} <span class="local-chip">${chip}</span></div>
        <div class="image-progress ${isEditor ? "editor-mode" : isUltra ? "ultra-mode" : isMax ? "max-mode" : ""}" style="max-width:${Math.round(500 * ratio)}px">
          <div class="progress-orb">${icon("wand")}</div>
          <div class="progress-text" data-progress-text>Готовлю модель и перевожу запрос<span class="progress-dots"></span></div>
          <div class="progress-sub"><span data-progress-elapsed>0 с</span> · ${sub}</div>
        </div>
      </div>
    </div>`;
  }

  async function sendImage() {
    if (state.busy) return;
    const prompt = els.input.value.trim();
    if (!prompt) return;
    if (state.pending.some((p) => p.uploading)) { toast("Дождись окончания загрузки картинки"); return; }
    const tokens = pendingReadyTokens();
    const attachmentsForUi = pendingPublic();
    const draftBefore = els.input.value;
    const pendingBefore = [...state.pending];
    const settings = state.settings.image;
    const engine = ["max", "ultra", "editor"].includes(settings.engine) ? settings.engine : "turbo";
    if (engine === "ultra" && tokens.length) {
      toast("Ультра Krea рисует только с нуля. Для правки по фото выбери «Редактор».");
      return;
    }
    if (engine === "editor" && !tokens.length) {
      toast("Редактору нужно фото: прикрепи снимок скрепкой или перетащи в окно и опиши, что изменить.");
      return;
    }
    try {
      if (!state.chat) {
        const data = await api("/api/chats", { method: "POST", body: { mode: "image" } });
        state.chat = data.chat; state.messages = [];
        upsertChat({ ...data.chat, message_count: 0 });
        localStorage.setItem(activeKey("image"), state.chat.id);
      }
    } catch (error) { toast(error.message, "error"); return; }
    const optimistic = { id: "tmp-user", role: "user", kind: "text", content: prompt, attachments: attachmentsForUi };
    state.messages.push(optimistic);
    els.input.value = "";
    state.pending = [];
    autoResize();
    renderPending();
    renderMessages();
    els.messages.insertAdjacentHTML("beforeend", progressShell(Number(settings.width), Number(settings.height), engine));
    scrollToBottom(true);
    setBusy(true, "image");
    const started = Date.now();
    const progressNode = $("[data-image-progress]");
    const elapsedEl = $("[data-progress-elapsed]", progressNode);
    const textEl = $("[data-progress-text]", progressNode);
    state.progressTimer = setInterval(() => {
      const sec = Math.floor((Date.now() - started) / 1000);
      if (elapsedEl) elapsedEl.textContent = `${sec} с`;
      if (textEl) {
        if (engine === "editor") {
          if (sec < 8) textEl.innerHTML = 'Готовлю редактор и изучаю фотографию<span class="progress-dots"></span>';
          else if (sec < 40) textEl.innerHTML = 'Qwen-Image-Edit загружает модель и разбирает сцену<span class="progress-dots"></span>';
          else if (sec < 140) textEl.innerHTML = 'Редактор перестраивает фотографию по инструкции<span class="progress-dots"></span>';
          else textEl.innerHTML = 'Редактирование продолжается — можно не закрывать вкладку<span class="progress-dots"></span>';
        } else if (engine === "ultra") {
          if (sec < 8) textEl.innerHTML = 'Готовлю модель и перевожу запрос<span class="progress-dots"></span>';
          else if (sec < 35) textEl.innerHTML = 'Krea 2 Noct V4 загружает веса и готовит холст высокого разрешения<span class="progress-dots"></span>';
          else if (sec < 100) textEl.innerHTML = 'Krea 2 Noct V4 прорисовывает детали, 16 шагов · CFG 1<span class="progress-dots"></span>';
          else textEl.innerHTML = 'Ультра-детализация продолжается — можно не закрывать вкладку<span class="progress-dots"></span>';
        } else if (engine === "max") {
          if (sec < 8) textEl.innerHTML = 'Готовлю модель и перевожу запрос<span class="progress-dots"></span>';
          else if (sec < 26) textEl.innerHTML = 'Noct-Q V4 загружает веса и готовит реалистичный холст<span class="progress-dots"></span>';
          else if (sec < 80) textEl.innerHTML = 'Noct-Q V4 прорисовывает детали, 25 шагов с CFG 3<span class="progress-dots"></span>';
          else textEl.innerHTML = 'Финальная детализация, генерация всё ещё идёт — можно не закрывать вкладку<span class="progress-dots"></span>';
        } else {
          if (sec < 8) textEl.innerHTML = 'Готовлю модель и перевожу запрос<span class="progress-dots"></span>';
          else if (sec < 22) textEl.innerHTML = 'Qwen загружает веса и готовит холст<span class="progress-dots"></span>';
          else textEl.innerHTML = 'Qwen рисует детали<span class="progress-dots"></span>';
        }
      }
    }, 1000);
    try {
      const seedRaw = String(settings.seed ?? "").trim();
      const body = {
        prompt, attachment_ids: tokens, width: Number(settings.width), height: Number(settings.height),
        seed: seedRaw === "" ? null : Number(seedRaw), engine,
      };
      const data = await api(`/api/chats/${encodeURIComponent(state.chat.id)}/images`, { method: "POST", body });
      state.messages.pop();
      state.messages.push(data.user, data.message);
      if (data.chat) { state.chat = data.chat; upsertChat(data.chat); }
      clearInterval(state.progressTimer); state.progressTimer = null;
      renderMessages(); scrollToBottom(true);
      if (data.warning) toast(data.warning, "", 5000);
      refreshChats();
    } catch (error) {
      clearInterval(state.progressTimer); state.progressTimer = null;
      try {
        const fresh = await api(`/api/chats/${encodeURIComponent(state.chat.id)}`);
        state.messages = fresh.messages || [];
        state.chat = fresh.chat; upsertChat(fresh.chat);
        renderMessages();
        els.messages.insertAdjacentHTML("beforeend", `<div class="msg assistant"><div class="msg-avatar">${icon("image")}</div><div class="msg-body"><div class="msg-author">${engine === "editor" ? "Qwen-Image-Edit · редактор" : engine === "ultra" ? "Krea 2 Noct V4" : engine === "max" ? "Noct-Q V4" : "Qwen-Image 2.1"}</div><div class="error-bubble">Не получилось сгенерировать картинку:\n${escapeHtml(error.message || String(error))}</div></div></div>`);
        scrollToBottom(true);
      } catch {
        if (state.messages[state.messages.length - 1]?.id === "tmp-user") state.messages.pop();
        if (!els.input.value.trim()) { els.input.value = draftBefore; state.pending = pendingBefore; }
        autoResize(); renderPending(); renderMessages();
      }
      toast(error.message || String(error), "error", 7000);
      refreshChats();
    } finally {
      clearInterval(state.progressTimer); state.progressTimer = null;
      setBusy(false); updateSendButton(); els.input.focus();
    }
  }

  function dispatchSend() {
    if (state.mode === "text") sendText();
    else if (state.mode === "image") sendImage();
    else sendMedia(state.mode);
  }

  async function sendMedia(mode) {
    if (state.busy) return;
    const prompt = els.input.value.trim();
    if (!prompt) return;
    const videoSeconds = Number(state.settings.video.seconds) || 5;
    const videoBusy = videoSeconds === 30
      ? ["MiniMax H3 · длинный ролик 30 секунд", "Три связанных плана по ~10 секунд: продолжение от последнего кадра и плавная склейка. Ориентир — около 1,5–2 часов. Не закрывай Студию."]
      : [`MiniMax H3 · 10Eros-Max · ролик ${videoSeconds} с`, videoSeconds === 5 ? "Один проход 1024×576: первый ролик обычно около 11 минут. GPU, RAM и подкачка заняты — не закрывай Студию." : videoSeconds === 10 ? "Один проход 1024×576, 243 кадра: на RTX 3060 ориентир около получаса. GPU, RAM и подкачка заняты — не закрывай Студию." : "Максимум одного прохода H3, 362 кадра: на RTX 3060 ориентир около трёх четвертей часа. GPU, RAM и подкачка заняты — не закрывай Студию."];
    const busyTitle = { voice: ["Qwen3-TTS озвучивает текст на GPU", "Обычно около 30–60 секунд: модель работает локально на видеокарте в BF16."],
      music: ["ACE-Step XL SFT сочиняет и сводит трек", "Полная модель качества: 50 шагов, CFG 7, BF16. Обычно около минуты; стиль, вокал, инструменты и мастеринг."],
      video: videoBusy }[mode] || ["Генерация", "Локальная модель работает…"];
    try {
      if (!state.chat) {
        const data = await api("/api/chats", { method: "POST", body: { mode } });
        state.chat = data.chat; state.messages = [];
        upsertChat({ ...data.chat, message_count: 0 });
        localStorage.setItem(activeKey(mode), state.chat.id);
      }
    } catch (error) { toast(error.message, "error"); return; }
    state.messages.push({ id: "tmp-user", role: "user", kind: "text", content: prompt, attachments: [] });
    els.input.value = "";
    autoResize(); renderMessages();
    els.messages.insertAdjacentHTML("beforeend", `<div class="msg assistant media-progress" data-media-progress><div class="msg-avatar">${icon(mode === "voice" ? "mic" : mode === "music" ? "music" : "video")}</div><div class="msg-body"><div class="msg-author">${busyTitle[0]}<span class="local-chip">локально</span></div><div class="progress-sub"><span data-media-elapsed>0 с</span> · ${busyTitle[1]}</div></div></div>`);
    scrollToBottom(true);
    setBusy(true, mode);
    const started = Date.now();
    state.progressTimer = setInterval(() => { const n = $("[data-media-elapsed]"); if (n) n.textContent = `${Math.floor((Date.now() - started) / 1000)} с`; }, 1000);
    try {
      const payload = mode === "video" ? { prompt, seconds: videoSeconds } : { prompt };
      const data = await api(`/api/chats/${encodeURIComponent(state.chat.id)}/${mode}`, { method: "POST", body: payload });
      state.messages.pop(); state.messages.push(data.user, data.message);
      if (data.chat) { state.chat = data.chat; upsertChat(data.chat); }
      clearInterval(state.progressTimer); state.progressTimer = null;
      renderMessages(); scrollToBottom(true); refreshChats();
    } catch (error) {
      clearInterval(state.progressTimer); state.progressTimer = null;
      try {
        const fresh = await api(`/api/chats/${encodeURIComponent(state.chat.id)}`);
        state.messages = fresh.messages || []; state.chat = fresh.chat; upsertChat(fresh.chat); renderMessages();
        els.messages.insertAdjacentHTML("beforeend", `<div class="msg assistant"><div class="msg-body"><div class="error-bubble">Не получилось: ${escapeHtml(error.message || String(error))}</div></div></div>`);
      } catch { renderMessages(); }
      toast(error.message || String(error), "error", 9000);
      refreshChats();
    } finally {
      clearInterval(state.progressTimer); state.progressTimer = null;
      setBusy(false); updateSendButton(); els.input.focus();
    }
  }

  // ───────────────────────────── Settings / health ─────────────────────────────

  function syncSettingsUI() {
    const t = currentTextParams();
    els.temperature.value = t.temperature;
    els.temperatureOut.textContent = Number(t.temperature).toFixed(2);
    els.maxTokens.value = t.maxTokens;
    $$(".tier-btn", els.tierSwitch).forEach((button) => {
      const active = button.dataset.tier === state.settings.text.tier;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    els.seedInput.value = state.settings.image.seed;
    $$("#aspectGrid button").forEach((button) => {
      button.classList.toggle("active", Number(button.dataset.w) === Number(state.settings.image.width) && Number(button.dataset.h) === Number(state.settings.image.height));
    });
    $$(".tier-btn", els.imageTierSwitch).forEach((button) => {
      const active = button.dataset.imageTier === state.settings.image.engine;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    $$(".tier-btn", els.videoDurationSwitch).forEach((button) => {
      const active = Number(button.dataset.videoSeconds) === Number(state.settings.video.seconds);
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    renderEngineCard();
    if (state.mode === "image") {
      els.composerHint.textContent = imageComposerHint();
      els.input.placeholder = state.settings.image.engine === "editor" ? "Прикрепи фото и напиши, что заменить или изменить…" : "Опиши картинку словами… или прикрепи фото для правки";
    }
    if (state.mode === "video") els.composerHint.textContent = videoComposerHint();
    if (!state.messages.length) { renderMessages(); renderChatList(); }
  }

  function openSettingsPanel() {
    els.settingsPanel.hidden = false;
    els.settingsBtn.setAttribute("aria-expanded", "true");
    els.settingsPanel.style.top = `${els.settingsBtn.getBoundingClientRect().bottom + 8}px`;
  }

  function closeSettingsPanel() {
    els.settingsPanel.hidden = true;
    els.settingsBtn.setAttribute("aria-expanded", "false");
  }

  async function refreshHealth() {
    try {
      const health = await api("/api/health");
      state.health = health;
      const tiers = health.ollama?.tiers || {};
      $$(".tier-btn", els.tierSwitch).forEach((button) => {
        const available = Boolean(health.ollama?.running && tiers[button.dataset.tier]);
        button.disabled = !available;
        if (button.dataset.tier === "quality") {
          button.title = available
            ? "Qwen3.8 27B Uncensored — умнее, но существенно медленнее"
            : "Qwen3.8 27B Uncensored ещё не установлена";
        } else {
          button.title = available ? "Gemma 4 12B — быстрые ответы, ~30 ток/с" : "Gemma 4 12B недоступна";
        }
      });
      if (state.settings.text.tier === "quality" && !tiers.quality) {
        state.settings.text.tier = "fast";
        saveSettings();
        syncSettingsUI();
      }
      const imageTiers = health.comfyui?.tiers || {};
      $$(".tier-btn", els.imageTierSwitch).forEach((button) => {
        const key = button.dataset.imageTier;
        const available = Boolean(health.comfyui?.installed && imageTiers[key]);
        button.disabled = !available;
        if (key === "editor") {
          button.title = available
            ? "Редактор: Qwen-Image-Edit 2511 Uncensored Rapid-AIO NSFW v23 — правка по фото. Прикрепи снимок и опиши, что изменить"
            : "Qwen-Image-Edit Rapid-AIO ещё не установлена";
        } else if (key === "ultra") {
          button.title = available
            ? "Ультра: Krea 2 Noct V4 Uncensored Realism, 16 шагов и высокое разрешение 1536–2048 px. Только генерация с нуля"
            : "Krea 2 Noct V4 ещё не установлена";
        } else if (key === "max") {
          button.title = available
            ? "Максимум качества: Noct-Q V4 Uncensored Realism, 25 шагов с CFG 3 — значительно медленнее"
            : "Noct-Q V4 ещё не установлена";
        } else {
          button.title = available ? "Быстрее: Qwen-Image 2.1 Uncensored Omni v0.2 + Turbo LoRA, 8 шагов" : "Omni v0.2 недоступна";
        }
      });
      if ((state.settings.image.engine === "max" && !imageTiers.max) || (state.settings.image.engine === "ultra" && !imageTiers.ultra) || (state.settings.image.engine === "editor" && !imageTiers.editor)) {
        state.settings.image.engine = "turbo";
        saveSettings();
        syncSettingsUI();
      }
      renderEngineCard();
    } catch {
      renderEngineCard();
    }
  }

  // ───────────────────────────── Events / init ─────────────────────────────

  function bindEvents() {
    $$(".mode-tab").forEach((tab) => tab.addEventListener("click", () => switchMode(tab.dataset.mode)));
    els.newChatBtn.addEventListener("click", newChat);
    els.clearHistoryBtn.addEventListener("click", clearAllHistory);
    els.input.addEventListener("input", () => { autoResize(); updateSendButton(); });
    els.input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (state.mode === "text") { if (!state.busy || state.busyMode === "text") { /* stop handled by button only */ } }
        if (!state.busy) dispatchSend();
      }
    });
    els.sendBtn.addEventListener("click", () => {
      if (state.busy && state.busyMode === "text") { stopStreaming(); return; }
      if (!state.busy) dispatchSend();
    });
    els.attachBtn.addEventListener("click", () => { if (!state.busy) els.fileInput.click(); });
    els.fileInput.addEventListener("change", async () => { const files = Array.from(els.fileInput.files || []); els.fileInput.value = ""; await handleFiles(files); });
    els.pendingBar.addEventListener("click", (event) => { const btn = event.target.closest("[data-remove-pending]"); if (btn && !state.busy) removePending(btn.dataset.removePending); });
    els.chatList.addEventListener("click", (event) => {
      const item = event.target.closest("[data-chat-id]"); if (!item) return;
      if (event.target.closest(".chat-delete")) { event.stopPropagation(); deleteChat(item.dataset.chatId); return; }
      openChat(item.dataset.chatId);
    });
    els.chatList.addEventListener("keydown", (event) => { if ((event.key === "Enter" || event.key === " ") && event.target.matches("[data-chat-id]")) { event.preventDefault(); openChat(event.target.dataset.chatId); } });
    els.messages.addEventListener("click", async (event) => {
      const suggestion = event.target.closest("[data-suggest]");
      if (suggestion) { els.input.value = suggestion.dataset.suggest; autoResize(); updateSendButton(); els.input.focus(); return; }
      const copyCode = event.target.closest("[data-copy-code]");
      if (copyCode) {
        const code = copyCode.closest(".code-block")?.querySelector("code")?.textContent || "";
        try { await navigator.clipboard.writeText(code); copyCode.innerHTML = `${icon("check")}Скопировано`; setTimeout(() => { copyCode.innerHTML = `${icon("copy")}Копировать`; }, 1500); } catch { toast("Не удалось скопировать", "error"); }
        return;
      }
      const action = event.target.closest("[data-action]");
      if (action) {
        const index = Number(action.dataset.index);
        if (action.dataset.action === "copy") {
          const text = state.messages[index]?.content || "";
          try { await navigator.clipboard.writeText(text); toast("Ответ скопирован"); } catch { toast("Не удалось скопировать", "error"); }
        } else if (action.dataset.action === "regenerate") { regenerateText(index); }
        else if (action.dataset.action === "reuse-image-prompt") {
          const meta = state.messages[index]?.meta || {};
          if (state.busy) { toast("Дождись окончания текущей генерации"); return; }
          els.input.value = meta.user_prompt || meta.prompt_used || "";
          autoResize(); updateSendButton(); els.input.focus();
        }
        return;
      }
      const img = event.target.closest("img[data-lightbox]");
      if (img) openLightbox(img.dataset.full, img.dataset.download);
    });
    els.settingsBtn.addEventListener("click", () => { els.settingsPanel.hidden ? openSettingsPanel() : closeSettingsPanel(); });
    els.closeSettings.addEventListener("click", closeSettingsPanel);
    els.tierSwitch.addEventListener("click", (event) => {
      const button = event.target.closest(".tier-btn");
      if (!button || button.disabled) return;
      if (state.busy) { toast("Сначала дождись окончания текущей генерации"); return; }
      if (state.settings.text.tier === button.dataset.tier) return;
      state.settings.text.tier = button.dataset.tier;
      saveSettings(); syncSettingsUI();
      toast(button.dataset.tier === "quality"
        ? "Режим «Умнее»: Qwen3.8 27B Uncensored. Первый ответ после запуска будет заметно дольше."
        : "Режим «Быстрее»: Gemma 4 12B.");
    });
    els.imageTierSwitch.addEventListener("click", (event) => {
      const button = event.target.closest(".tier-btn");
      if (!button || button.disabled) return;
      if (state.busy) { toast("Сначала дождись окончания текущей генерации"); return; }
      if (state.settings.image.engine === button.dataset.imageTier) return;
      if (button.dataset.imageTier === "ultra" && state.pending.some((p) => !p.failed)) {
        toast("Ультра рисует только с нуля и не редактирует фото. Оставь «Редактор» или сначала убери вложение.");
        return;
      }
      state.settings.image.engine = button.dataset.imageTier;
      saveSettings(); syncSettingsUI();
      toast(button.dataset.imageTier === "editor"
        ? "Режим «Редактор»: Qwen-Image-Edit 2511. Прикрепи фото и напиши, что изменить."
        : button.dataset.imageTier === "ultra"
        ? "Режим «Ультра»: Krea 2 Noct V4, 16 шагов и высокое разрешение. Только генерация с нуля."
        : button.dataset.imageTier === "max"
        ? "Режим «Максимум»: Noct-Q V4 Uncensored Realism, 25 шагов с CFG 3. Генерация будет значительно дольше."
        : "Режим «Быстрее»: Qwen-Image 2.1 Uncensored Omni v0.2 + Turbo, 8 шагов.");
    });
    els.videoDurationSwitch.addEventListener("click", (event) => {
      const button = event.target.closest(".tier-btn");
      if (!button || button.disabled) return;
      if (state.busy) { toast("Сначала дождись окончания текущей генерации"); return; }
      const seconds = Number(button.dataset.videoSeconds);
      if (state.settings.video.seconds === seconds) return;
      state.settings.video.seconds = seconds;
      saveSettings(); syncSettingsUI();
      if (seconds === 30) toast("Длинный ролик: три связанных плана по ~10 секунд с продолжением от последнего кадра и плавной склейкой. Ориентир — около 1,5–2 часов.");
      else if (seconds === 15) toast("15 секунд — максимум одного прохода H3. На 3060 это может занять около трёх четвертей часа.");
      else if (seconds === 10) toast("10 секунд одним проходом H3. На 3060 ориентир — около получаса.");
      else toast(`Длительность: ${seconds} секунд одним проходом H3.`);
    });
    els.engineOptions.addEventListener("click", (event) => {
      const button = event.target.closest(".engine-option");
      if (!button || button.disabled) return;
      if (state.busy) { toast("Сначала дождись окончания текущей генерации"); return; }
      const key = button.dataset.engineTier;
      if (state.mode === "text") {
        if (state.settings.text.tier === key) return;
        state.settings.text.tier = key;
        saveSettings(); syncSettingsUI();
        toast(key === "quality"
          ? "Режим «Умнее»: Qwen3.8 27B Uncensored. Первый ответ после запуска будет заметно дольше."
          : "Режим «Быстрее»: Gemma 4 12B.");
      } else {
        if (state.settings.image.engine === key) return;
        if (key === "ultra" && state.pending.some((p) => !p.failed)) {
          toast("Ультра рисует только с нуля и не редактирует фото. Оставь «Редактор» или сначала убери вложение.");
          return;
        }
        state.settings.image.engine = key;
        saveSettings(); syncSettingsUI();
        toast(key === "editor"
          ? "Режим «Редактор»: Qwen-Image-Edit 2511. Прикрепи фото и опиши, что изменить."
          : key === "ultra"
          ? "Режим «Ультра»: Krea 2 Noct V4, 16 шагов и высокое разрешение. Только генерация с нуля."
          : key === "max"
          ? "Режим «Максимум»: Noct-Q V4 Uncensored Realism, 25 шагов с CFG 3. Генерация будет значительно дольше."
          : "Режим «Быстрее»: Qwen-Image 2.1 Uncensored Omni v0.2 + Turbo, 8 шагов.");
      }
    });
    els.temperature.addEventListener("input", () => { currentTextParams().temperature = Number(els.temperature.value); els.temperatureOut.textContent = Number(els.temperature.value).toFixed(2); saveSettings(); });
    els.maxTokens.addEventListener("change", () => { const value = Math.max(128, Math.min(8192, Math.round((Number(els.maxTokens.value) || 2048) / 128) * 128)); els.maxTokens.value = value; currentTextParams().maxTokens = value; saveSettings(); });
    els.aspectGrid.addEventListener("click", (event) => { const button = event.target.closest("button[data-w]"); if (!button) return; state.settings.image.width = Number(button.dataset.w); state.settings.image.height = Number(button.dataset.h); syncSettingsUI(); saveSettings(); });
    els.seedInput.addEventListener("input", () => { state.settings.image.seed = els.seedInput.value.replace(/[^\d]/g, ""); saveSettings(); });
    els.seedInput.addEventListener("blur", () => { if (els.seedInput.value !== "") { const value = Math.max(0, Math.min(2147483647, Number(els.seedInput.value) || 0)); state.settings.image.seed = String(value); els.seedInput.value = state.settings.image.seed; saveSettings(); } });
    document.addEventListener("click", (event) => { if (!els.settingsPanel.hidden && !els.settingsPanel.contains(event.target) && !els.settingsBtn.contains(event.target)) closeSettingsPanel(); });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { if (!els.lightbox.hidden) closeLightbox(); else if (!els.settingsPanel.hidden) closeSettingsPanel(); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); newChat(); }
    });
    let dragDepth = 0;
    window.addEventListener("dragenter", (event) => { if (![...(event.dataTransfer?.types || [])].includes("Files")) return; event.preventDefault(); dragDepth += 1; els.dropOverlay.hidden = false; });
    window.addEventListener("dragover", (event) => { if ([...(event.dataTransfer?.types || [])].includes("Files")) event.preventDefault(); });
    window.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (dragDepth === 0) els.dropOverlay.hidden = true; });
    window.addEventListener("drop", async (event) => { if (![...(event.dataTransfer?.types || [])].includes("Files")) return; event.preventDefault(); dragDepth = 0; els.dropOverlay.hidden = true; if (state.busy) { toast("Дождись окончания текущей генерации"); return; } await handleFiles(event.dataTransfer.files); });
    els.lightboxClose.addEventListener("click", closeLightbox);
    els.lightbox.addEventListener("click", (event) => { if (event.target === els.lightbox) closeLightbox(); });
    els.messages.addEventListener("load", (event) => {
      if (event.target instanceof HTMLImageElement && event.target.matches(".image-card img")) {
        // Новое изображение появилось выше, чем ожидал layout до загрузки — докручиваем ленту к нему.
        scrollToBottom(true);
      }
    }, true);
  }

  function openLightbox(url, filename) {
    if (!url) return;
    els.lightboxImg.src = url;
    els.lightboxDownload.href = url;
    els.lightboxDownload.download = filename || "image.png";
    els.lightbox.hidden = false;
  }

  function closeLightbox() { els.lightbox.hidden = true; els.lightboxImg.src = ""; }

  async function init() {
    bindEvents();
    syncSettingsUI();
    applyModeUI();
    autoResize();
    updateSendButton();
    renderMessages();
    await refreshChats();
    await loadActiveForMode(state.mode);
    await refreshHealth();
    setInterval(refreshHealth, 15000);
    els.input.focus();
  }

  init();
})();
