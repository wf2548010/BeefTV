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

// BeefTV profiles are one capability each. Tela checkpoints often advertise
// image+video together, so expand into one catalog row per BeefTV media type.
// Audio is omitted: this provider only declares image and video.
const MEDIA_CAPABILITIES = ["image", "video"];

function capabilitiesOf(item) {
  const caps = item?.capabilities;
  if (!caps || typeof caps !== "object") return [];
  return MEDIA_CAPABILITIES.filter((name) => caps[name] === true);
}

// Tela serve expects integer DiT weights (I8). FP8 / generic "safetensors"
// checkpoints surface as dtype mismatches at generate time, so keep them out
// of the BeefTV catalog. Missing format stays allowed for older Tela builds.
function isRuntimeCompatibleCheckpoint(item) {
  const format = String(item?.format ?? "").trim().toUpperCase();
  const id = String(item?.id ?? "").toLowerCase();
  if (/fp8|f8_e4m3|float8/.test(id)) return false;
  if (!format) return true;
  if (/^(INT|I)\d+$/.test(format)) return true;
  if (/FP8|F8|FLOAT8|E4M3/.test(format)) return false;
  if (format === "SAFETENSORS") return false;
  return true;
}

export async function listModels(ctx) {
  try {
    const response = await telaFetch(ctx, "/v1/models");
    if (!response?.ok) throw new Error(MODELS_UNREADABLE);
    const body = await response.json();
    if (!body || !Array.isArray(body.data)) throw new Error(MODELS_UNREADABLE);
    return body.data.flatMap((item) => {
      if (!item || typeof item.id !== "string" || !item.id.trim()) return [];
      if (!isRuntimeCompatibleCheckpoint(item)) return [];
      const id = item.id.trim();
      const displayName = id.endsWith(".safetensors") ? id.slice(0, -".safetensors".length) : id;
      const capabilities = capabilitiesOf(item);
      if (capabilities.length === 0) return [{ id, displayName }];
      return capabilities.map((capability) => ({ id, displayName, capability }));
    });
  } catch (err) {
    if (err instanceof Error && err.message === MODELS_UNREADABLE) throw err;
    throw new Error(MODELS_UNREADABLE);
  }
}
