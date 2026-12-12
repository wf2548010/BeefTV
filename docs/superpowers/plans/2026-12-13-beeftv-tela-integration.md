# BeefTV Tela Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `plugins/beeftv-plugin-tela` so BeefTV custom channels can generate images/videos against local or remote `tela serve`, including RefMod、Remake、shots、windowing via `providerOptions.tela`.

**Architecture:** One JS module provider (`capabilities: ["image","video"]`) runs in plugin-host. Pure helpers under `lib/` map BeefTV `GenerationRequest` → Tela HTTP (`/v1/images/*`, `/v1/videos`). Users start `tela serve` themselves; default Base URL `http://127.0.0.1:8765`.

**Tech Stack:** Node ESM (`.mjs`), `fetch`, BeefTV plugin SDK contracts (`submit`/`query`/`models`), `node --test` for unit tests, `beeftv plugin validate` / `plugin try` for offline checks.

## Global Constraints

- Package path: `plugins/beeftv-plugin-tela/`
- Provider id: `tela`
- Auth: `none` (optional empty key); Base URL default `http://127.0.0.1:8765`
- Do not start/stop/install the Tela binary
- Do not route through ComfyUI
- Do not add a built-in Go channel
- Tela-only knobs live under `request.providerOptions.tela` and map to Tela top-level fields / `options: ["key=value"]`
- Duration → frames: `frames = max(5, round(seconds * 24))` when `providerOptions.tela.frames` is absent
- Locked options keys (from `tela/skills/tela/tasks/serve.md`): top-level `frames`, `size`, `seed`, `audio`, `window_frames`, `window_overlap`, `window_blend`, `window_rope`, `first_frame`, `last_frame`, `remake`, `pins`, `keyframe_until`, `options[]`; options strings include `refmod=…`, `canvas=…`, `mask=…`, `denoise=…`, `shots=…`, `preset=…`
- Media over HTTP: prefer `data:` URI or raw base64 in `refs` (never rely on absolute paths the remote GPU cannot read)
- User-facing `message` must not include raw URLs
- Spec: `docs/superpowers/specs/2026-12-13-beeftv-tela-integration-design.md`

## File Structure

```
plugins/beeftv-plugin-tela/
  package.json
  README.md
  provider.mjs
  lib/base-url.mjs
  lib/frames.mjs
  lib/media.mjs
  lib/options.mjs
  lib/http.mjs
  lib/image.mjs
  lib/video.mjs
  test/frames.test.mjs
  test/media.test.mjs
  test/options.test.mjs
  test/image.test.mjs
  test/video.test.mjs
  test/provider.test.mjs
```

---

### Task 1: Scaffold plugin + frames helper (TDD)

**Files:**
- Create: `plugins/beeftv-plugin-tela/package.json`
- Create: `plugins/beeftv-plugin-tela/lib/frames.mjs`
- Create: `plugins/beeftv-plugin-tela/test/frames.test.mjs`

**Interfaces:**
- Produces: `export function framesFromDuration(seconds: number | string | undefined): number`
- Produces: package name `beeftv-plugin-tela`, provider id `tela`, `module: "./provider.mjs"` (stub added in Task 6)

- [ ] **Step 1: Write the failing test**

