import { telaFetch } from "./http.mjs";
import { assertRefLimits, collectImageRefs } from "./media.mjs";
import { buildTelaImageOptions } from "./options.mjs";

const UNREACHABLE = "无法连接 Tela，请确认已启动 tela serve，并检查地址与防火墙设置。";
const IMAGE_FAILED = "图片生成失败，请检查模型、提示词与参数后重试。";
const NO_URL = "图片生成未返回可下载地址。";

const LOCAL_MESSAGES = new Set([
  "缺少可用的参考素材内容",
  "参考图最多 9 张，请减少后重试",
  "参考视频最多 16 条，请减少后重试",
  "参考音频最多 16 条，请减少后重试",
]);

function sizeOf(request) {
  for (const value of [request?.aspectRatio, request?.resolution]) {
    if (typeof value !== "string") continue;
    const match = value.trim().match(/^(\d+)[xX](\d+)$/);
    if (match) return `${match[1]}x${match[2]}`;
  }
  return undefined;
}

function seedOf(request) {
  const seed = request?.providerOptions?.tela?.seed;
  if (typeof seed === "number" && Number.isInteger(seed)) return seed;
  if (typeof seed === "string" && /^-?\d+$/.test(seed.trim())) return Number(seed.trim());
  return undefined;
}

function optionName(entry) {
  const text = String(entry);
  const eq = text.indexOf("=");
  return (eq === -1 ? text : text.slice(0, eq)).trim();
}

function hasCanvasOrMask(options) {
  return options.some((entry) => {
    const name = optionName(entry);
    return name === "canvas" || name === "mask";
  });
}

function imageRefs(request) {
  const collected = collectImageRefs(request);
  const refs = [...collected.refs];
  if (collected.firstFrame) refs.push(collected.firstFrame);
  if (collected.lastFrame) refs.push(collected.lastFrame);
  assertRefLimits({ images: refs.length, videos: 0, audios: 0 });
  return refs;
}

function buildBody(request, refs, options) {
  const body = { response_format: "url" };
  if (request?.model !== undefined) body.model = request.model;
  if (request?.prompt !== undefined) body.prompt = request.prompt;
  const size = sizeOf(request);
  if (size !== undefined) body.size = size;
  const seed = seedOf(request);
  if (seed !== undefined) body.seed = seed;
  if (options.length > 0) body.options = options;
  if (refs.length > 0) {
    body.refs = refs;
    body.image = refs.length === 1 ? refs[0] : refs;
  }
  return body;
}

function containsAddress(text) {
  return /https?:\/\//i.test(text) || /\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(text) || /:\d{2,5}\b/.test(text);
}

function failureText(detail) {
  const text = String(detail || "").trim();
  if (!text || containsAddress(text)) return IMAGE_FAILED;
  return `图片生成失败：${text}`;
}

async function errorDetail(response) {
  try {
    const body = await response.json();
    const message = body?.error?.message ?? body?.message;
    return typeof message === "string" ? message : "";
  } catch {
    return "";
  }
}

function succeeded(payload) {
  const images = [];
  const data = Array.isArray(payload?.data) ? payload.data : [];
  for (const item of data) {
    if (typeof item?.url === "string" && item.url) images.push({ url: item.url });
  }
  if (images.length === 0) return { status: "failed", message: NO_URL };
  return { status: "succeeded", result: { images } };
}

export async function submitImage(request, ctx) {
  let path;
  let body;
  try {
    const refs = imageRefs(request);
    const options = buildTelaImageOptions(request);
    const edit = refs.length > 0 || hasCanvasOrMask(options);
    path = edit ? "/v1/images/edits" : "/v1/images/generations";
    body = buildBody(request, refs, options);
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (LOCAL_MESSAGES.has(message) && !containsAddress(message)) {
      return { status: "failed", message };
    }
    return { status: "failed", message: IMAGE_FAILED };
  }

  let response;
  try {
    response = await telaFetch(ctx, path, { method: "POST", body: JSON.stringify(body) });
  } catch {
    return { status: "failed", message: UNREACHABLE };
  }
  if (!response?.ok) return { status: "failed", message: failureText(await errorDetail(response)) };

  try {
    return succeeded(await response.json());
  } catch {
    return { status: "failed", message: NO_URL };
  }
}
