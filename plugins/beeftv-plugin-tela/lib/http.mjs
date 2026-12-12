import { normalizeBaseUrl } from "./base-url.mjs";

const UNREACHABLE = "无法连接 Tela，请确认已启动 tela serve，并检查地址与防火墙设置。";
const MODELS_UNREADABLE = "无法读取 Tela 模型列表，请确认已启动 tela serve，或手动填写模型 ID。";

function bodyLength(body) {
  if (typeof body === "string") return Buffer.byteLength(body);
  if (Buffer.isBuffer(body)) return body.length;
  if (body instanceof Uint8Array) return body.byteLength;
  return undefined;
}

export async function telaFetch(ctx, path, init = {}) {
  const base = normalizeBaseUrl(ctx?.config?.baseUrl);
  const suffix = String(path || "").startsWith("/") ? String(path) : `/${path}`;
  const headers = new Headers(init.headers || undefined);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  const method = init.method || "GET";
  if (String(method).toUpperCase() === "POST" && init.body != null) {
    if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    const length = bodyLength(init.body);
    if (length !== undefined) headers.set("Content-Length", String(length));
  }
  const apiKey = typeof ctx?.config?.apiKey === "string" ? ctx.config.apiKey.trim() : "";
  if (apiKey && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${apiKey}`);
  const fetchImpl = ctx?.fetchImpl || globalThis.fetch;
  return fetchImpl(`${base}${suffix}`, {
    ...init,
    headers,
    signal: ctx?.signal ?? init.signal,
  });
}

function summarizeHealth(body) {
  if (!body || typeof body !== "object") return undefined;
  const parts = [];
  if (typeof body.gpu === "string" && body.gpu.trim()) parts.push(body.gpu.trim());
  const free = body.vram_free_mb;
  const total = body.vram_total_mb;
  if (Number.isFinite(free) && Number.isFinite(total)) {
    parts.push(`显存空闲 ${free}/${total} MB`);
  }
  return parts.length ? parts.join(" · ") : undefined;
}

export async function fetchHealth(ctx) {
  try {
    const response = await telaFetch(ctx, "/health");
    if (!response?.ok) return { ok: false, message: UNREACHABLE };
    const body = await response.json();
    const summary = summarizeHealth(body);
    return summary ? { ok: true, summary } : { ok: true };
  } catch {
    return { ok: false, message: UNREACHABLE };
  }
}

function capabilityOf(item) {
  const caps = item?.capabilities;
  if (!caps || typeof caps !== "object") return undefined;
  if (caps.video === true) return "video";
  if (caps.image === true) return "image";
  if (caps.audio === true) return "audio";
  return undefined;
}

export async function listModels(ctx) {
  try {
    const response = await telaFetch(ctx, "/v1/models");
    if (!response?.ok) throw new Error(MODELS_UNREADABLE);
    const body = await response.json();
    if (!body || !Array.isArray(body.data)) throw new Error(MODELS_UNREADABLE);
    return body.data.flatMap((item) => {
      if (!item || typeof item.id !== "string" || !item.id.trim()) return [];
      const id = item.id.trim();
      const model = {
        id,
        displayName: id.endsWith(".safetensors") ? id.slice(0, -".safetensors".length) : id,
      };
      const capability = capabilityOf(item);
      if (capability) model.capability = capability;
      return [model];
    });
  } catch (err) {
    if (err instanceof Error && err.message === MODELS_UNREADABLE) throw err;
    throw new Error(MODELS_UNREADABLE);
  }
}
