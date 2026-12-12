import assert from "node:assert/strict";
import test from "node:test";
import { normalizeBaseUrl } from "../lib/base-url.mjs";
import { fetchHealth, listModels, telaFetch } from "../lib/http.mjs";

const UNREACHABLE = "无法连接 Tela，请确认已启动 tela serve，并检查地址与防火墙设置。";
const MODELS_UNREADABLE = "无法读取 Tela 模型列表，请确认已启动 tela serve，或手动填写模型 ID。";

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

test("normalizeBaseUrl strips trailing slashes and defaults to local tela", () => {
  assert.equal(normalizeBaseUrl("http://127.0.0.1:8765/"), "http://127.0.0.1:8765");
  assert.equal(normalizeBaseUrl("http://10.0.0.8:8765///"), "http://10.0.0.8:8765");
  assert.equal(normalizeBaseUrl("  http://gpu.local:8765/  "), "http://gpu.local:8765");
  assert.equal(normalizeBaseUrl(""), "http://127.0.0.1:8765");
  assert.equal(normalizeBaseUrl(undefined), "http://127.0.0.1:8765");
  assert.equal(normalizeBaseUrl("   "), "http://127.0.0.1:8765");
});

test("listModels reads GET /v1/models and maps id, display name, and capability", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({
      object: "list",
      data: [
        {
          id: "minimax-h3-ref2va-int4.safetensors",
          capabilities: { image: true, video: true, audio: true },
        },
        {
          id: "minimax-h3-image.safetensors",
          capabilities: { image: true, video: false },
        },
        { capabilities: { image: true } },
      ],
    });
  };
  const models = await listModels({
    config: { baseUrl: "http://127.0.0.1:9000/", apiKey: " secret " },
    signal: AbortSignal.timeout(1000),
    fetchImpl,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://127.0.0.1:9000/v1/models");
  assert.equal(!calls[0].init.method || calls[0].init.method === "GET", true);
  assert.equal(header(calls[0].init, "Accept"), "application/json");
  assert.equal(header(calls[0].init, "Authorization"), "Bearer secret");
  assert.equal(calls[0].init.signal?.aborted, false);
  assert.deepEqual(models, [
    {
      id: "minimax-h3-ref2va-int4.safetensors",
      displayName: "minimax-h3-ref2va-int4",
      capability: "image",
    },
    {
      id: "minimax-h3-ref2va-int4.safetensors",
      displayName: "minimax-h3-ref2va-int4",
      capability: "video",
    },
    {
      id: "minimax-h3-image.safetensors",
      displayName: "minimax-h3-image",
      capability: "image",
    },
  ]);
});

test("listModels omits Authorization when the key is empty", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ object: "list", data: [{ id: "ckpt.safetensors", capabilities: { video: true } }] });
  };
  const models = await listModels({ config: { apiKey: "  " }, fetchImpl });
  assert.equal(calls[0].url, "http://127.0.0.1:8765/v1/models");
  assert.equal(header(calls[0].init, "Authorization"), undefined);
  assert.equal(models[0].capability, "video");
});

test("listModels keeps INT quant checkpoints and drops FP8 / generic safetensors mismatches", async () => {
  const models = await listModels({
    fetchImpl: async () =>
      jsonResponse({
        object: "list",
        data: [
          {
            id: "minimax_h3_fl2va_pruned_int8_convrot.safetensors",
            format: "INT8",
            capabilities: { image: true, video: true },
          },
          {
            id: "minimax_h3_fl2va_pruned_fp8_scaled.safetensors",
            format: "safetensors",
            capabilities: { image: true, video: true },
          },
          {
            id: "minimax_h3_ref2va_pruned_fp8_scaled.safetensors",
            format: "FP8",
            capabilities: { image: true, video: true },
          },
          {
            id: "legacy-unnamed.safetensors",
            capabilities: { video: true },
          },
        ],
      }),
  });
  assert.deepEqual(
    models.map((item) => ({ id: item.id, capability: item.capability })),
    [
      { id: "minimax_h3_fl2va_pruned_int8_convrot.safetensors", capability: "image" },
      { id: "minimax_h3_fl2va_pruned_int8_convrot.safetensors", capability: "video" },
      { id: "legacy-unnamed.safetensors", capability: "video" },
    ],
  );
});

