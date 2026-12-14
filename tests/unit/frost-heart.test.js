import test from "node:test";
import assert from "node:assert/strict";
import { updateFrostStrike } from "../../server/frost-heart.js";
import { FROST, frostZones } from "../../shared/cryonite.js";

test("the frost heart locks its warning, lets a pilot escape and never hits twice in intersecting zones", () => {
  const boss = { hp: FROST.hp, maxHp: FROST.hp, x: 0, y: 0 };
  const brain = {};
  const runner = { ship: { x: 60, y: 0 } };
  const other = { ship: { x: 80, y: 0 } };
  const hits = [];
  const tick = time => updateFrostStrike(boss, brain, [runner, other], time, p => hits.push(p));
  tick(100);
  assert.equal(boss.strikeAt, 100 + FROST.warningMs);
  runner.ship.y += 150;
  boss.hp /= 2;
  tick(boss.strikeAt - 1);
  assert.equal(frostZones(boss).length, 1);
  assert.equal(hits.length, 0);
  tick(boss.strikeAt);
  assert.deepEqual(hits, [other]);
  tick(brain.nextStrike - 1);
  assert.equal(boss.strikeAt, 0);
  tick(brain.nextStrike);
  assert.equal(frostZones(boss).length, 3);
  runner.ship.x = other.ship.x + .9 * FROST.blastRadius;
  runner.ship.y = 0;
  tick(boss.strikeAt);
  assert.deepEqual(hits, [other, runner, other]);
});

test("cryonite sites keep the field centres, gates and outposts clear", async () => {
  const { cryoniteSites, FROST_HEART } = await import("../../shared/cryonite.js");
  const { miningSystems, WORLD_SIZE, jumpGates } = await import("../../shared/world.js");
  const { OUTPOSTS } = await import("../../shared/outposts.js");
  const fields = miningSystems(WORLD_SIZE);
  const sites = cryoniteSites(fields);
  const routes = [...jumpGates(WORLD_SIZE), ...OUTPOSTS.values()];
  assert.equal(sites.filter(s => s.kind === FROST_HEART).length, 1);
  for (const [sector, count] of [["belt", 4], ["frost-belt", 6], ["copper-belt", 4]]) {
    const field = fields.find(f => f.id === sector);
    const group = sites.filter(s => s.sector === sector);
    assert.equal(group.flatMap(s => s.patrols).length, count);
    for (const site of group) {
      const boss = site.kind === FROST_HEART;
      for (const point of boss ? [site] : site.patrols) {
        const distance = Math.hypot(point.x - field.x, point.y - field.y);
        assert.ok(distance + (boss ? FROST.radius : 24) < field.radius);
        assert.ok(distance > (boss ? FROST.range : 600));
        for (const route of routes) {
          assert.ok(Math.hypot(point.x - route.x, point.y - route.y) > (boss ? 1000 : 600));
        }
      }
    }
  }
});
