import assert from "node:assert/strict";
import test from "node:test";
import { setBattleDetail } from "../../src/battle-detail.js";
import { receiveLaserShots, drawLaserShots } from "../../src/laser-effect.js";
import { addImpact, syncMissiles, drawMissiles } from "../../src/missile-effect.js";
import { laserAim } from "../../shared/ship-geometry.js";

test("battle detail protects the pilot and selection, without reordering ship slots", () => {
  const ships = Array.from({ length: 32 }, (_, i) => ({
    sprite: { id: String(i), local: i === 0 }, x: 600 + 17 * i, y: 300,
    droid: { flight: { beamPower: 1 } },
  }));
  const full = () => ships.filter(e => !e.droid.simple).map(e => e.sprite.id);
  assert.equal(setBattleDetail(ships, 1200, 600, "31", 0), true);
  assert.deepEqual(full(), ["0", "1", "31"]);
  assert.equal(ships[30].distant, true);
  assert.equal(ships[31].distant, false);
  setBattleDetail(ships, 1200, 600, "30", 2);
  assert.deepEqual(full(), ["0", "30"]);
  assert.equal(ships[30].distant, false);
  assert.equal(setBattleDetail(ships.slice(0, 4), 1200, 600, undefined, 0), false);
  assert.ok(ships.slice(0, 4).every(e => !e.droid.simple));
});

test("laser aim reuse updates both projected points and pooled hits clear explosions", () => {
  const first = laserAim(.1, 0, "pulse", 155, 81, "courier");
  const { base, muzzle } = first;
  const second = laserAim(.6, 1, "ion", -44, 220, "vega", first);
  assert.equal(second.base, base);
  assert.equal(second.muzzle, muzzle);
  assert.deepEqual(second, laserAim(.6, 1, "ion", -44, 220, "vega"));
  const effects = [], beams = [];
  const view = { width: 800, height: 600, particleStep: 1,
    bursts: { combat: { laser: (...args) => Boolean(beams.push(args)) } } };
  const shot = { model: "pulse", x: 20, y: 20, endX: 60, endY: 20, hit: true };
  receiveLaserShots(effects, [{ ...shot, explosion: { x: 60, y: 20 } }], 0);
  const item = effects[0];
  drawLaserShots(null, effects, 0, 0, 5000, s => s, view);
  assert.equal(effects.length, 0);
  receiveLaserShots(effects, [shot, shot], 5000);
  assert.equal(effects[0], item);
  assert.equal(item.explosion, undefined);
  assert.equal(drawLaserShots(null, effects, 0, 0, 5020, s => s, view), true);
  assert.equal(beams.length, 2);
  assert.deepEqual(beams[0].slice(0, 4), [20, 20, 60, 20]);
  assert.ok(beams[0][7] > 0);
});

test("missiles wrap their trail, keep segments contiguous and reset on reuse", () => {
  const missiles = new Map(), impacts = [], lines = [];
  const state = { x: 10, y: 10, hp: 10, owner: "a", heading: .7 };
  syncMissiles(missiles, new Map([["1", state]]), 0);
  const missile = missiles.get("1");
  const ctx = { save() {}, restore() {} };
  const view = { width: 800, height: 600, particleStep: 1,
    bursts: { combat: { trail: (...args) => Boolean(lines.push(args)) } } };
  for (let i = 0; i < 33; i++) {
    lines.length = 0;
    missile.x += 8;
    drawMissiles(ctx, missiles, impacts, 0, 0, i, view);
  }
  assert.equal(lines.length, 10);
  for (const [i, [x, y, end, endY]] of lines.entries()) {
    assert.deepEqual([x, y, end, endY], [missile.x - (i+1)*8, 10, missile.x - i*8, 10]);
  }
  syncMissiles(missiles, new Map([["2", { ...state, x: 501, owner: "b" }]]), 90);
  assert.equal(missiles.get("2"), missile);
  assert.equal(missile.count, 0);
  assert.equal(missile.owner, "b");
  assert.equal(missile.x, 501);
  addImpact(impacts, { x: 6, y: 7, explosion: { x: 6, y: 7 } }, 0);
  drawMissiles(ctx, missiles, impacts, 0, 0, 5000, view);
  assert.equal(impacts.length, 0);
  addImpact(impacts, { x: 10, y: 11 }, 5010);
  assert.equal(impacts[0].explosion, undefined);
});

