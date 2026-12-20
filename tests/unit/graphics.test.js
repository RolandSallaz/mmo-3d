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

test("auto caps HiDPI, responds at 55 FPS and returns slowly without changing manual modes", () => {
  const graphics = createGraphics("auto");
  const ratio = () => graphics.pixelRatio(1920, 1080, 1.5);
  assert.equal(ratio(), 1);
  assert.equal(graphics.pixelRatio(1280, 720, 2), 1.5);
  graphics.sample(0);
  run(graphics, 0, 1260, 18);
  assert.equal(graphics.preset.id, "high");
  assert.ok(ratio() < 1 && ratio() > .8);
  assert.equal(graphics.pressure, 1);
  run(graphics, 1260, 10000, 16);
  assert.equal(graphics.pressure, 0);
  assert.equal(ratio(), 1);
  graphics.select("high");
  run(graphics, 0, 10000, 35);
  assert.equal(ratio(), 1.5);
  assert.equal(graphics.pressure, 0);
});

test("1% low averages the slowest frame times and excludes menus and hidden tabs", () => {
  const graphics = createGraphics();
  graphics.sample(0);
  run(graphics, 0, 1980, 10);
  graphics.sample(2010);
  graphics.sample(2060);
  assert.equal(graphics.lowFps(), 25);
  run(graphics, 2060, 3000, 10);
  assert.equal(graphics.lowFps(), 100);
  graphics.sample(5061, true);
  assert.equal(graphics.lowFps(), undefined);
});

test("isolated asset stalls do not reduce resolution, recurring misses do", () => {
  const graphics = createGraphics();
  graphics.sample(0);
  let time = 0;
  for (let i = 1; i <= 200; i++) graphics.sample(time += i === 81 ? 180 : 16);
  assert.equal(graphics.pressure, 0);
  for (let i = 1; i <= 200; i++) graphics.sample(time += i % 6 === 0 ? 33 : 16);
  assert.equal(graphics.pressure, 2);
});

test("crowds can lower the model buffer alone, then restore it without changing manual quality", () => {
  const graphics = createGraphics("auto");
  let time = 0;
  const simulate = (frames, ms) => {
    for (let i = 0; i < frames; i++) graphics.sample(time += ms, false, true);
  };
  simulate(55, 20);
  assert.equal(graphics.modelScale, .88);
  assert.equal(graphics.pixelRatio(1920, 1080, 2), 1);
  simulate(580, 16);
  assert.equal(graphics.modelScale, 1);
  simulate(50, 32);
  assert.equal(graphics.modelScale, .8);
  graphics.sample(time += 16, false, false);
  assert.equal(graphics.modelScale, 1);
  graphics.select("high");
  simulate(100, 30);
  assert.equal(graphics.modelScale, 1);
});
