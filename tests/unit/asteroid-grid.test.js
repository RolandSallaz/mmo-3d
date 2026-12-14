import assert from "node:assert/strict";
import { test } from "node:test";
import { AsteroidGrid } from "../../server/asteroid-grid.js";
import { createAsteroidNavigator } from "../../server/asteroid-navigation.js";
import { firstMeteoriteImpact } from "../../server/meteorites.js";
import { advanceNoctil, createNoctilBrain } from "../../server/noctil-ai.js";
import { miningSystems, WORLD_SIZE } from "../../shared/world.js";

test("the asteroid grid finds each overlapping rock once across cell and field boundaries", () => {
  const rocks = [
    { x: 510, y: 510, radius: 148 },
    { x: 1024, y: 512, radius: 34 },
    ...miningSystems(WORLD_SIZE).map(({ x, y }) => ({ x, y, radius: 90 })),
  ];
  const grid = new AsteroidGrid(rocks);
  const buffer = [];
  for (const center of rocks) {
    for (const offset of [0, 100, 148, 269, 512, 730]) {
      const point = { x: center.x + offset, y: center.y };
      for (const range of [0, 21, 60, 294, 1000]) {
        const expected = rocks.filter(rock => Math.hypot(point.x - rock.x, point.y - rock.y) <= range + rock.radius);
        const actual = grid.nearby(point, range, buffer);
        assert.equal(actual, buffer);
        assert.equal(actual.length, expected.length);
        assert.deepEqual(new Set(actual), new Set(expected));
      }
    }
  }
});

test("a fast crossing hits a small asteroid even when both endpoints are clear", () => {
  const rock = { x: 511, y: 511, radius: 9 };
  const grid = new AsteroidGrid([rock]);
  const ship = { x: 541, y: 511, previous: { x: 481, y: 511 }, radius: 13 };
  const [candidate] = grid.nearby(ship, ship.radius + 60);
  assert.equal(candidate, rock);
  assert.ok(firstMeteoriteImpact(candidate, candidate, candidate.radius, [ship]));
});

test("a dormant noctil skips lookups and a rock in a neighboring cell blocks its sight", () => {
  const alien = { x: 500, y: 500, radius: 24, hp: 10, maxHp: 10, heading: Math.PI / 2 };
  const pilot = { id: "pilot", ship: { x: 700, y: 500 } };
  const brain = createNoctilBrain(alien.x, alien.y, 0, undefined, "belt");
  const grid = new AsteroidGrid([{ x: 670, y: 500, radius: 15 }]);
  advanceNoctil(alien, brain, [], { nearby: assert.fail }, 1 / 30);
  assert.equal(brain.target, undefined);
  advanceNoctil(alien, brain, [pilot], grid, 1 / 30);
  assert.equal(brain.target, pilot.id);
  assert.equal(alien.charging, false);
  advanceNoctil(alien, brain, [pilot], new AsteroidGrid([]), 1 / 30);
  assert.equal(alien.charging, true);
});

test("cached A* edges work in both directions and disappear when the field is rebuilt", () => {
  const rocks = [{ x: 500, y: 500, radius: 40 }, { x: 870, y: 470, radius: 50 }];
  const a = { x: 50, y: 500 };
  const b = { x: 1400, y: 500 };
  const navigate = createAsteroidNavigator(rocks);
  for (const [start, end] of [[a, b], [b, a], [a, b]]) {
    const route = navigate(start, [end]);
    assert.deepEqual(route, createAsteroidNavigator(rocks)(start, [end]));
    assert.ok(route.length > 1);
    assert.deepEqual(route.at(-1), end);
    let from = start;
    for (const point of route) {
      assert.equal(firstMeteoriteImpact(from, point, 110, rocks), undefined);
      from = point;
    }
  }
  assert.deepEqual(createAsteroidNavigator([])(a, [b]), [b]);
});
