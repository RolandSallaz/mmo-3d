import assert from "node:assert/strict";
import { test } from "node:test";
import { buyEquipment, createInventory, moveInventoryItem } from "../../server/inventory.js";
import { missileSalvos } from "../../server/missiles.js";
import { catalogPrice, pilotProgress } from "../../shared/workshop.js";
import { MISSILE_MODELS } from "../../shared/equipment.js";

const player = { x: 5000, y: 5000, heading: 0, model: "capsule" };
const target = { x: 5000, y: 4800 };
const worldSize = 10000;

for (const [id, count] of [["missile3", 3], ["missile4", 4], ["missile", 5]]) {
  test(`Вихрь РК-${count} can be bought and fires ${count} rockets every five seconds`, () => {
    const inventory = createInventory();
    const price = MISSILE_MODELS[id].price;
    inventory.pilotXp = 640;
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

for (const [item, price, xp, level] of [["missile3", 1200, 65, 4], ["missile4", 2400, 250, 7], ["missile", 4200, 640, 10]]) {
  test(`${item} needs level ${level} even with a full merchant discount`, () => {
    const pilot = createInventory();
    assert.equal(catalogPrice(pilot, item), price);
    pilot.skills = { merchant: 3 };
    pilot.credits = price;
    const order = { item, side: "buy", quantity: 1, total: price * 85 / 100 };
    for (const points of [0, xp - 1]) {
      pilot.pilotXp = points;
      const before = structuredClone(pilot);
      assert.match(buyEquipment(pilot, order), new RegExp(level + "-го уровня"));
      assert.deepEqual(pilot, before);
    }
    pilot.pilotXp = xp;
    assert.equal(pilotProgress(pilot).level, level);
    assert.match(buyEquipment(pilot, { ...order, total: 120 }), /цену/);
    assert.equal(buyEquipment(pilot, order), undefined);
    assert.equal(pilot.credits, price - order.total);
    assert.equal(pilot.cargo[0], item);
  });
}
