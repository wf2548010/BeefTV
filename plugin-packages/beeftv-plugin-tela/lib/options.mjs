import { framesFromDuration } from "./frames.mjs";
import { assertRefLimits, collectVideoAudioRefs } from "./media.mjs";

const TOP_LEVEL_KEYS = [
  "seed",
  "audio",
  "sampler",
  "steps",
  "cfg",
  "crf",
  "pix_fmt",
  "window_frames",
  "window_overlap",
  "window_blend",
  "window_rope",
  "remake",
  "pins",
  "keyframe_until",
];

const OPTION_KEYS = ["refmod", "canvas", "mask", "denoise"];

const BLOCKED_OPTION_KEYS = new Set([
  "reset",
  "device",
  "models",
  "spill_dir",
  "ram_budget",
  "shots",
  "storyboard",
  "preset",
  "quant",
]);

function isBlockedKey(key) {
  return BLOCKED_OPTION_KEYS.has(String(key).trim().toLowerCase());
}

function telaOptions(request) {
  const tela = request?.providerOptions?.tela;
  return tela && typeof tela === "object" ? tela : {};
}

function optionKey(entry) {
  const text = String(entry);
  const eq = text.indexOf("=");
  return (eq === -1 ? text : text.slice(0, eq)).trim();
}

function remakeActive(value) {
  if (value == null || value === false) return false;
  const text = String(value).trim().toLowerCase();
  return text !== "" && text !== "off" && text !== "none" && text !== "0" && text !== "false";
}

export function buildTelaImageOptions(request) {
  const tela = telaOptions(request);
  const options = [];
  const seen = new Set();
  for (const key of OPTION_KEYS) {
    const value = tela[key];
    if (value === undefined || value === null || isBlockedKey(key)) continue;
    options.push(`${key}=${value}`);
    seen.add(key);
  }
  const extra = Array.isArray(tela.options) ? tela.options : [];
  for (const entry of extra) {
    if (entry == null || entry === "") continue;
    const key = optionKey(entry);
    if (isBlockedKey(key) || seen.has(key)) continue;
    options.push(String(entry));
    seen.add(key);
  }
  return options;
}

export function buildTelaVideoFields(request) {
  const tela = telaOptions(request);
  const packed = collectVideoAudioRefs(request);
  assertRefLimits({
    images: packed.imageRefs.length,
    videos: packed.videoRefs.length,
    audios: packed.audioRefs.length,
  });

  const visualRefs = remakeActive(tela.remake)
    ? [...packed.videoRefs, ...packed.imageRefs]
    : [...packed.imageRefs, ...packed.videoRefs];
  const refs = [...visualRefs, ...packed.audioRefs];

  const body = {};
  if (request?.model !== undefined) body.model = request.model;
  if (request?.prompt !== undefined) body.prompt = request.prompt;
  body.frames = Number.isFinite(tela.frames) ? tela.frames : framesFromDuration(request?.duration);
  if (refs.length > 0) body.refs = refs;
  if (packed.firstFrame !== undefined) body.first_frame = packed.firstFrame;
  if (packed.lastFrame !== undefined) body.last_frame = packed.lastFrame;

  for (const key of TOP_LEVEL_KEYS) {
    const value = tela[key];
    if (value === undefined || value === null || isBlockedKey(key)) continue;
    body[key] = value;
  }

  const options = buildTelaImageOptions(request);
  if (options.length > 0) body.options = options;
  return body;
}
