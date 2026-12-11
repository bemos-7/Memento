/* Memento interface: routing, gift creation, countdown and archive. */

import { api, ApiError, giftUrl } from "./api.js";
import { DEFAULT_COLOR, paletteEntry, paletteFromConfig, roseColorName } from "./palette.js";

const DEFAULT_DURATIONS = [
  { seconds: 60, label: "1 минута" },
  { seconds: 120, label: "2 минуты" },
  { seconds: 3600, label: "1 час" },
  { seconds: 10800, label: "3 часа" },
  { seconds: 21600, label: "6 часов" },
  { seconds: 43200, label: "12 часов" },
  { seconds: 86400, label: "24 часа" },
];

const STAGE_LABEL = {
  fresh: "цветение",
  wilting: "увядание",
  fading: "почти воспоминание",
  completed: "воспоминание",
};

const HOME_TITLE = "Memento — подарки, которые становятся воспоминаниями";

let rose = { setWilt() {}, setColor() {} };
let cleanup = null;
let toastTimer = 0;

/* ------------------------------------------------------------------ utils */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pad2 = (n) => String(n).padStart(2, "0");

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ESCAPES[ch]);

function parseTime(iso) {
  const time = Date.parse(iso || "");
  return Number.isFinite(time) ? time : Date.now();
}

