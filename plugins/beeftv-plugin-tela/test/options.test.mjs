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

test("finite tela.frames overrides duration", () => {
  const body = buildTelaVideoFields({
    model: "m",
    prompt: "p",
    duration: 5,
    providerOptions: { tela: { frames: 90 } },
  });
  assert.equal(body.frames, 90);
});

test("non-finite tela.frames falls back to duration", () => {
  const body = buildTelaVideoFields({
    prompt: "p",
    duration: 5,
    providerOptions: { tela: { frames: "124" } },
  });
  assert.equal(body.frames, 120);
});

test("remake puts the guide video ahead of leftover image refs", () => {
  const body = buildTelaVideoFields({
    prompt: "swap",
    images: [
      { role: "first_frame", dataUrl: "data:image/png;base64,f" },
      { role: "last_frame", dataUrl: "data:image/png;base64,l" },
      { role: "reference_image", dataUrl: "data:image/png;base64,r" },
    ],
    videos: [
      { dataUrl: "data:video/mp4;base64,guide" },
      { dataUrl: "data:video/mp4;base64,other" },
    ],
    audios: [{ dataUrl: "data:audio/wav;base64,a" }],
    providerOptions: { tela: { remake: "on" } },
  });
  assert.equal(body.first_frame, "data:image/png;base64,f");
  assert.equal(body.last_frame, "data:image/png;base64,l");
  assert.deepEqual(body.refs, [
    "data:video/mp4;base64,guide",
    "data:video/mp4;base64,other",
    "data:image/png;base64,r",
    "data:audio/wav;base64,a",
  ]);
});

test("without remake leftover images precede videos", () => {
  const body = buildTelaVideoFields({
    prompt: "p",
    images: [
      { role: "reference_image", dataUrl: "data:image/png;base64,r" },
      { role: "last_frame", dataUrl: "data:image/png;base64,l" },
    ],
    videos: [{ dataUrl: "data:video/mp4;base64,v" }],
    audios: [{ dataUrl: "data:audio/wav;base64,a" }],
  });
  assert.equal(body.last_frame, "data:image/png;base64,l");
  assert.equal("first_frame" in body, false);
  assert.deepEqual(body.refs, [
    "data:image/png;base64,r",
    "data:video/mp4;base64,v",
    "data:audio/wav;base64,a",
  ]);
});

test("blocked keys stay out of options", () => {
  const body = buildTelaVideoFields({
    prompt: "p",
    providerOptions: {
      tela: {
        reset: "1",
        device: "cuda",
        models: "/tmp/models",
        spill_dir: "/tmp/spill",
        ram_budget: "8",
        refmod: "dama:1.0:1",
        preset: "viggle-remake",
        shots: "board.json",
        options: ["device=cuda", "preset=extra", "reset=1", "models=/x", "spill_dir=/y", "ram_budget=1"],
      },
    },
  });
  assert.equal(body.shots, "board.json");
  assert.equal("reset" in body, false);
  assert.equal("device" in body, false);
  assert.ok(body.options.includes("shots=board.json"));
  assert.deepEqual(body.options, ["refmod=dama:1.0:1", "preset=viggle-remake", "shots=board.json"]);
});

test("shots is copied to the top-level body and emitted as shots= in options", () => {
  const body = buildTelaVideoFields({
    prompt: "p",
    providerOptions: { tela: { shots: "board.json" } },
  });
  assert.equal(body.shots, "board.json");
  assert.deepEqual(body.options, ["shots=board.json"]);
});

test("explicit preset wins over a duplicate preset in tela.options", () => {
  const options = buildTelaImageOptions({
    providerOptions: {
      tela: {
        preset: "viggle-remake",
        options: ["preset=extra", "denoise=0.4"],
      },
    },
  });
  assert.deepEqual(options, ["preset=viggle-remake", "denoise=0.4"]);
});

test("image options drop blocked keys from the extra options array", () => {
  const options = buildTelaImageOptions({
    providerOptions: {
      tela: {
        canvas: "data:image/png;base64,c",
        reset: "1",
        options: ["models=/x", "denoise=0.5"],
      },
    },
  });
  assert.deepEqual(options, ["canvas=data:image/png;base64,c", "denoise=0.5"]);
});

test("rejects too many image refs before building the body", () => {
  const images = Array.from({ length: 10 }, (_, i) => ({ dataUrl: `data:image/png;base64,${i}` }));
  assert.throws(() => buildTelaVideoFields({ prompt: "p", images }), /参考图/);
});
