import assert from "node:assert/strict";
import { test } from "node:test";
import { buyEquipment, createInventory, moveInventoryItem } from "../../server/inventory.js";
import { missileSalvos } from "../../server/missiles.js";
import { MISSILE_MODELS } from "../../shared/equipment.js";

const player = { x: 5000, y: 5000, heading: 0, model: "capsule" };
const target = { x: 5000, y: 4800 };
const worldSize = 10000;

for (const [id, count] of [["missile3", 3], ["missile4", 4], ["missile", 5]]) {
  test(`Вихрь РК-${count} can be bought and fires ${count} rockets every five seconds`, () => {
    const inventory = createInventory();
    const price = MISSILE_MODELS[id].price;
    inventory.credits = price;
    assert.equal(buyEquipment(inventory, { item: id, side: "buy", quantity: 1, total: price }), undefined);
    assert.ok(moveInventoryItem(inventory, 0, "weapon-nose"));
    const ship = { ...player, weaponNose: inventory.equipment["weapon-nose"] };
    const readyAt = [0, 0, 0];
    assert.equal(missileSalvos(ship, target, readyAt, 100, worldSize, count - 1).length, 0);
    assert.equal(missileSalvos(ship, target, readyAt, 100, worldSize, count).length, count);
    assert.equal(missileSalvos(ship, target, readyAt, 5099, worldSize).length, 0);
    assert.equal(missileSalvos(ship, target, readyAt, 5100, worldSize).length, count);
  });
}
