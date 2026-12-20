import test from "node:test";
import assert from "node:assert/strict";
import { circleVisible, holdModelRegion, segmentVisible, textureBounds } from "../../src/camera.js";
import { drawLaserShots } from "../../src/laser-effect.js";
import { drawMissiles } from "../../src/missile-effect.js";
import { createNoctilBurst, drawNoctilBursts } from "../../src/noctil-death.js";

const view = { width: 100, height: 80, particleStep: 1 };

test("camera keeps tangents, halos and large bodies but rejects empty corners", () => {
  assert.equal(circleVisible(-3, -4, 5, 100, 80), true);
  assert.equal(circleVisible(103, 84, 4, 100, 80), false);
  assert.equal(circleVisible(400, 0, 300, 100, 80), true);
  assert.equal(circleVisible(50, 40, 0, 100, 80), true);
});

test("beam clipping keeps crossings, padded edges and zero length hits", () => {
  assert.equal(segmentVisible(-100, 40, 200, 40, 0, 100, 80), true);
  assert.equal(segmentVisible(110, 100, 110, -100, 10, 100, 80), true);
  assert.equal(segmentVisible(-50, 20, 20, -50, 1, 100, 80), false);
  assert.equal(segmentVisible(1, 1, 1, 1, 0, 100, 80), true);
  assert.equal(segmentVisible(101, 0, 101, 0, 0, 100, 80), false);
});

test("planet crop follows the viewport, including a filtering margin at either edge", () => {
  const planet = { ...view, x: -30, y: 90, extent: 50 };
  assert.deepEqual(textureBounds(200, planet), { left: 158, top: 0, right: 200, bottom: 82 });
  assert.deepEqual(textureBounds(200, { ...planet, x: 130, y: -10 }, 10),
    { left: 0, top: 110, right: 50, bottom: 200 });
  assert.deepEqual(textureBounds(200), { left: 0, top: 0, right: 200, bottom: 200 });
});

test("offscreen effects skip drawing, retain their age and expire outside the camera", () => {
  const offscreen = { x: 600, y: 200 };
  const shots = [{ ...offscreen, time: 0, model: { lifetime: 150 }, endX: 800, endY: 60, explosion: offscreen }];
  const bursts = [createNoctilBurst({ ...offscreen, radius: 25 }, 0)];
  const impacts = [{ explosion: offscreen, time: 0 }, { ...offscreen, time: 0 }];
  const ctx = { save() {}, restore() {} };
  for (const time of [100, 2000]) {
    assert.equal(drawLaserShots(ctx, shots, 0, 0, time, shot => shot, view), false);
    assert.equal(drawNoctilBursts(ctx, bursts, 0, 0, time, view), false);
    assert.equal(drawMissiles(ctx, new Map(), impacts, 0, 0, time, view), false);
    assert.equal(shots.length + bursts.length + impacts.length, time === 100 ? 4 : 0);
  }
});

test("a laser and the tail of a departed missile still cross the camera", () => {
  let strokes = 0;
  const ctx = { save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() { strokes++; } };
  const beam = { x: -200, y: 40, endX: 300, endY: 40, time: 0, model: { lifetime: 150 } };
  assert.equal(drawLaserShots(ctx, [beam], 0, 0, 100, shot => shot, view), true);
  assert.ok(strokes > 0);
  strokes = 0;
  const missile = { x: 95, y: 30 };
  drawMissiles(ctx, new Map([[1, missile]]), [], 0, 0, 80, view);
  missile.x = 190;
  assert.equal(drawMissiles(ctx, new Map([[1, missile]]), [], 0, 0, 100, view), true);
  assert.equal(strokes, 1);
});

test("alien bursts only allocate individual fragments on the Canvas fallback", () => {
  const bursts = [createNoctilBurst({ x: 20, y: 25, radius: 12 }, 0)];
  const ctx = {
    save() {}, restore() {}, translate() {}, rotate() {}, fillRect() {}, beginPath() {},
    lineTo() {}, moveTo() {}, closePath() {}, fill() {}, stroke() {}, ellipse() {},
    createRadialGradient() { return { addColorStop() {} }; },
  };
  const gpu = { noctil: () => true };
  drawNoctilBursts(ctx, bursts, 0, 0, 100, { ...view, bursts: gpu });
  assert.equal(bursts[0].fragments, undefined);
  gpu.noctil = () => false;
  drawNoctilBursts(ctx, bursts, 0, 0, 200, { ...view, bursts: gpu });
  const fragments = bursts[0].fragments;
  assert.equal(fragments.length, 27);
  drawNoctilBursts(ctx, bursts, 0, 0, 300, view);
  assert.equal(bursts[0].fragments, fragments);
});

test("model region absorbs brief shrinkage, grows immediately and resets on zoom", () => {
  const state = {};
  const full = { left: 0, right: 800, top: 0, bottom: 600 };
  const narrow = { ...full, left: 128 };
  const hold = (rect, time, ratio = 1) => holdModelRegion(state, rect, 800, 600, ratio, time);
  assert.equal(hold(full, 0), full);
  assert.equal(hold(narrow, 20), full);
  assert.equal(hold(narrow, 600), narrow);
  assert.equal(hold(full, 610), full);
  assert.equal(hold(narrow, 630, 1.25), narrow);
  assert.equal(hold(undefined, 650), undefined);
});
