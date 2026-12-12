import assert from "node:assert/strict";
import test from "node:test";
import { submitImage } from "../lib/image.mjs";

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

function ctx(fetchImpl) {
  return {
    config: { baseUrl: "http://127.0.0.1:8765/", apiKey: " secret " },
    signal: AbortSignal.timeout(1000),
    fetchImpl,
  };
}

test("text-to-image posts generations and keeps the content url", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({
      data: [{ url: "http://127.0.0.1:8765/v1/images/x/content" }],
    });
  };
  const result = await submitImage(
    {
      model: "minimax-h3-image.safetensors",
      prompt: "overcast portrait",
      aspectRatio: "1216x1664",
      providerOptions: { tela: { seed: 42, denoise: 0.8 } },
    },
    ctx(fetchImpl),
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://127.0.0.1:8765/v1/images/generations");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(header(calls[0].init, "Content-Type"), "application/json");
  assert.equal(header(calls[0].init, "Authorization"), "Bearer secret");
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body, {
    model: "minimax-h3-image.safetensors",
    prompt: "overcast portrait",
    size: "1216x1664",
    seed: 42,
    options: ["denoise=0.8"],
    response_format: "url",
  });
  assert.deepEqual(result, {
    status: "succeeded",
    result: { images: [{ url: "http://127.0.0.1:8765/v1/images/x/content" }] },
  });
});

test("uses a WxH resolution when aspect ratio is not already WxH", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ data: [{ url: "http://127.0.0.1:8765/v1/images/y/content" }] });
  };
  await submitImage(
    {
      model: "m",
      prompt: "p",
      aspectRatio: "16:9",
      resolution: "736x1024",
    },
    ctx(fetchImpl),
  );
  const body = JSON.parse(calls[0].init.body);
  assert.equal(calls[0].url, "http://127.0.0.1:8765/v1/images/generations");
  assert.equal(body.size, "736x1024");
  assert.equal("options" in body, false);
  assert.equal("seed" in body, false);
});

test("omits size when neither aspect ratio nor resolution is WxH", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ data: [{ url: "http://127.0.0.1:8765/v1/images/z/content" }] });
  };
  await submitImage(
    { model: "m", prompt: "p", aspectRatio: "16:9", resolution: "1.5mp" },
    ctx(fetchImpl),
  );
  const body = JSON.parse(calls[0].init.body);
  assert.equal("size" in body, false);
});

test("reference images post edits with refs and image", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({
      data: [{ url: "http://127.0.0.1:8765/v1/images/edit/content" }],
    });
  };
  const result = await submitImage(
    {
      model: "minimax-h3-image.safetensors",
      prompt: "match the reference",
      images: [
        { role: "reference_image", dataUrl: "data:image/png;base64,aaa" },
        { role: "reference_image", url: "http://127.0.0.1:8765/media/b.png" },
      ],
    },
    ctx(fetchImpl),
  );
  assert.equal(calls[0].url, "http://127.0.0.1:8765/v1/images/edits");
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body.refs, [
    "data:image/png;base64,aaa",
    "http://127.0.0.1:8765/media/b.png",
  ]);
  assert.deepEqual(body.image, body.refs);
  assert.equal(body.response_format, "url");
  assert.equal(result.result.images[0].url, "http://127.0.0.1:8765/v1/images/edit/content");
});

test("a single reference image is sent as image string and refs", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ data: [{ url: "http://127.0.0.1:8765/v1/images/one/content" }] });
  };
  await submitImage(
    {
      model: "m",
      prompt: "p",
      images: [{ dataUrl: "data:image/png;base64,only" }],
    },
    ctx(fetchImpl),
  );
  const body = JSON.parse(calls[0].init.body);
  assert.equal(calls[0].url, "http://127.0.0.1:8765/v1/images/edits");
  assert.equal(body.image, "data:image/png;base64,only");
  assert.deepEqual(body.refs, ["data:image/png;base64,only"]);
});

test("canvas and mask options without reference images post generations", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ data: [{ url: "http://127.0.0.1:8765/v1/images/inpaint/content" }] });
  };
  await submitImage(
    {
      model: "m",
      prompt: "coat",
      providerOptions: {
        tela: {
          canvas: "data:image/png;base64,c",
          mask: "data:image/png;base64,m:feather=12",
          denoise: 0.8,
        },
      },
    },
    ctx(fetchImpl),
  );
  assert.equal(calls[0].url, "http://127.0.0.1:8765/v1/images/generations");
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body.options, [
    "canvas=data:image/png;base64,c",
    "mask=data:image/png;base64,m:feather=12",
    "denoise=0.8",
  ]);
  assert.equal("refs" in body, false);
  assert.equal("image" in body, false);
  assert.equal(body.response_format, "url");
});

test("http and connection failures stay in Chinese and omit urls", async () => {
  const refused = await submitImage(
    { model: "m", prompt: "p" },
    ctx(async () => {
      throw new Error("connect ECONNREFUSED http://127.0.0.1:8765");
    }),
  );
  assert.equal(refused.status, "failed");
  assert.match(refused.message, /[\u4e00-\u9fff]/);
  assert.equal(refused.message.includes("http"), false);
  assert.equal(refused.message.includes("8765"), false);

  const bad = await submitImage(
    { model: "m", prompt: "p" },
    ctx(async () => jsonResponse({ error: { message: "see http://127.0.0.1:8765/docs" } }, 400)),
  );
  assert.equal(bad.status, "failed");
  assert.match(bad.message, /[\u4e00-\u9fff]/);
  assert.equal(bad.message.includes("http"), false);
  assert.equal(bad.message.includes("8765"), false);
  assert.equal("result" in bad, false);
});

test("too many reference images fail before the request is sent", async () => {
  const calls = [];
  const images = Array.from({ length: 10 }, (_, i) => ({ dataUrl: `data:image/png;base64,${i}` }));
  const result = await submitImage(
    { model: "m", prompt: "p", images },
    ctx(async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ data: [] });
    }),
  );
  assert.equal(calls.length, 0);
  assert.equal(result.status, "failed");
  assert.match(result.message, /参考图/);
  assert.equal(result.message.includes("http"), false);
});

test("a success body without a url fails in Chinese", async () => {
  const result = await submitImage(
    { model: "m", prompt: "p" },
    ctx(async () => jsonResponse({ data: [{ b64_json: "aaaa" }] })),
  );
  assert.equal(result.status, "failed");
  assert.match(result.message, /[\u4e00-\u9fff]/);
  assert.equal(result.message.includes("http"), false);
  assert.equal("result" in result, false);
});
