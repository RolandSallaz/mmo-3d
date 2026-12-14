import test from "node:test";
import assert from "node:assert/strict";
import { recordEncounter } from "../../server/career.js";
import { createInventory } from "../../server/inventory.js";
import { tradeAtOutpost } from "../../server/outposts.js";
import { cargoAmount, LINK_RANGE, OUTPOSTS, outpostReward } from "../../shared/outposts.js";
import { JUMP_GATE_RADIUS, closestSystem, jumpGates, travelSystems, WORLD_SIZE } from "../../shared/world.js";
import { ITEMS } from "../../shared/inventory.js";

test("each sector has a distinct, reachable outpost with valid materials and rewards", () => {
  const systems = travelSystems(WORLD_SIZE);
  assert.equal(new Set([...OUTPOSTS.values()].map(site => site.name)).size, systems.length);
  for (const system of systems) {
    const site = OUTPOSTS.get("outpost:" + system.id);
    assert.equal(closestSystem(systems, site).id, system.id);
    for (const gate of jumpGates(WORLD_SIZE)) {
      assert.ok(Math.hypot(site.x - gate.x, site.y - gate.y) > LINK_RANGE + JUMP_GATE_RADIUS);
    }
    assert.ok(outpostReward(site));
    const state = createInventory();
    for (const [id, n] of Object.entries(site.needs ?? {})) {
      assert.ok(ITEMS[id]);
      state.cargo.push(...Array(n).fill(id));
    }
    if (site.trophy) recordEncounter(state, site.trophy, system.id);
    assert.equal(tradeAtOutpost(state, site, 100), undefined);
    for (const [id, n] of Object.entries(site.gives ?? {})) assert.equal(cargoAmount(state, id), n);
    assert.match(tradeAtOutpost(state, site, 101), /Повтор/);
  }
});

test("full holds preserve ingredients until the reward fits", () => {
  const site = OUTPOSTS.get("outpost:copper-belt");
  const state = createInventory();
  state.cargo = ["copperOre", "ironOre", "shield"];
  state.cargoExtras = { copperOre: 6, ironOre: 4 };
  const before = structuredClone(state);
  assert.match(tradeAtOutpost(state, site, 0), /место/);
  assert.deepEqual(state, before);
  state.cargo[2] = null;
  assert.equal(tradeAtOutpost(state, site, 0), undefined);
  assert.equal(cargoAmount(state, "shield"), 1);
  assert.equal(cargoAmount(state, "copperOre"), 2);
  assert.equal(cargoAmount(state, "ironOre"), 2);
});

test("a local kill provides one proof even after cooldown expires", () => {
  const state = createInventory();
  const site = OUTPOSTS.get("outpost:quiet-harbor");
  recordEncounter(state, "pirate", "lumena");
  assert.match(tradeAtOutpost(state, site, 0), /победы/);
  recordEncounter(state, "pirate", site.sector);
  const balance = state.credits;
  assert.equal(tradeAtOutpost(state, site, 0), undefined);
  assert.equal(state.credits, balance + site.credits);
  assert.match(tradeAtOutpost(state, site, 1_000_000), /победы/);
});
