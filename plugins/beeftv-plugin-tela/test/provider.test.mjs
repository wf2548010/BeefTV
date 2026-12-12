import assert from "node:assert/strict";
import test from "node:test";
import { models, query, submit } from "../provider.mjs";

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function ctx(fetchImpl) {
  return {
    config: { baseUrl: "http://127.0.0.1:8765", apiKey: "secret" },
    signal: AbortSignal.timeout(1000),
    fetchImpl,
  };
}

function router(routes) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const method = init?.method || "GET";
    calls.push({ url, method });
    const path = new URL(url).pathname;
    const handler = routes[`${method} ${path}`] || routes[path];
    if (!handler) throw new Error(`unexpected ${method} ${path}`);
    return handler(url, init);
  };
  return { calls, fetchImpl };
}

const healthOk = () =>
  jsonResponse({ ok: true, gpu: "Test GPU", vram_free_mb: 1000, vram_total_mb: 8000 });

test("submit fails with the health message and does not create a job", async () => {
  const { calls, fetchImpl } = router({
    "/health": async () => {
      throw new Error("connect ECONNREFUSED http://127.0.0.1:8765");
    },
  });
  const result = await submit({ capability: "video", model: "m", prompt: "p" }, ctx(fetchImpl));
  assert.deepEqual(calls.map((call) => call.url), ["http://127.0.0.1:8765/health"]);
  assert.equal(result.status, "failed");
  assert.equal(result.message, "无法连接 Tela，请确认已启动 tela serve，并检查地址与防火墙设置。");
  assert.equal(result.message.includes("http"), false);
  assert.equal("result" in result, false);
});

test("submit routes video requests after a healthy check", async () => {
  const { calls, fetchImpl } = router({
    "/health": healthOk,
    "POST /v1/videos": () => jsonResponse({ id: "vid_001", status: "queued" }, 202),
    "POST /v1/images/generations": () => jsonResponse({ data: [{ url: "http://127.0.0.1:8765/v1/images/x/content" }] }),
  });
  const byCapability = await submit(
    { capability: "video", model: "minimax-h3.safetensors", prompt: "walk", duration: 5 },
    ctx(fetchImpl),
  );
  const byDuration = await submit({ model: "m", prompt: "p", duration: 3 }, ctx(fetchImpl));
  const byVideos = await submit(
    { model: "m", prompt: "p", videos: [{ dataUrl: "data:video/mp4;base64,v" }] },
    ctx(fetchImpl),
  );
  const byOperation = await submit({ model: "m", prompt: "p", operation: "reference_video" }, ctx(fetchImpl));
  assert.equal(byCapability.status, "processing");
  assert.equal(byCapability.taskId, "vid_001");
  assert.equal(byDuration.status, "processing");
  assert.equal(byVideos.status, "processing");
  assert.equal(byOperation.status, "processing");
  assert.equal(calls.filter((call) => call.url.endsWith("/v1/videos")).length, 4);
  assert.equal(calls.some((call) => call.url.endsWith("/v1/images/generations")), false);
});

test("submit treats an empty videos array as image", async () => {
  const { calls, fetchImpl } = router({
    "/health": healthOk,
    "POST /v1/images/generations": () =>
      jsonResponse({ data: [{ url: "http://127.0.0.1:8765/v1/images/x/content" }] }),
    "POST /v1/videos": () => jsonResponse({ id: "vid_should_not", status: "queued" }, 202),
  });
  const result = await submit({ model: "m", prompt: "portrait", videos: [] }, ctx(fetchImpl));
  assert.equal(result.status, "succeeded");
  assert.equal(result.result.images[0].url, "http://127.0.0.1:8765/v1/images/x/content");
  assert.equal(calls.filter((call) => call.url.endsWith("/v1/videos")).length, 0);
  assert.equal(calls.filter((call) => call.url.endsWith("/v1/images/generations")).length, 1);
});

test("submit routes image requests when the request is not video", async () => {
  const { calls, fetchImpl } = router({
    "/health": healthOk,
    "POST /v1/images/generations": () =>
      jsonResponse({ data: [{ url: "http://127.0.0.1:8765/v1/images/x/content" }] }),
    "POST /v1/videos": () => jsonResponse({ id: "vid_should_not", status: "queued" }, 202),
  });
  const result = await submit(
    { capability: "image", model: "m", prompt: "portrait", duration: 5 },
    ctx(fetchImpl),
  );
  const plain = await submit({ model: "m", prompt: "portrait", operation: "text_to_image" }, ctx(fetchImpl));
  assert.equal(result.status, "succeeded");
  assert.equal(result.result.images[0].url, "http://127.0.0.1:8765/v1/images/x/content");
  assert.equal(plain.status, "succeeded");
  assert.equal(calls.filter((call) => call.url.endsWith("/v1/videos")).length, 0);
  assert.equal(calls.filter((call) => call.url.endsWith("/v1/images/generations")).length, 2);
});

test("query delegates to the video poll", async () => {
  const { calls, fetchImpl } = router({
    "/v1/videos/vid_001": () => jsonResponse({ id: "vid_001", status: "in_progress", progress: 40 }),
  });
  const result = await query("vid_001", { model: "m", prompt: "p" }, ctx(fetchImpl));
  assert.deepEqual(result, { taskId: "vid_001", status: "processing" });
  assert.deepEqual(calls, [{ url: "http://127.0.0.1:8765/v1/videos/vid_001", method: "GET" }]);
});

test("models lists tela checkpoints", async () => {
  const { calls, fetchImpl } = router({
    "/v1/models": () =>
      jsonResponse({
        data: [{ id: "minimax-h3.safetensors", capabilities: { video: true } }],
      }),
  });
  const listed = await models(ctx(fetchImpl));
  assert.deepEqual(listed, [
    { id: "minimax-h3.safetensors", displayName: "minimax-h3", capability: "video" },
  ]);
  assert.deepEqual(calls, [{ url: "http://127.0.0.1:8765/v1/models", method: "GET" }]);
});
