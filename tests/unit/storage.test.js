import assert from "node:assert/strict";
import { test } from "node:test";
import { createInventory, depositAtStation, withdrawFromStation, switchInventoryShip } from "../../server/inventory.js";
import { CONTRACT_CARGO } from "../../shared/delivery-contracts.js";

test("station transfers guard contract cargo, occupied cells and invalid destinations", () => {
  const pilot = { ...createInventory(), cargo: [CONTRACT_CARGO, "ironOre", null, "shield"],
    cargoExtras: { ironOre: 2 }, stationStorage: { ironOre: 5, shield: 2 } };
  const before = structuredClone(pilot);
  for (const slot of [0, -1, 4, "0", "constructor"]) assert.equal(depositAtStation(pilot, slot), false);
  for (const slot of [0, 3, -1, 4, "2", null]) assert.equal(withdrawFromStation(pilot, "ironOre", slot), false);
  assert.deepEqual(pilot, before);
  assert.ok(withdrawFromStation(pilot, "shield", 2));
  assert.equal(pilot.stationStorage.shield, 1);
  assert.ok(withdrawFromStation(pilot, "ironOre", 1));
  assert.equal(pilot.cargoExtras.ironOre, 7);
  assert.ok(depositAtStation(pilot, 1));
  assert.equal(pilot.stationStorage.ironOre, 8);
  assert.ok(depositAtStation(pilot, "module"));
  assert.equal(pilot.equipment.module, null);
  pilot.ownedShips.push({ id: "built-vega", model: "vega", cargo: Array(10).fill(null), equipment: {} });
  assert.ok(switchInventoryShip(pilot, "built-vega"));
  assert.ok(withdrawFromStation(pilot, "ironOre", 9));
  assert.equal(pilot.cargo[9], "ironOre");
  assert.equal(pilot.cargoExtras.ironOre, 7);
  assert.ok(switchInventoryShip(pilot, "initial"));
  assert.equal(pilot.cargo[1], null);
  assert.equal(pilot.cargoExtras.ironOre, undefined);
});
