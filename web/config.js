/*
 * Memento runtime configuration.
 *
 * Local development: leave apiBase empty and start `python3 web/serve.py`;
 * the dev server proxies /api to the FastAPI process on port 8000.
 *
 * Cloudflare Pages: point apiBase at the public Cloudflare Tunnel hostname,
 * for example "https://api.memento.example".
 */
window.MEMENTO_CONFIG = {
  apiBase: "",
};