function formatDateTime(iso) {
  const date = new Date(parseTime(iso));
  try {
    return new Intl.DateTimeFormat("ru-RU", {
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return "—";
  }
}

function formatRemaining(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 99) {
    const days = Math.floor(hours / 24);
    return `${days} д ${pad2(hours % 24)}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
}

function durationLabel(seconds, list = DEFAULT_DURATIONS) {
  const found = list.find((item) => Number(item.seconds) === Number(seconds));
  if (found) return found.label;
  if (seconds < 3600) return `${Math.round(seconds / 60)} мин`;
  return `${Math.round(seconds / 3600)} ч`;
}

function stageFor(progress, completed) {
  if (completed) return "completed";
  if (progress < 0.33) return "fresh";
  if (progress < 0.72) return "wilting";
  return "fading";
}

function setTitle(title) {
  document.title = title || HOME_TITLE;
}

function toast(text) {
  const element = document.getElementById("toast");
  if (!element) return;
  element.textContent = text;
  element.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => element.classList.remove("is-visible"), 2800);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // fall through to the legacy path
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------------- routing */

function normalizePath(pathname) {
  let path = pathname || "/";
  if (path.endsWith("/index.html")) path = path.slice(0, -"/index.html".length) || "/";
  path = path.replace(/\/{2,}/g, "/");
  return path || "/";
}

function navigate(path, { replace = false } = {}) {
  const url = new URL(path, location.origin);
  if (url.origin !== location.origin) {
    location.href = path;
    return;
  }
  const target = url.pathname + url.search;
  const current = location.pathname + location.search;
  if (target === current) {
    handleRoute();
    return;
  }
  history[replace ? "replaceState" : "pushState"]({}, "", target);
  handleRoute();
}

function goBack() {
  if (history.length > 1) history.back();
  else navigate("/", { replace: true });
}

function handleRoute() {
  if (typeof cleanup === "function") {
    try { cleanup(); } catch { /* keep navigation resilient */ }
    cleanup = null;
  }

  const path = normalizePath(location.pathname);
  document.body.classList.remove("layout-gift");

  if (path === "/" || path === "") {
    closePanel();
    rose.setWilt(0);
    rose.setColor(DEFAULT_COLOR);
    setTitle(HOME_TITLE);
    return;
  }

  const giftMatch = path.match(/^\/gift\/([A-Za-z0-9_-]{8,64})\/?$/);
  if (giftMatch) {
    document.body.classList.add("is-panel", "layout-gift");
    cleanup = renderGift(giftMatch[1]);
    return;
  }

  if (/^\/create\/?$/.test(path)) {
    document.body.classList.add("is-panel");
    rose.setWilt(0);
    rose.setColor(DEFAULT_COLOR);
    cleanup = renderCreate();
    return;
  }

  if (/^\/memories\/?$/.test(path)) {
    document.body.classList.add("is-panel");
    rose.setWilt(0);
    rose.setColor(DEFAULT_COLOR);
    cleanup = renderMemories();
    return;
  }

  document.body.classList.add("is-panel");
  rose.setWilt(0);
  rose.setColor(DEFAULT_COLOR);
  cleanup = renderNotFound();
}

/* ----------------------------------------------------------------- panels */

function setPanel(markup) {
  const app = document.getElementById("app");
  app.innerHTML = markup;
  const panel = app.firstElementChild;
  document.body.classList.add("is-panel");
  if (panel) requestAnimationFrame(() => panel.classList.add("is-open"));
  return panel;
}

function closePanel() {
  const app = document.getElementById("app");
  const panel = app.firstElementChild;
  document.body.classList.remove("is-panel");
  if (!panel) {
    app.innerHTML = "";
    return;
  }
  panel.classList.remove("is-open");
  window.setTimeout(() => {
    if (panel.parentNode === app) app.innerHTML = "";
  }, 640);
}

function openPanel(bodyClass = "") {
  const panel = setPanel(`
    <section class="panel" role="main">
      <div class="panel-top">
        <a class="panel-brand" href="/" data-route><span class="brand-mark"></span>Memento</a>
        <button class="panel-back" type="button" data-back>
          <span class="arrow" aria-hidden="true">←</span><span>назад</span>
        </button>
      </div>
      <div class="panel-body${bodyClass ? ` ${bodyClass}` : ""}"></div>
    </section>
  `);
  return { panel, body: panel.querySelector(".panel-body") };
}

/* ----------------------------------------------------------------- create */

function renderCreate() {
  setTitle("Memento — новый подарок");
  const { body } = openPanel();
  let alive = true;
  let selected = 3600;
  let palette = paletteFromConfig();
  let selectedColor = DEFAULT_COLOR;
  let durations = DEFAULT_DURATIONS;
  let maxRecipient = 80;
  let maxMessage = 1200;

  body.innerHTML = `
    <div class="kicker">новый подарок</div>
    <h1 class="panel-title">Сказать то, что <em>важно</em></h1>
    <p class="panel-lede">Имя, послание и срок. Подарок оживёт из частиц, будет увядать вместе со временем и останется воспоминанием.</p>
    <hr class="rule">
    <form id="gift-form" novalidate autocomplete="off">
      <label class="field" for="recipient">
        <span class="field-label"><span>для кого</span><span class="counter" id="recipient-count">0 / 80</span></span>
        <input class="input" id="recipient" name="recipient" type="text" maxlength="${maxRecipient}"
               placeholder="имя или обращение" enterkeyhint="next" required>
      </label>
      <label class="field" for="sender">
        <span class="field-label"><span>от кого</span><span class="counter">необязательно</span></span>
        <input class="input" id="sender" name="sender" type="text" maxlength="${maxRecipient}"
               placeholder="ваше имя или подпись" enterkeyhint="next">
      </label>
      <label class="field" for="message">
        <span class="field-label"><span>послание</span><span class="counter" id="message-count">0 / ${maxMessage}</span></span>
        <textarea class="textarea" id="message" name="message" maxlength="${maxMessage}"
                  placeholder="то, что хочется оставить…" required></textarea>
      </label>
      <div class="field">
        <span class="field-label"><span>цвет розы</span><span class="counter" id="color-name"></span></span>
        <div class="color-options" id="color-options" role="group" aria-label="Цвет розы"></div>
      </div>
      <div class="field">
        <span class="field-label"><span>сколько живёт</span><span class="counter">серверный отсчёт</span></span>
        <div class="chips" id="duration-chips" role="group" aria-label="Срок жизни подарка"></div>
      </div>
      <div class="form-error" id="form-error" role="alert" hidden></div>
      <div class="form-actions">
        <button class="btn btn-primary btn-submit" id="submit-gift" type="submit">
          <span class="btn-dot"></span>
          <span class="btn-label">создать и получить ссылку</span>
        </button>
        <span class="form-note">После отправки послание <b>нельзя изменить</b>. Ссылка — единственный ключ к подарку.</span>
      </div>
    </form>
    <p class="privacy-note">Подарок не индексируется и не требует регистрации. Завершённые подарки сохраняются в вашем архиве на этом устройстве — без аккаунта и без пароля.</p>
  `;

  const form = body.querySelector("#gift-form");
  const recipient = body.querySelector("#recipient");
  const sender = body.querySelector("#sender");
  const message = body.querySelector("#message");
  const recipientCount = body.querySelector("#recipient-count");
  const messageCount = body.querySelector("#message-count");
  const chips = body.querySelector("#duration-chips");
  const colorOptions = body.querySelector("#color-options");
  const colorName = body.querySelector("#color-name");
  const errorBox = body.querySelector("#form-error");
  const submit = body.querySelector("#submit-gift");
  let busy = false;

  function showError(text) {
    errorBox.textContent = text;
    errorBox.hidden = false;
    errorBox.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function clearError() {
    errorBox.hidden = true;
    errorBox.textContent = "";
  }

  function syncCounts() {
    recipientCount.textContent = `${recipient.value.length} / ${maxRecipient}`;
    messageCount.textContent = `${message.value.length} / ${maxMessage}`;
  }

  function renderColors() {
    if (!palette.some((item) => item.key === selectedColor)) {
      selectedColor = palette[0] ? palette[0].key : DEFAULT_COLOR;
    }
    const active = palette.find((item) => item.key === selectedColor) || paletteEntry(selectedColor);
    if (colorName) colorName.textContent = active.label;
    colorOptions.innerHTML = palette.map((item) => {
      const isActive = item.key === selectedColor;
      return `
        <button class="color-option${isActive ? " is-active" : ""}" type="button"
                aria-pressed="${isActive}" aria-label="Роза: ${esc(item.label)}"
                data-color="${esc(item.key)}" style="--swatch: ${esc(item.hex)}">
          <span class="color-dot" aria-hidden="true"></span>
          <span>${esc(item.label)}</span>
        </button>`;
    }).join("");
  }

  function renderChips() {
    if (!durations.some((item) => Number(item.seconds) === selected)) {
      selected = Number(durations[0] && durations[0].seconds) || 3600;
    }
    chips.innerHTML = durations.map((item) => {
      const seconds = Number(item.seconds);
      const isTest = seconds < 3600;
      return `
        <button class="chip${seconds === selected ? " is-active" : ""}" type="button"
                data-seconds="${seconds}" aria-pressed="${seconds === selected}">
          <span>${esc(item.label)}</span>${isTest ? '<span class="test-mark">тест</span>' : ""}
        </button>`;
    }).join("");
  }

  chips.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-seconds]");
    if (!chip) return;
    selected = Number(chip.dataset.seconds);
    renderChips();
  });

  colorOptions.addEventListener("click", (event) => {
    const option = event.target.closest("[data-color]");
    if (!option) return;
    selectedColor = paletteEntry(option.dataset.color).key;
    renderColors();
    rose.setColor(selectedColor);
    clearError();
  });

  recipient.addEventListener("input", () => { syncCounts(); clearError(); });
  sender.addEventListener("input", clearError);
  message.addEventListener("input", () => { syncCounts(); clearError(); });

  api.getConfig().then((cfg) => {
    if (!alive || !cfg) return;
    if (Array.isArray(cfg.durations) && cfg.durations.length) durations = cfg.durations;
    if (Array.isArray(cfg.colors) && cfg.colors.length) {
      palette = paletteFromConfig(cfg.colors);
      renderColors();
      rose.setColor(selectedColor);
    }
    if (cfg.maxRecipientLength) {
      maxRecipient = cfg.maxRecipientLength;
      recipient.maxLength = maxRecipient;
      sender.maxLength = maxRecipient;
    }
    if (cfg.maxMessageLength) {
      maxMessage = cfg.maxMessageLength;
      message.maxLength = maxMessage;
    }
    renderChips();
    syncCounts();
  }).catch(() => { /* the local defaults keep the form usable */ });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;

    const name = recipient.value.trim();
    const from = sender.value.trim();
    const text = message.value.trim();
    if (!name) return showError("Укажите, для кого этот подарок.");
    if (name.length > maxRecipient) return showError(`Имя длиннее ${maxRecipient} символов.`);
    if (!text) return showError("Послание не может быть пустым.");
    if (text.length > maxMessage) return showError(`Послание длиннее ${maxMessage} символов.`);

    busy = true;
    clearError();
    submit.classList.add("is-busy");
    submit.disabled = true;
    const label = submit.querySelector(".btn-label");
    const previous = label.textContent;
    label.textContent = "создаём…";

    try {
      const payload = {
        recipient: name,
        message: text,
        durationSeconds: selected,
      };
      if (from) payload.sender = from;
      // Red is the server default, so older APIs keep working unchanged.
      if (selectedColor !== DEFAULT_COLOR) payload.color = selectedColor;
      const data = await api.createGift(payload);
      if (!alive) return;
      renderShare(data.gift);
    } catch (error) {
      if (!alive) return;
      showError(error && error.message ? error.message : "Не удалось создать подарок.");
      busy = false;
      submit.classList.remove("is-busy");
      submit.disabled = false;
      label.textContent = previous;
    }
  });

  function renderShare(gift) {
    const link = giftUrl(gift.id);
    const preselected = durations;
    const paletteColor = paletteEntry(gift.color);
    // Keep the address bar on the gift so a reload never loses the new link.
    if (normalizePath(location.pathname) !== `/gift/${gift.id}`) {
      history.replaceState({ gift: gift.id }, "", `/gift/${gift.id}`);
    }
    setTitle(`Memento — подарок для ${gift.recipient}`);
    body.innerHTML = `
      <div class="kicker">подарок создан</div>
      <h1 class="panel-title">Ссылка <em>готова</em></h1>
      <p class="panel-lede">Отправьте её тому, для кого этот подарок. Открывать можно с любого устройства и без регистрации.</p>
      <div class="share-box">
        <div class="share-label">ссылка на подарок</div>
        <div class="share-row">
          <input class="share-input" id="share-link" type="text" readonly value="${esc(link)}" aria-label="Ссылка на подарок">
          <button class="btn" id="copy-share" type="button"><span class="btn-dot"></span><span>копировать</span></button>
        </div>
        <div class="share-meta">
          <span>для <b>${esc(gift.recipient)}</b></span>
          ${gift.sender ? `<span>от <b>${esc(gift.sender)}</b></span>` : ""}
          <span>роза <b class="inline-color"><i style="--swatch: ${esc(paletteColor.hex)}" aria-hidden="true"></i>${esc(roseColorName(gift.color))}</b></span>
          <span>живёт <b>${esc(durationLabel(gift.durationSeconds, preselected))}</b></span>
          <span>до <b>${esc(formatDateTime(gift.expiresAt))}</b></span>
        </div>
        <div class="share-actions">
          <a class="btn btn-primary" href="/gift/${esc(gift.id)}" data-route>
            <span class="btn-dot"></span><span>открыть подарок</span>
          </a>
          <a class="btn btn-ghost" href="/memories" data-route>мои воспоминания</a>
        </div>
      </div>
      <p class="privacy-note">Сохраните ссылку: она не восстанавливается. Послание зафиксировано и не может быть изменено — ни вами, ни получателем.</p>
    `;
    const copy = body.querySelector("#copy-share");
    copy.addEventListener("click", async () => {
      const ok = await copyText(link);
      toast(ok ? "ссылка скопирована" : "не удалось скопировать");
    });
    const input = body.querySelector("#share-link");
    input.addEventListener("focus", () => input.select());
  }

  renderChips();
  renderColors();
  rose.setColor(selectedColor);
  return () => { alive = false; };
}

/* ------------------------------------------------------------------- gift */

function renderGift(id) {
  setTitle("Memento — подарок");
  const { panel, body } = openPanel("wide");
  panel.classList.add("is-gift");
  body.innerHTML = '<div class="state-line">подарок собирается</div>';

  const app = document.getElementById("app");
  let alive = true;
  let gift = null;
  let offset = 0;
  let tickTimer = 0;
  let pollTimer = 0;
  let refreshing = false;
  let lastCompletionFetch = 0;
  let focusToggle = null;
  let focusOpen = null;
  let focusTime = null;
  let focused = false;

  const link = giftUrl(id);

  const onVisible = () => {
    if (document.visibilityState === "visible" && gift) refresh();
  };
  document.addEventListener("visibilitychange", onVisible);

  const onKey = (event) => {
    if (event.key === "Escape" && focused) applyFocus(false);
  };
  document.addEventListener("keydown", onKey);

  function applyFocus(next) {
    focused = Boolean(next);
    panel.classList.toggle("is-focused", focused);
    document.body.classList.toggle("gift-focus", focused);
    if (focusOpen) focusOpen.setAttribute("aria-pressed", String(focused));
  }

  function ensureFocusControls() {
    if (focusToggle) return;

    const top = panel.querySelector(".panel-top");
    const back = top && top.querySelector(".panel-back");
    if (top && back) {
      const actions = document.createElement("div");
      actions.className = "panel-top-actions";
      top.appendChild(actions);
      actions.appendChild(back);

      focusOpen = document.createElement("button");
      focusOpen.type = "button";
      focusOpen.className = "panel-action";
      focusOpen.setAttribute("aria-pressed", "false");
      focusOpen.innerHTML = `
        <span class="panel-action-dot" aria-hidden="true"></span><span>смотреть розу</span>
      `;
      focusOpen.addEventListener("click", () => applyFocus(true));
      actions.insertBefore(focusOpen, back);
    }

    focusToggle = document.createElement("button");
    focusToggle.type = "button";
    focusToggle.className = "gift-focus-toggle";
    focusToggle.setAttribute("aria-label", "Вернуть текст подарка");
    focusToggle.innerHTML = `
      <span class="gift-focus-time" data-focus-time>—</span>
      <span class="gift-focus-sep" aria-hidden="true"></span>
      <span class="gift-focus-label">вернуть текст</span>
    `;
    focusToggle.addEventListener("click", () => applyFocus(false));
    focusTime = focusToggle.querySelector("[data-focus-time]");
    app.appendChild(focusToggle);
  }

  function dropFocusControls() {
    applyFocus(false);
    [focusToggle, focusOpen].forEach((element) => {
      if (element && element.parentNode) element.parentNode.removeChild(element);
    });
    focusToggle = null;
    focusOpen = null;
    focusTime = null;
  }

  function stopTimers() {
    window.clearInterval(tickTimer);
    window.clearInterval(pollTimer);
    tickTimer = 0;
    pollTimer = 0;
  }

  function markup(data) {
    const completed = data.status === "completed";
    const stage = STAGE_LABEL[data.stage] || STAGE_LABEL[stageFor(0, false)] || "";
    const paletteColor = paletteEntry(data.color);
    const stamp = completed
      ? `создан <b>${esc(formatDateTime(data.createdAt))}</b><br>завершён <b>${esc(formatDateTime(data.completedAt))}</b> · сохранён в воспоминаниях`
      : `начало <b>${esc(formatDateTime(data.createdAt))}</b><br>финал <b>${esc(formatDateTime(data.expiresAt))}</b> · отсчёт на сервере`;

    return `
      <div class="gift-eyebrow${completed ? " completed" : ""}" data-eyebrow>
        <span class="dot"></span><span>${completed ? "подарок завершён" : "подарок живёт"}</span>
      </div>
      <h1 class="gift-for">подарок для <b>${esc(data.recipient)}</b></h1>
      ${data.sender ? `<p class="gift-from">от <b>${esc(data.sender)}</b></p>` : ""}
      <p class="gift-color"><span class="color-dot" style="--swatch: ${esc(paletteColor.hex)}" aria-hidden="true"></span>${esc(roseColorName(data.color))} роза</p>
      <p class="gift-message">${esc(data.message)}</p>
      <div class="countdown-block">
        <div class="countdown-label">
          <span>${completed ? "время вышло" : "до завершения"}</span>
          <span class="countdown-stage" data-stage>${esc(stage)}</span>
        </div>
        <div class="countdown${completed ? " is-done" : ""}" data-countdown>
          ${completed ? "воспоминание" : formatRemaining(parseTime(data.expiresAt) - (Date.now() + offset))}
        </div>
        <div class="progress"><i data-progress></i></div>
        <div class="countdown-note" data-note></div>
      </div>
      <div class="gift-actions">
        <button class="btn" type="button" data-copy>
          <span class="btn-dot"></span><span>скопировать ссылку</span>
        </button>
        <a class="btn btn-ghost" href="/create" data-route>создать свой</a>
        <a class="btn btn-ghost" href="/memories" data-route>мои воспоминания</a>
      </div>
      <div class="archive-stamp"><span>${stamp}</span></div>
    `;
  }

  function attach() {
    body.querySelectorAll("[data-copy]").forEach((button) => {
      button.addEventListener("click", async () => {
        const ok = await copyText(link);
        toast(ok ? "ссылка скопирована" : "не удалось скопировать");
      });
    });
  }

  function update() {
    if (!gift) return;

    const now = Date.now() + offset;
    const created = parseTime(gift.createdAt);
    const expires = parseTime(gift.expiresAt);
    const duration = Math.max(1, expires - created);
    const completed = gift.status === "completed";
    const progress = completed ? 1 : clamp((now - created) / duration, 0, 1);
    const remaining = completed ? 0 : Math.max(0, expires - now);
    const stage = stageFor(progress, completed) || "fresh";

    rose.setWilt(Math.pow(progress, 0.82));

    const countdown = body.querySelector("[data-countdown]");
    const progressBar = body.querySelector("[data-progress]");
    const stageEl = body.querySelector("[data-stage]");
    const note = body.querySelector("[data-note]");
    const eyebrow = body.querySelector("[data-eyebrow]");

    if (focusTime) {
      focusTime.textContent = completed ? "воспоминание" : formatRemaining(remaining);
      focusToggle.classList.toggle("is-done", completed);
    }

    if (countdown) {
      if (completed) {
        countdown.textContent = "воспоминание";
        countdown.classList.add("is-done");
      } else {
        countdown.textContent = formatRemaining(remaining);
        countdown.classList.toggle("is-fading", progress >= 0.72);
      }
    }
    if (progressBar) progressBar.style.width = `${(progress * 100).toFixed(2)}%`;
    if (stageEl) stageEl.textContent = STAGE_LABEL[stage] || "";
    if (eyebrow) {
      eyebrow.classList.toggle("completed", completed);
      const text = eyebrow.querySelector("span:last-child");
      if (text) text.textContent = completed ? "подарок завершён" : "подарок живёт";
    }
    if (note) {
      if (completed) {
        note.textContent = "Послание сохранено и не может быть изменено. Это воспоминание.";
      } else if (progress >= 0.72) {
        note.textContent = "Подарок почти растворился — послание останется.";
      } else {
        note.textContent = "Отсчёт идёт на сервере: время одинаково на всех устройствах.";
      }
    }

    if (!completed && remaining <= 0 && now - lastCompletionFetch > 10000) {
      lastCompletionFetch = now;
      refresh();
    }
  }

  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
      const data = await api.getGift(id);
      if (!alive) return;
      const previousStatus = gift ? gift.status : null;
      gift = data.gift;
      offset = parseTime(gift.serverTime) - Date.now();
      rose.setColor(gift.color);
      setTitle(`Memento — подарок для ${gift.recipient}`);
      if (!previousStatus || previousStatus !== gift.status) {
        body.innerHTML = markup(gift);
        attach();
      }
      ensureFocusControls();
      update();

      if (gift.status === "completed") {
        rose.setWilt(1);
        stopTimers();
      } else if (!tickTimer) {
        tickTimer = window.setInterval(update, 1000);
        pollTimer = window.setInterval(refresh, 30000);
      }
    } catch (error) {
      if (!alive) return;
      if (error instanceof ApiError && error.status === 404) {
        stopTimers();
        renderMissing();
      } else if (!gift) {
        renderLoadError(error);
      } else {
        toast(error && error.message ? error.message : "Не удалось обновить подарок.");
      }
    } finally {
      refreshing = false;
    }
  }

  function renderMissing() {
    dropFocusControls();
    setTitle("Memento — подарок не найден");
    body.innerHTML = `
      <div class="kicker">подарок не найден</div>
      <h1 class="panel-title">Эта ссылка <em>ничего не хранит</em></h1>
      <p class="panel-lede">Возможно, адрес скопирован не полностью. Подарки живут по своей ссылке и не индексируются.</p>
      <div class="gift-actions">
        <a class="btn btn-primary" href="/create" data-route><span class="btn-dot"></span><span>создать подарок</span></a>
        <a class="btn btn-ghost" href="/" data-route>на главную</a>
      </div>
    `;
  }

  function renderLoadError(error) {
    dropFocusControls();
    body.innerHTML = `
      <div class="kicker">связь прервалась</div>
      <h1 class="panel-title">Не удалось <em>открыть</em> подарок</h1>
      <p class="panel-lede">${esc(error && error.message ? error.message : "Попробуйте ещё раз.")}</p>
      <div class="gift-actions">
        <button class="btn" type="button" data-retry><span class="btn-dot"></span><span>попробовать снова</span></button>
        <a class="btn btn-ghost" href="/" data-route>на главную</a>
      </div>
    `;
    const retry = body.querySelector("[data-retry]");
    if (retry) {
      retry.addEventListener("click", () => {
        body.innerHTML = '<div class="state-line">подарок собирается</div>';
        refresh();
      });
    }
  }

  refresh();

  return () => {
    alive = false;
    stopTimers();
    document.removeEventListener("visibilitychange", onVisible);
    document.removeEventListener("keydown", onKey);
    dropFocusControls();
    document.body.classList.remove("gift-focus");
  };
}

/* --------------------------------------------------------------- memories */

function renderMemories() {
  setTitle("Memento — воспоминания");
  const { body } = openPanel("wide");
  body.innerHTML = `
    <div class="kicker">архив</div>
    <h1 class="panel-title">Воспоминания</h1>
    <p class="panel-lede">Подарки, созданные с этого устройства. Живые — идут, завершённые — остаются.</p>
    <div data-memories><div class="state-line">загрузка архива</div></div>
  `;

  const container = body.querySelector("[data-memories]");
  let alive = true;
  let hasData = false;
  let offset = 0;
  let tickTimer = 0;
  let pollTimer = 0;
  let refreshing = false;

  function tick() {
    container.querySelectorAll("[data-expires]").forEach((element) => {
      const expires = Number(element.dataset.expires);
      if (!expires) return;
      const remaining = expires - (Date.now() + offset);
      element.textContent = remaining > 0
        ? `осталось ${formatRemaining(remaining)}`
        : "завершается…";
    });
  }

  function card(gift, completed) {
    const stage = completed ? "completed" : stageFor(
      clamp((Date.now() + offset - parseTime(gift.createdAt)) / Math.max(1, parseTime(gift.expiresAt) - parseTime(gift.createdAt)), 0, 1),
      false,
    );
    const paletteColor = paletteEntry(gift.color);
    const time = completed
      ? `завершён ${esc(formatDateTime(gift.completedAt))}`
      : `осталось ${formatRemaining(parseTime(gift.expiresAt) - (Date.now() + offset))}`;

    return `
      <a class="memory" href="/gift/${esc(gift.id)}" data-route>
        <div class="memory-top">
          <span class="memory-date"><i class="memory-color" style="--swatch: ${esc(paletteColor.hex)}" aria-hidden="true"></i>${esc(formatDateTime(gift.createdAt))}</span>
          <span class="status${completed ? " done" : ""}">${esc(roseColorName(gift.color))} роза · ${esc(STAGE_LABEL[stage] || "")}</span>
        </div>
        <div class="memory-name">${esc(gift.recipient)}</div>
        <div class="memory-excerpt">${esc(gift.message)}</div>
        <div class="memory-time"${completed ? "" : ` data-expires="${parseTime(gift.expiresAt)}"`}>${time}</div>
      </a>
    `;
  }

  function render(data) {
    const active = Array.isArray(data.active) ? data.active : [];
    const completed = Array.isArray(data.completed) ? data.completed : [];
    const activeHtml = active.length
      ? active.map((gift) => card(gift, false)).join("")
      : '<div class="memory-empty">Сейчас нет живых подарков. Создайте новый — он будет увядать вместе со временем.</div>';
    const completedHtml = completed.length
      ? completed.map((gift) => card(gift, true)).join("")
      : '<div class="memory-empty">Завершённые подарки появятся здесь и останутся навсегда.</div>';

    container.innerHTML = `
      <div class="memory-section">
        <div class="memory-heading"><span>живые подарки</span><span class="n">${active.length}</span></div>
        <div class="memory-list">${activeHtml}</div>
      </div>
      <div class="memory-section">
        <div class="memory-heading"><span>воспоминания</span><span class="n">${completed.length}</span></div>
        <div class="memory-list">${completedHtml}</div>
      </div>
      <div class="gift-actions">
        <a class="btn btn-primary" href="/create" data-route><span class="btn-dot"></span><span>создать подарок</span></a>
      </div>
      <p class="privacy-note">Архив привязан к этому браузеру: ключ доступа хранится локально и не требует аккаунта. Очистка данных сайта скроет архив — ссылки на сами подарки продолжат работать.</p>
    `;
    tick();
  }

  function renderError(error) {
    container.innerHTML = `
      <div class="empty-state">
        <p>${esc(error && error.message ? error.message : "Не удалось открыть архив.")}</p>
        <button class="btn" type="button" data-retry><span class="btn-dot"></span><span>попробовать снова</span></button>
      </div>
    `;
    const retry = container.querySelector("[data-retry]");
    if (retry) retry.addEventListener("click", () => {
      container.innerHTML = '<div class="state-line">загрузка архива</div>';
      refresh();
    });
  }

  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
      const data = await api.getMemories();
      if (!alive) return;
      offset = parseTime(data.serverTime) - Date.now();
      hasData = true;
      render(data);
    } catch (error) {
      if (!alive) return;
      if (hasData) {
        toast(error && error.message ? error.message : "Не удалось обновить архив.");
      } else {
        renderError(error);
      }
    } finally {
      refreshing = false;
    }
  }

  const onVisible = () => {
    if (document.visibilityState === "visible") refresh();
  };
  document.addEventListener("visibilitychange", onVisible);

  refresh();
  tickTimer = window.setInterval(tick, 1000);
  pollTimer = window.setInterval(refresh, 30000);

  return () => {
    alive = false;
    window.clearInterval(tickTimer);
    window.clearInterval(pollTimer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/* -------------------------------------------------------------- not found */

function renderNotFound() {
  setTitle("Memento — страница не найдена");
  const { body } = openPanel();
  body.innerHTML = `
    <div class="kicker">404</div>
    <h1 class="panel-title">Здесь <em>ничего нет</em></h1>
    <p class="panel-lede">Страница не существует или ссылка повреждена. Подарки живут по своим адресам.</p>
    <div class="gift-actions">
      <a class="btn btn-primary" href="/" data-route><span class="btn-dot"></span><span>на главную</span></a>
      <a class="btn btn-ghost" href="/create" data-route>создать подарок</a>
    </div>
  `;
  return () => {};
}

/* -------------------------------------------------------------------- init */

export function initUI(controller) {
  if (controller && typeof controller.setWilt === "function") rose = controller;

  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const back = event.target.closest("[data-back]");
    if (back) {
      event.preventDefault();
      goBack();
      return;
    }

    const link = event.target.closest("a[data-route]");
    if (link) {
      const href = link.getAttribute("href");
      if (href && href.startsWith("/")) {
        event.preventDefault();
        navigate(href);
      }
    }
  });

  window.addEventListener("popstate", handleRoute);
  handleRoute();
}
