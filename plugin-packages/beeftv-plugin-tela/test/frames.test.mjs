import assert from "node:assert/strict";
import test from "node:test";
import { framesFromDuration } from "../lib/frames.mjs";

test("maps BeefTV seconds to Tela frames at 24fps with floor 5", () => {
  assert.equal(framesFromDuration(5), 120);
  assert.equal(framesFromDuration("10"), 240);
  assert.equal(framesFromDuration(0.1), 5);
  assert.equal(framesFromDuration(undefined), 73);
});
