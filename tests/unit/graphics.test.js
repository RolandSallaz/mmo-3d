import test from "node:test";
import assert from "node:assert/strict";
import { createGraphics } from "../../src/graphics.js";

function run(graphics, start, duration, interval) {
  let last;
  for (let elapsed = interval; elapsed <= duration; elapsed += interval) {
    last = graphics.sample(start + elapsed) ?? last;
  }
  return last;
}

test("auto adjusts resolution after sustained load, recovers slowly and leaves ultra opt-in", () => {
  const graphics = createGraphics("unknown");
  assert.equal(graphics.mode, "auto");
  graphics.sample(0);
  assert.deepEqual(run(graphics, 0, 1000, 50), { fps: 20, frameMs: 50 });
  assert.equal(graphics.preset.id, "high");
  run(graphics, 1000, 3000, 50);
  assert.equal(graphics.preset.id, "low");
  run(graphics, 4000, 7000, 10);
  assert.equal(graphics.preset.id, "low");
  run(graphics, 11000, 1000, 10);
  assert.equal(graphics.preset.id, "medium");
  run(graphics, 12000, 20000, 10);
  assert.equal(graphics.preset.id, "high");
});

test("dialogs, suspended tabs and manual quality choices bypass automatic changes", () => {
  const graphics = createGraphics();
  graphics.sample(0);
  run(graphics, 0, 1500, 50);
  graphics.sample(1550, true);
  run(graphics, 1550, 1500, 50);
  run(graphics, 8000, 1500, 50);
  assert.equal(graphics.preset.id, "high");
  graphics.select("ultra");
  run(graphics, 9500, 5000, 50);
  assert.equal(graphics.preset.id, "ultra");
  graphics.select("low");
  run(graphics, 14500, 10000, 10);
  assert.equal(graphics.preset.id, "low");
});

test("auto uses the performance preset only under sustained load, then recovers", () => {
  const graphics = createGraphics();
  graphics.sample(0);
  run(graphics, 0, 3000, 100);
  assert.equal(graphics.preset.id, "performance");
  run(graphics, 3000, 8000, 20);
  assert.equal(graphics.preset.id, "low");
  run(graphics, 11000, 4000, 30);
  assert.equal(graphics.preset.id, "low");
  graphics.select("performance");
  run(graphics, 15000, 12000, 10);
  assert.equal(graphics.preset.id, "performance");
});

test("one long pause does not change quality, consecutive stalls trigger the fallback", () => {
  const graphics = createGraphics();
  graphics.sample(0);
  graphics.sample(1400);
  assert.equal(graphics.preset.id, "high");
  graphics.sample(3000);
  assert.equal(graphics.preset.id, "performance");
  assert.equal(graphics.lowDetail, true);
  graphics.select("high");
  graphics.sample(0);
  graphics.sample(2000);
  graphics.sample(4000);
  assert.equal(graphics.preset.id, "high");
});
