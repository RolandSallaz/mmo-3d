import assert from "node:assert/strict";
import { test } from "node:test";
import { createFieldAsteroid, FIELD_ASTEROID_COUNT, fieldLoot } from "../../server/meteorites.js";
import { miningSystems, WORLD_SIZE } from "../../shared/world.js";

test("regular belts have small asteroids and the central field has large ones", () => {
  const fields = miningSystems(WORLD_SIZE);
  for (const field of fields) {
    const rocks = Array.from({ length: FIELD_ASTEROID_COUNT }, (_, index) => createFieldAsteroid(field, index, () => .5));
    const health = rocks.map(({ maxHp }) => maxHp);
    const radius = rocks.map((rock) => rock.radius);
    assert.deepEqual([Math.min(...health), Math.max(...health)], field.rich ? [100, 208] : [10, 30]);
    assert.deepEqual([Math.min(...radius), Math.max(...radius)], field.rich ? [80, 148] : [18, 38]);
  }
});

test("rich asteroids scatter three to five collectible piles, and normal ones drop one", () => {
  const rock = { x: 1000, y: 2000 };
  for (const field of miningSystems(WORLD_SIZE)) {
    for (const [draw, expected] of [[0, 3], [.5, 4], [.999, 5]]) {
      const drops = fieldLoot(rock, field, () => draw);
      assert.equal(drops.length, field.rich ? expected : 1);
      assert.equal(new Set(drops.map(({ x, y }) => `${x}:${y}`)).size, drops.length);
      assert.ok(drops.every(({ item }) => field.loot.some(([resource]) => item === resource)));
    }
  }
});
