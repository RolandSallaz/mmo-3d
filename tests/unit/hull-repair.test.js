import assert from "node:assert/strict";
import { test } from "node:test";
import { repairHull } from "../../server/hull-repair.js";
import { buyEquipment, createInventory, moveInventoryItem } from "../../server/inventory.js";
import { REPAIR_DROID, REPAIR_DROID_PRICE } from "../../shared/inventory.js";

test("a deployed droid restores one hull point per second up to full health", () => {
  const ship = { repairDroid: true, online: true, landing: "", hp: 16, maxHp: 20, shield: 5 };
  repairHull(ship, 100);
  repairHull(ship, 1099);
  assert.equal(ship.hp, 16);
  repairHull(ship, 1100);
  assert.equal(ship.hp, 17);
  repairHull(ship, 3500);
  assert.equal(ship.hp, 19);
  repairHull(ship, 9000);
  assert.equal(ship.hp, 20);
  assert.equal(ship.shield, 5);
  ship.hp = 18;
  repairHull(ship, 9500);
  assert.equal(ship.hp, 18);
  repairHull(ship, 10500);
  assert.equal(ship.hp, 19);
});

test("unequipping, launching, docking, disconnecting or destruction resets the repair timer", () => {
  for (const inactive of [{ repairDroid: false }, { landing: "launching" }, { landing: "landing" }, { landing: "landed" }, { online: false }, { hp: 0 }]) {
    const ready = { repairDroid: true, online: true, landing: "", hp: 10, maxHp: 20 };
    const ship = { ...ready };
    repairHull(ship, 0);
    Object.assign(ship, inactive);
    repairHull(ship, 2500);
    assert.equal(ship.hp, inactive.hp ?? ready.hp);
    Object.assign(ship, ready);
    repairHull(ship, 3000);
    repairHull(ship, 3999);
    assert.equal(ship.hp, 10);
    repairHull(ship, 4000);
    assert.equal(ship.hp, 11);
  }
});

test("repair droids require the listed price and cargo space, and fit the module slot", () => {
  const inventory = createInventory();
  inventory.equipment.module = null;
  const order = { item: REPAIR_DROID, side: "buy", quantity: 1, total: REPAIR_DROID_PRICE };
  assert.ok(buyEquipment(inventory, order));
  inventory.credits = REPAIR_DROID_PRICE;
  assert.ok(buyEquipment(inventory, { ...order, total: 1 }));
  assert.ok(buyEquipment(inventory, { ...order, quantity: 2 }));
  inventory.cargo.fill("ironOre");
  assert.ok(buyEquipment(inventory, order));
  assert.equal(inventory.credits, REPAIR_DROID_PRICE);
  inventory.cargo[0] = null;
  assert.equal(buyEquipment(inventory, order), undefined);
  assert.equal(inventory.credits, 0);
  assert.ok(moveInventoryItem(inventory, 0, "module"));
  assert.equal(inventory.equipment.module, REPAIR_DROID);
});
