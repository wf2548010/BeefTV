import assert from "node:assert/strict";
import test from "node:test";
import { buildTelaVideoFields } from "../lib/options.mjs";
import { queryVideo, submitVideo } from "../lib/video.mjs";

function header(init, name) {
  const headers = init?.headers;
  if (!headers) return undefined;
  if (typeof headers.get === "function") return headers.get(name) ?? undefined;
  const key = Object.keys(headers).find((item) => item.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : undefined;
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function ctx(fetchImpl, baseUrl = "http://127.0.0.1:8765/") {
  return {
    config: { baseUrl, apiKey: " secret " },
    signal: AbortSignal.timeout(1000),
    fetchImpl,
  };
}

const request = {
  model: "minimax-h3.safetensors",
  prompt: "walk",
  duration: 5,
  images: [{ role: "first_frame", dataUrl: "data:image/png;base64,f" }],
  providerOptions: { tela: { seed: 42 } },
};

test("submitVideo posts queued jobs and returns processing", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ id: "vid_001", status: "queued" }, 202);
  };
  const result = await submitVideo(request, ctx(fetchImpl));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://127.0.0.1:8765/v1/videos");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(header(calls[0].init, "Content-Type"), "application/json");
  assert.equal(header(calls[0].init, "Authorization"), "Bearer secret");
  assert.deepEqual(JSON.parse(calls[0].init.body), buildTelaVideoFields(request));
  assert.deepEqual(result, { taskId: "vid_001", status: "processing" });
});

test("queryVideo maps queued and in_progress to processing", async () => {
  for (const status of ["queued", "in_progress"]) {
    const calls = [];
    const result = await queryVideo(
      "vid_001",
      request,
      ctx(async (url, init) => {
        calls.push({ url, method: init?.method || "GET" });
        return jsonResponse({ id: "vid_001", status, progress: 10 });
      }),
    );
    assert.deepEqual(calls, [{ url: "http://127.0.0.1:8765/v1/videos/vid_001", method: "GET" }]);
    assert.deepEqual(result, { taskId: "vid_001", status: "processing" });
    assert.equal("result" in result, false);
  }
});

test("queryVideo returns the same-host content url and does not delete", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init?.method || "GET" });
    if ((init?.method || "GET") === "DELETE") throw new Error("delete must not run");
    if (url.endsWith("/content")) return { ok: true, status: 200, json: async () => ({}) };
    return jsonResponse({ id: "vid_001", status: "completed" });
  };
  const result = await queryVideo("vid_001", request, ctx(fetchImpl, "http://10.0.0.8:8765/"));
  assert.deepEqual(calls.map((call) => `${call.method} ${call.url}`), [
    "GET http://10.0.0.8:8765/v1/videos/vid_001",
    "GET http://10.0.0.8:8765/v1/videos/vid_001/content",
  ]);
  assert.deepEqual(result, {
    taskId: "vid_001",
    status: "succeeded",
    result: { videos: [{ url: "http://10.0.0.8:8765/v1/videos/vid_001/content" }] },
  });
});

test("queryVideo throws on poll and content-probe network failures", async () => {
  await assert.rejects(
    () =>
      queryVideo(
        "vid_001",
        request,
        ctx(async () => {
          throw new Error("connect ECONNREFUSED");
        }),
      ),
    /ECONNREFUSED/,
  );

  const calls = [];
  await assert.rejects(
    () =>
      queryVideo(
        "vid_001",
        request,
        ctx(async (url, init) => {
          calls.push({ url, method: init?.method || "GET" });
          if (url.endsWith("/content")) throw new Error("socket hang up");
          return jsonResponse({ id: "vid_001", status: "completed" });
        }),
      ),
    /socket hang up/,
  );
  assert.deepEqual(calls.map((call) => call.method), ["GET", "GET"]);
});

test("queryVideo failed status is Chinese and has no url", async () => {
  const calls = [];
  const result = await queryVideo(
    "vid_009",
    request,
    ctx(async (url, init) => {
      calls.push({ url, method: init?.method || "GET" });
      return jsonResponse({
        id: "vid_009",
        status: "failed",
        error: { message: "see http://127.0.0.1:8765/docs" },
      });
    }),
  );
  assert.deepEqual(calls, [{ url: "http://127.0.0.1:8765/v1/videos/vid_009", method: "GET" }]);
  assert.equal(result.status, "failed");
  assert.equal(result.taskId, "vid_009");
  assert.match(result.message, /[\u4e00-\u9fff]/);
  assert.equal(result.message.includes("http"), false);
  assert.equal(result.message.includes("8765"), false);
  assert.equal("result" in result, false);
});

test("a readable tela failure reason is prefixed in Chinese", async () => {
  const result = await queryVideo(
    "vid_010",
    request,
    ctx(async () => jsonResponse({ id: "vid_010", status: "failed", error: { message: "CUDA OOM" } })),
  );
  assert.equal(result.status, "failed");
  assert.match(result.message, /CUDA OOM/);
  assert.match(result.message, /[\u4e00-\u9fff]/);
  assert.equal(result.message.includes("http"), false);
  assert.equal("result" in result, false);
});

test("content download failure stays failed and skips delete", async () => {
  const calls = [];
  const result = await queryVideo(
    "vid_011",
    request,
    ctx(async (url, init) => {
      calls.push({ url, method: init?.method || "GET" });
      if (url.endsWith("/content")) return jsonResponse({ error: { message: "missing" } }, 404);
      return jsonResponse({ id: "vid_011", status: "completed" });
    }),
  );
  assert.deepEqual(calls.map((call) => call.method), ["GET", "GET"]);
  assert.equal(result.status, "failed");
  assert.match(result.message, /[\u4e00-\u9fff]/);
  assert.equal(result.message.includes("http"), false);
  assert.equal("result" in result, false);
});

test("submit connection and ref-limit failures stay in Chinese without a url", async () => {
  const refused = await submitVideo(
    request,
    ctx(async () => {
      throw new Error("connect ECONNREFUSED http://127.0.0.1:8765");
    }),
  );
  assert.equal(refused.status, "failed");
  assert.match(refused.message, /[\u4e00-\u9fff]/);
  assert.equal(refused.message.includes("http"), false);
  assert.equal(refused.message.includes("8765"), false);
  assert.equal("result" in refused, false);

  const calls = [];
  const videos = Array.from({ length: 17 }, (_, i) => ({ dataUrl: `data:video/mp4;base64,${i}` }));
  const limited = await submitVideo(
    { model: "m", prompt: "p", videos },
    ctx(async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ id: "vid_x", status: "queued" }, 202);
    }),
  );
  assert.equal(calls.length, 0);
  assert.equal(limited.status, "failed");
  assert.match(limited.message, /参考视频/);
  assert.equal(limited.message.includes("http"), false);
});
