const DEFAULT_BASE_URL = "http://127.0.0.1:8765";

export function normalizeBaseUrl(url) {
  const trimmed = typeof url === "string" ? url.trim() : "";
  if (!trimmed) return DEFAULT_BASE_URL;
  return trimmed.replace(/\/+$/, "");
}