test("listModels failure stays in Chinese and omits the address", async () => {
  await assert.rejects(
    () => listModels({
      config: { baseUrl: "http://127.0.0.1:8765" },
      fetchImpl: async () => {
        throw new Error("connect ECONNREFUSED http://127.0.0.1:8765");
      },
    }),
    (err) => {
      assert.equal(err.message, MODELS_UNREADABLE);
      assert.equal(err.message.includes("http"), false);
      assert.equal(err.message.includes("8765"), false);
      return true;
    },
  );
  await assert.rejects(
    () => listModels({
      config: {},
      fetchImpl: async () => jsonResponse({ error: "nope" }, 503),
    }),
    (err) => {
      assert.equal(err.message, MODELS_UNREADABLE);
      return true;
    },
  );
});

test("fetchHealth summarizes GPU and VRAM from GET /health", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({
      status: "ok",
      ok: true,
      ready: true,
      gpu: "RTX 4090",
      vram_free_mb: 18000,
      vram_total_mb: 24576,
    });
  };
  const health = await fetchHealth({
    config: { baseUrl: "http://10.0.0.2:8765/" },
    fetchImpl,
  });
  assert.equal(calls[0].url, "http://10.0.0.2:8765/health");
  assert.equal(health.ok, true);
  assert.equal(health.summary, "RTX 4090 · 显存空闲 18000/24576 MB");
  assert.equal(health.message, undefined);
  assert.equal(String(health.summary).includes("http"), false);
});

test("fetchHealth reports a connection failure in Chinese without a URL", async () => {
  const refused = await fetchHealth({
    config: { baseUrl: "http://127.0.0.1:8765" },
    fetchImpl: async () => {
      throw new Error("connect ECONNREFUSED 127.0.0.1:8765");
    },
  });
  assert.deepEqual(refused, { ok: false, message: UNREACHABLE });
  assert.equal(refused.message.includes("http"), false);
  assert.equal(refused.message.includes("8765"), false);

  const down = await fetchHealth({
    config: {},
    fetchImpl: async () => jsonResponse({ status: "loading" }, 503),
  });
  assert.deepEqual(down, { ok: false, message: UNREACHABLE });
});

test("telaFetch sets Content-Length for POST bodies and forwards the abort signal", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({});
  };
  const signal = new AbortController().signal;
  const payload = JSON.stringify({ prompt: "你好" });
  await telaFetch(
    { config: { baseUrl: "http://127.0.0.1:8765/", apiKey: "" }, signal, fetchImpl },
    "/v1/images/generations",
    { method: "POST", body: payload },
  );
  assert.equal(calls[0].url, "http://127.0.0.1:8765/v1/images/generations");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(header(calls[0].init, "Content-Type"), "application/json");
  assert.equal(header(calls[0].init, "Content-Length"), String(Buffer.byteLength(payload)));
  assert.equal(header(calls[0].init, "Authorization"), undefined);
  assert.equal(calls[0].init.signal, signal);

  const buf = Buffer.from(payload);
  await telaFetch(
    { config: { apiKey: "k" }, fetchImpl },
    "v1/videos",
    { method: "post", body: buf },
  );
  assert.equal(calls[1].url, "http://127.0.0.1:8765/v1/videos");
  assert.equal(String(calls[1].init.method).toUpperCase(), "POST");
  assert.equal(header(calls[1].init, "Content-Length"), String(buf.length));
  assert.equal(header(calls[1].init, "Authorization"), "Bearer k");
});
