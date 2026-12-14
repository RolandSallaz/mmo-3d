import assert from "node:assert/strict";
import { test } from "node:test";
import { MiningAnomalies } from "../../server/anomalies.js";
import { AsteroidGrid } from "../../server/asteroid-grid.js";
import { miningSystems, WORLD_SIZE } from "../../shared/world.js";

const fields = miningSystems(WORLD_SIZE);
const [belt] = fields;
function makeRoom(rocks = []) {
  const signals = [];
  const drops = [];
  const room = {
    fieldPilots: new Map(fields.map(field => [field.id, []])),
    asteroidGrid: new AsteroidGrid(rocks),
    clients: { getById: id => ({ send: (type, text) => signals.push({ id, type, text }) }) },
    spawnSpaceLoot(x, y, item, now, duration) { drops.push({ x, y, item, now, duration }); },
  };
  return { room, signals, drops, pilots: room.fieldPilots.get(belt.id) };
}

test("signals reach local pilots, the ore is temporary and the room enforces a cooldown", () => {
  const { room, signals, drops, pilots } = makeRoom();
  const anomalies = new MiningAnomalies(0, () => 0);
  pilots.push({ id: "local", ship: belt }, { id: "far", ship: { ...belt, x: belt.x + 12000 } });
  anomalies.update(room, 44_999);
  assert.equal(drops.length, 0);
  anomalies.update(room, 45_000);
  assert.deepEqual(drops.map(drop => drop.item), ["iridiumOre", "iridiumOre", "cobaltOre"]);
  assert.ok(drops.every(drop => drop.duration === 90_000));
  assert.equal(signals.length, 1);
  assert.equal(signals[0].id, "local");
  assert.equal(signals[0].type, "loot:notice");
  assert.match(signals[0].text, /Дальний пояс/);
  anomalies.update(room, 284_999);
  assert.equal(drops.length, 3);
  anomalies.update(room, 285_000);
  assert.equal(drops.length, 6);
});

test("no signals spawn in empty sectors or around landing ships and blocked positions are skipped", () => {
  const rock = { x: belt.x + 450, y: belt.y, radius: 140 };
  const { room, pilots, drops } = makeRoom([rock]);
  const anomalies = new MiningAnomalies(0, () => 0);
  anomalies.update(room, 45_000);
  pilots.push({ id: "pilot", ship: { ...belt, landing: "approach" } });
  anomalies.update(room, 50_000);
  assert.equal(drops.length, 0);
  pilots[0].ship.landing = "";
  anomalies.update(room, 55_000);
  assert.equal(drops.length, 3);
  assert.ok(drops.every(drop => Math.hypot(drop.x - rock.x, drop.y - rock.y) > rock.radius + 110));
});