test("Canvas groups missile tails by age without connecting separate rockets", t => {
  const paths = [];
  globalThis.Path2D = class {
    segments = [];
    moveTo(x, y) { this.segments.push([x, y]); }
    lineTo(x, y) { this.segments.at(-1).push(x, y); }
  };
  t.after(() => { delete globalThis.Path2D; });
  const ctx = { save() {}, restore() {}, stroke(path) { paths.push(path); } };
  const view = { width: 800, height: 600, particleStep: 1 };
  const fleet = new Map(Array.from({ length: 96 }, (_, i) => [i, { x: 100, y: i * 5 }]));
  for (let frame = 0; frame < 15; frame++) {
    paths.length = 0;
    for (const missile of fleet.values()) missile.x += 8;
    drawMissiles(ctx, fleet, [], 0, 0, frame * 16, view);
  }
  assert.equal(paths.length, 10);
  for (const path of paths) {
    assert.equal(path.segments.length, fleet.size);
    for (const [x, y, endX, endY] of path.segments) {
      assert.equal(y, endY);
      assert.equal(endX - x, 8);
    }
  }
});

test("fleet density stays stable from 10 to 11 contacts and resets at 9", () => {
  const entries = Array.from({ length: 12 }, (_, id) => ({
    sprite: { id }, x: 1150, y: 300,
  }));
  const state = {};
  for (const [size, expected] of [[11, false], [12, true], [11, true], [10, true], [9, false], [11, false]]) {
    setBattleDetail(entries.slice(0, size), 1200, 600, 1, 0, state);
    assert.equal(entries[0].distant, expected);
    assert.equal(entries[1].distant, false);
  }
});

test("large fleets hold distant detail until dispersed and restore focus immediately", () => {
  const entries = Array.from({ length: 48 }, (_, id) => ({
    sprite: { id, local: id === 0 }, x: 400, y: 300,
  }));
  const state = {};
  for (const [count, selected, dense] of [[47, 2, false], [48, 1, true], [40, 2, true], [39, 2, false]]) {
    const visible = entries.slice(0, count);
    setBattleDetail(visible, 800, 600, selected, 0, state);
    for (const { sprite, distant } of visible) {
      assert.equal(distant, dense && !sprite.local && sprite.id !== selected);
    }
  }
});

test("triangle pressure can simplify smaller fleets without oscillating or simplifying focus", () => {
  const ships = Array.from({ length: 38 }, (_, id) => ({
    sprite: { model: "pirate", id, local: id === 0 }, x: 500, y: 400,
  }));
  const state = { triangles: 180000 };
  setBattleDetail(ships, 1000, 800, 1, 0, state);
  assert.deepEqual(ships.slice(0, 3).map(ship => ship.farPirate), [false, false, true]);
  state.triangles = 72000;
  setBattleDetail(ships, 1000, 800, 2, 0, state);
  assert.equal(ships[1].farPirate, true);
  assert.equal(ships[2].farPirate, false);
  setBattleDetail(ships.slice(0, 28), 1000, 800, 2, 0, state);
  assert.equal(ships[1].distant, false);
  state.triangles = 130000;
  setBattleDetail(ships, 1000, 800, 2, 1, state);
  assert.equal(ships[1].distant, true);
});

test("draw-call pressure can trigger dense detail before 48 ships", () => {
  const ships = Array.from({ length: 32 }, (_, id) => ({ sprite: { id }, x: 400, y: 300 }));
  const state = { triangles: 125000, calls: 60 };
  setBattleDetail(ships, 800, 600, 1, 0, state);
  assert.equal(ships[0].distant, false);
  state.calls = 93;
  setBattleDetail(ships, 800, 600, 1, 0, state);
  assert.equal(ships[0].distant, true);
  assert.equal(ships[1].distant, false);
});
