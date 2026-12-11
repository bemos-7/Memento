/* Minimal client for the Memento API. */

const config = window.MEMENTO_CONFIG || {};
export const API_BASE = String(config.apiBase || "").replace(/\/+$/, "");

const OWNER_KEY_STORAGE = "memento.ownerKey.v1";
const OWNER_KEY_RE = /^[A-Za-z0-9_-]{32,128}$/;

let memoryOwnerKey = "";

export class ApiError extends Error {
  constructor(status, message, retryAfter = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function generateOwnerKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * The owner key is a 256-bit secret that never leaves this browser except as
 * the X-Owner-Key header. It is what makes the archive work without accounts.
 */
export function getOwnerKey() {
  try {
    const stored = localStorage.getItem(OWNER_KEY_STORAGE);
    if (stored && OWNER_KEY_RE.test(stored)) return stored;
    const key = generateOwnerKey();
    localStorage.setItem(OWNER_KEY_STORAGE, key);
    return key;
  } catch {
    if (!memoryOwnerKey) memoryOwnerKey = generateOwnerKey();
    return memoryOwnerKey;
  }
}

const ERROR_MAP = {
  "Value error, unsupported lifetime": "Такой срок жизни недоступен.",
  "Value error, unsupported color": "Такой цвет розы недоступен.",
  "Value error, message must not be empty": "Послание не может быть пустым.",
  "Value error, recipient must not be empty": "Укажите, для кого подарок.",
  "Request body is too large.": "Послание слишком большое.",
  "Gift not found.": "Подарок не найден.",
  "Too many requests. Please slow down.": "Слишком много запросов. Попробуйте позже.",
  "A valid X-Owner-Key header is required.": "Не удалось подтвердить доступ к архиву.",
  "Extra inputs are not permitted": "Сервер не принял одно из полей. Обновите страницу и попробуйте снова.",
};

function humanize(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  if (ERROR_MAP[text]) return ERROR_MAP[text];
  const cleaned = text.replace(/^Value error,\s*/i, "");
  if (/at most \d+ characters/i.test(cleaned)) {
    const limit = cleaned.match(/at most (\d+)/i);
    return limit ? `Слишком длинно: не больше ${limit[1]} символов.` : "Слишком длинный текст.";
  }
  return cleaned;
}

function describeError(status, data) {
  const detail = data && data.detail;
  if (Array.isArray(detail)) {
    const messages = detail.map((item) => humanize(item && item.msg)).filter(Boolean);
    if (messages.length) return messages[0];
  } else if (typeof detail === "string") {
    const message = humanize(detail);
    if (message) return message;
  }

  switch (status) {
    case 401: return "Не удалось подтвердить доступ к архиву.";
    case 404: return "Подарок не найден.";
    case 413: return "Послание слишком большое.";
    case 429: return "Слишком много запросов. Попробуйте позже.";
    case 500: return "Сервер не смог обработать запрос.";
    default: return "Что-то пошло не так. Попробуйте ещё раз.";
  }
}

async function request(path, { method = "GET", body, auth = false, timeout = 15000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth) headers["X-Owner-Key"] = getOwnerKey();

  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
    });

    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = null; }
    }

    if (!response.ok) {
      throw new ApiError(
        response.status,
        describeError(response.status, data),
        response.headers.get("Retry-After"),
      );
    }
    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error && error.name === "AbortError") {
      throw new ApiError(0, "Сервер не ответил вовремя. Попробуйте ещё раз.");
    }
    const hint = !API_BASE && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)
      ? " Проверьте адрес API в config.js."
      : "";
    throw new ApiError(0, `Не удалось связаться с сервером.${hint}`);
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  getConfig: () => request("/api/config", { timeout: 8000 }),
  createGift: (payload) => request("/api/gifts", { method: "POST", body: payload, auth: true }),
  getGift: (id) => request(`/api/gifts/${encodeURIComponent(id)}`),
  getMemories: () => request("/api/memories", { auth: true }),
};

export function giftUrl(id) {
  return `${location.origin}/gift/${encodeURIComponent(id)}`;
}
