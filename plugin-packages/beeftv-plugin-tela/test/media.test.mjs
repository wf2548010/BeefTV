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