```js
// plugins/beeftv-plugin-tela/test/frames.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { framesFromDuration } from "../lib/frames.mjs";

test("maps BeefTV seconds to Tela frames at 24fps with floor 5", () => {
  assert.equal(framesFromDuration(5), 120);
  assert.equal(framesFromDuration("10"), 240);
  assert.equal(framesFromDuration(0.1), 5);
  assert.equal(framesFromDuration(undefined), 73);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `rtk node --test plugins/beeftv-plugin-tela/test/frames.test.mjs`  
Expected: FAIL (module not found)

- [ ] **Step 3: Write minimal implementation + package.json**

```js
// plugins/beeftv-plugin-tela/lib/frames.mjs
export function framesFromDuration(seconds) {
  if (seconds === undefined || seconds === null || seconds === "") return 73;
  const n = Number(seconds);
  if (!Number.isFinite(n)) return 73;
  return Math.max(5, Math.round(n * 24));
}
```

```json
{
  "name": "beeftv-plugin-tela",
  "version": "0.1.0",
  "description": "Connect BeefTV to local or remote tela serve for MiniMax-H3 image and video.",
  "type": "module",
  "keywords": ["beeftv-plugin"],
  "author": "BeefTV Contributors",
  "beeftv": {
    "name": "Tela",
    "permissions": ["generation.run", "media.read"],
    "configuration": {
      "fields": [
        {
          "name": "baseUrl",
          "type": "url",
          "label": "Tela Base URL",
          "required": true,
          "default": "http://127.0.0.1:8765",
          "description": "Address of tela serve. Start tela yourself; BeefTV only connects."
        },
        {
          "name": "apiKey",
          "type": "secret",
          "label": "API Key",
          "required": false,
          "description": "Optional. Leave empty for typical local tela serve."
        }
      ]
    },
    "contributes": {
      "providers": [
        {
          "id": "tela",
          "label": "Tela",
          "module": "./provider.mjs",
          "capabilities": ["image", "video"],
          "scopes": ["user.custom-channel", "canvas", "creation", "agent"],
          "baseUrl": "http://127.0.0.1:8765",
          "requiresPublicMediaUrls": false,
          "auth": { "type": "none" }
        }
      ]
    }
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `rtk node --test plugins/beeftv-plugin-tela/test/frames.test.mjs`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
rtk git add plugins/beeftv-plugin-tela/package.json plugins/beeftv-plugin-tela/lib/frames.mjs plugins/beeftv-plugin-tela/test/frames.test.mjs
rtk git commit -m "$(cat <<'EOF'
feat(tela): scaffold plugin and duration-to-frames helper

EOF
)"
```

---

### Task 2: Media packing (roles → Tela refs)

**Files:**
- Create: `plugins/beeftv-plugin-tela/lib/media.mjs`
- Create: `plugins/beeftv-plugin-tela/test/media.test.mjs`

**Interfaces:**
- Consumes: BeefTV `MediaReference` shapes (`url` | `dataUrl`, `role`)
- Produces:
  - `export function mediaToRef(media): string` — data URI or URL string for Tela `refs`
  - `export function collectImageRefs(request): { refs: string[], firstFrame?: string, lastFrame?: string }`
  - `export function collectVideoAudioRefs(request): { imageRefs: string[], videoRefs: string[], audioRefs: string[] }`
  - `export function assertRefLimits(counts): void` throws Error with Chinese message if over 9/16/16

- [ ] **Step 1: Write the failing test**

```js
import assert from "node:assert/strict";
import test from "node:test";
import { mediaToRef, collectImageRefs, assertRefLimits } from "../lib/media.mjs";

test("prefers dataUrl over url", () => {
  assert.equal(mediaToRef({ dataUrl: "data:image/png;base64,aaa", url: "http://x" }), "data:image/png;base64,aaa");
});

test("splits first/last frame roles from reference images", () => {
  const out = collectImageRefs({
    images: [
      { role: "first_frame", dataUrl: "data:image/png;base64,f" },
      { role: "last_frame", dataUrl: "data:image/png;base64,l" },
      { role: "reference_image", dataUrl: "data:image/png;base64,r" },
    ],
  });
  assert.equal(out.firstFrame, "data:image/png;base64,f");
  assert.equal(out.lastFrame, "data:image/png;base64,l");
  assert.deepEqual(out.refs, ["data:image/png;base64,r"]);
});

test("rejects too many image refs", () => {
  assert.throws(() => assertRefLimits({ images: 10, videos: 0, audios: 0 }), /参考图/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `rtk node --test plugins/beeftv-plugin-tela/test/media.test.mjs`  
Expected: FAIL

- [ ] **Step 3: Write minimal implementation**

```js
// plugins/beeftv-plugin-tela/lib/media.mjs
export function mediaToRef(media) {
  const value = media?.dataUrl || media?.url;
  if (!value) throw new Error("缺少可用的参考素材内容");
  return value;
}

export function collectImageRefs(request) {
  const refs = [];
  let firstFrame;
  let lastFrame;
  for (const item of request?.images || []) {
    const ref = mediaToRef(item);
    if (item.role === "first_frame") firstFrame = ref;
    else if (item.role === "last_frame") lastFrame = ref;
    else refs.push(ref);
  }
  return { refs, firstFrame, lastFrame };
}

export function collectVideoAudioRefs(request) {
  const image = collectImageRefs(request);
  const videoRefs = (request?.videos || []).map(mediaToRef);
  const audioRefs = (request?.audios || []).map(mediaToRef);
  return {
    imageRefs: image.refs,
    firstFrame: image.firstFrame,
    lastFrame: image.lastFrame,
    videoRefs,
    audioRefs,
  };
}

export function assertRefLimits({ images = 0, videos = 0, audios = 0 }) {
  if (images > 9) throw new Error("参考图最多 9 张，请减少后重试");
  if (videos > 16) throw new Error("参考视频最多 16 条，请减少后重试");
  if (audios > 16) throw new Error("参考音频最多 16 条，请减少后重试");
}
```

- [ ] **Step 4: Run tests**

Run: `rtk node --test plugins/beeftv-plugin-tela/test/media.test.mjs`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
rtk git add plugins/beeftv-plugin-tela/lib/media.mjs plugins/beeftv-plugin-tela/test/media.test.mjs
rtk git commit -m "$(cat <<'EOF'
feat(tela): pack BeefTV media roles into Tela refs

EOF
)"
```

---

### Task 3: Options builder (`providerOptions.tela` → Tela body fields)

**Files:**
- Create: `plugins/beeftv-plugin-tela/lib/options.mjs`
- Create: `plugins/beeftv-plugin-tela/test/options.test.mjs`

**Interfaces:**
- Consumes: `request.providerOptions.tela` object
- Produces: `export function buildTelaVideoFields(request): Record<string, unknown>` merging prompt/model/frames/refs with advanced fields
- Produces: `export function buildTelaImageOptions(request): string[]` for canvas/mask/denoise/refmod

Locked `tela` option keys copied into top-level when present:  
`seed`, `audio`, `sampler`, `steps`, `cfg`, `quant`, `crf`, `pix_fmt`, `window_frames`, `window_overlap`, `window_blend`, `window_rope`, `remake`, `pins`, `keyframe_until`, `shots`  
String options array built from: `refmod`, `canvas`, `mask`, `denoise`, `preset`, plus any `options` array already provided.

- [ ] **Step 1: Write the failing test**

```js
import assert from "node:assert/strict";
import test from "node:test";
import { buildTelaVideoFields, buildTelaImageOptions } from "../lib/options.mjs";

test("maps duration and remake/window/refmod", () => {
  const body = buildTelaVideoFields({
    model: "minimax-h3.safetensors",
    prompt: "walk",
    duration: 5,
    images: [{ role: "first_frame", dataUrl: "data:image/png;base64,f" }],
    videos: [{ dataUrl: "data:video/mp4;base64,v" }],
    providerOptions: {
      tela: {
        remake: "on",
        window_frames: 124,
        window_overlap: 22,
        window_blend: "warmup:4:5",
        refmod: "dama:1.0:1",
        audio: "forced",
        seed: 42,
      },
    },
  });
  assert.equal(body.frames, 120);
  assert.equal(body.first_frame, "data:image/png;base64,f");
  assert.deepEqual(body.refs, ["data:video/mp4;base64,v"]);
  assert.equal(body.remake, "on");
  assert.equal(body.window_frames, 124);
  assert.ok(body.options.includes("refmod=dama:1.0:1"));
  assert.equal(body.audio, "forced");
  assert.equal(body.seed, 42);
});

test("image options carry canvas mask denoise", () => {
  const options = buildTelaImageOptions({
    providerOptions: { tela: { canvas: "data:image/png;base64,c", mask: "data:image/png;base64,m:feather=12", denoise: 0.8 } },
  });
  assert.deepEqual(options, [
    "canvas=data:image/png;base64,c",
    "mask=data:image/png;base64,m:feather=12",
    "denoise=0.8",
  ]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `rtk node --test plugins/beeftv-plugin-tela/test/options.test.mjs`  
Expected: FAIL

- [ ] **Step 3: Implement `lib/options.mjs`** using `framesFromDuration` + `collectVideoAudioRefs` / `assertRefLimits`. If `providerOptions.tela.frames` is a finite number, use it instead of duration mapping. Put video refs + leftover image refs into `refs` (guide video first when remake). Explicit `first_frame`/`last_frame` top-level when set. Never put blocked keys `reset|device|models|spill_dir|ram_budget` into options.

- [ ] **Step 4: Run tests**

Run: `rtk node --test plugins/beeftv-plugin-tela/test/options.test.mjs`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
rtk git add plugins/beeftv-plugin-tela/lib/options.mjs plugins/beeftv-plugin-tela/test/options.test.mjs
rtk git commit -m "$(cat <<'EOF'
feat(tela): map providerOptions.tela into HTTP body fields

EOF
)"
```

---

### Task 4: HTTP helpers + health/models

**Files:**
- Create: `plugins/beeftv-plugin-tela/lib/base-url.mjs`
- Create: `plugins/beeftv-plugin-tela/lib/http.mjs`
- Create: `plugins/beeftv-plugin-tela/test/provider-health.test.mjs` (mock fetch via dependency injection)

**Interfaces:**
- `export function normalizeBaseUrl(url): string` — strip trailing slash; default `http://127.0.0.1:8765`
- `export async function telaFetch(ctx, path, init): Response` — JSON headers, optional Bearer if `ctx.config.apiKey`, always set Content-Length for POST bodies (Buffer/string), honor `ctx.signal`
- `export async function fetchHealth(ctx): { ok: boolean, summary?: string, message?: string }`
- `export async function listModels(ctx): Array<{ id, displayName?, capability? }>` from `GET /v1/models`

- [ ] **Step 1: Write failing tests** for normalizeBaseUrl and listModels with injected `fetchImpl`

- [ ] **Step 2: Run to verify fail**

- [ ] **Step 3: Implement helpers**

Health failure message (no URL in text):  
`无法连接 Tela，请确认已启动 tela serve，并检查地址与防火墙设置。`

- [ ] **Step 4: Run tests PASS**

- [ ] **Step 5: Commit**

```bash
rtk git commit -m "$(cat <<'EOF'
feat(tela): add HTTP client, health check, and model listing

EOF
)"
```

---

### Task 5: Image submit/query (sync)

**Files:**
- Create: `plugins/beeftv-plugin-tela/lib/image.mjs`
- Create: `plugins/beeftv-plugin-tela/test/image.test.mjs`
- Modify later: `provider.mjs`

**Interfaces:**
- `export async function submitImage(request, ctx): GenerationTaskState`
  - No refs / no edit options → `POST /v1/images/generations` with `{ model, prompt, size?, seed?, options? }`, `response_format: "url"`
  - Has refs or canvas/mask → `POST /v1/images/edits` (JSON with `refs` / `image` + options)
  - On success return `{ status: "succeeded", result: { images: [{ url }] } }` (sync; no taskId required)
  - On HTTP/logic failure return `{ status: "failed", message }` (Chinese, no URL)

- [ ] **Step 1: Write failing test** with mock fetch returning `{ data: [{ url: "http://127.0.0.1:8765/v1/images/x/content" }] }` — assert submitImage returns succeeded with that url path preserved for BeefTV download (same-origin OK)

- [ ] **Step 2: Run fail**

- [ ] **Step 3: Implement**

Size: use `request.aspectRatio` or `request.resolution` when already `WxH`; otherwise omit and let Tela default.

- [ ] **Step 4: PASS**

- [ ] **Step 5: Commit**

```bash
rtk git commit -m "$(cat <<'EOF'
feat(tela): submit synchronous image generations and edits

EOF
)"
```

---

### Task 6: Video submit/query lifecycle + provider entry

**Files:**
- Create: `plugins/beeftv-plugin-tela/lib/video.mjs`
- Create: `plugins/beeftv-plugin-tela/provider.mjs`
- Create: `plugins/beeftv-plugin-tela/test/video.test.mjs`
- Create: `plugins/beeftv-plugin-tela/test/provider.test.mjs`

**Interfaces:**
- `submitVideo(request, ctx)` → `{ taskId, status: "processing" }` after `POST /v1/videos` returns `{ id, status: "queued" }`
- `queryVideo(taskId, request, ctx)`:
  - `GET /v1/videos/{id}` → map `queued|in_progress` → `processing`; `completed` → fetch content URL `GET /v1/videos/{id}/content` as result video url (same host), then best-effort `DELETE /v1/videos/{id}`; `failed` → `{ status: "failed", message }`
- `provider.mjs`:

```js
import { submitImage } from "./lib/image.mjs";
import { queryVideo, submitVideo } from "./lib/video.mjs";
import { listModels, fetchHealth } from "./lib/http.mjs";

export async function submit(request, ctx) {
  const health = await fetchHealth(ctx);
  if (!health.ok) return { status: "failed", message: health.message };
  const capability = request.capability || (request.videos || request.duration || request.operation?.includes("video") ? "video" : "image");
  if (capability === "video") return submitVideo(request, ctx);
  return submitImage(request, ctx);
}

export async function query(taskId, request, ctx) {
  return queryVideo(taskId, request, ctx);
}

export async function models(ctx) {
  return listModels(ctx);
}
```

- [ ] **Step 1: Write failing tests** for submit→queued, query processing, query completed+delete, query failed

- [ ] **Step 2: Run fail**

- [ ] **Step 3: Implement video.mjs + provider.mjs**

- [ ] **Step 4: Run all plugin tests**

Run: `rtk node --test plugins/beeftv-plugin-tela/test/*.test.mjs`  
Expected: all PASS

- [ ] **Step 5: Validate plugin package**

Run (from repo, with local `beeftv` if present):  
`rtk /Users/wangfei/Desktop/comfy/BeefTV/.local/bin/beeftv plugin validate ./plugins/beeftv-plugin-tela`  
Expected: OK / no schema errors

- [ ] **Step 6: Commit**

```bash
rtk git commit -m "$(cat <<'EOF'
feat(tela): wire image and async video provider module

EOF
)"
```

---

### Task 7: README + install/try docs

**Files:**
- Create: `plugins/beeftv-plugin-tela/README.md`
- Modify: `docs/superpowers/specs/2026-12-13-beeftv-tela-integration-design.md` only if install path wording needs a one-line pointer (optional; prefer README only)

**README must include:**
1. Start `tela serve` yourself
2. In BeefTV → 模型配置 → 添加模型服务 → 选插件「Tela」→ Base URL default / remote
3. 测试连接 / 读取模型
4. Advanced: set `providerOptions.tela` keys (`refmod`, `remake`, `window_frames`, `shots`, …)
5. Dev: `node --test plugins/beeftv-plugin-tela/test/*.test.mjs` and `beeftv plugin validate ./plugins/beeftv-plugin-tela`

- [ ] **Step 1: Write README**

- [ ] **Step 2: Commit**

```bash
rtk git commit -m "$(cat <<'EOF'
docs(tela): add install and providerOptions guide

EOF
)"
```

---

### Task 8: Manual acceptance checklist (no code)

**Files:** none (runbook in commit message / PR notes)

- [ ] **Step 1: Local** — `tela serve` on 8765; install plugin from `./plugins/beeftv-plugin-tela`; text-to-image once; first/last-frame video once; reference video once
- [ ] **Step 2: Remote** — point Base URL at remote GPU serve; repeat one image + one video (data URIs must work)
- [ ] **Step 3: Advanced smoke** — one request with `providerOptions.tela.refmod` or `window_frames` (skip if weights missing; document skip reason)
- [ ] **Step 4: Commit empty notes only if README needs “known gaps”; otherwise stop after checklist

---

## Spec coverage self-check

| Spec item | Task |
| --- | --- |
| Custom channel Base URL local+remote | 1, 4, 7 |
| User-managed tela process + health errors | 4, 6, 7 |
| Image generations/edits + canvas/mask | 3, 5 |
| Video async lifecycle | 6 |
| RefMod / Remake / shots / windowing | 3, 6, 7, 8 |
| Model list | 4, 6 |
| Ref limits + remote-safe media | 2 |
| Tests validate/try | 1–6 |
| No Go channel / no Comfy / no binary lifecycle | Global constraints |

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-12-13-beeftv-tela-integration.md`. Two execution options:

**1. Subagent-Driven (recommended)** — fresh subagent per task, review between tasks  
**2. Inline Execution** — execute in this session with executing-plans checkpoints  

Which approach?
