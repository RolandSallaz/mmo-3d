import test from "node:test";
import assert from "node:assert/strict";
import { createInventory, wearEquipment, moveInventoryItem, depositAtStation, withdrawFromStation,
  unloadToStation, switchInventoryShip, loseShipCargo } from "../../server/inventory.js";
import { workshopOrder } from "../../server/workshop.js";
import { workingEquipment } from "../../shared/inventory.js";
import { repairRows, recipeQuote } from "../../shared/workshop.js";

test("wear follows each copy through swaps, storage, hull changes and cargo loss", () => {
  const inv = createInventory();
  inv.cargo[0] = "repairDroid";
  inv.wear = { 0: 23 };
  wearEquipment(inv, "initial", 1);
  wearEquipment(inv, "initial", 3);
  assert.ok(moveInventoryItem(inv, 0, "module"));
  assert.deepEqual(inv.wear, { 0: 4, module: 23 });
  assert.ok(depositAtStation(inv, 0));
  assert.ok(unloadToStation(inv));
  assert.ok(withdrawFromStation(inv, "repairDroid", 2));
  assert.ok(withdrawFromStation(inv, "repairDroid", 3));
  assert.deepEqual(inv.wear, { 2: 23, 3: 4 });
  assert.ok(moveInventoryItem(inv, 2, "module"));
  inv.ownedShips.push({ id:"other", model:"capsule", cargo:Array(4).fill(null), equipment:{} });
  switchInventoryShip(inv, "other");
  assert.equal(inv.wear, undefined);
  wearEquipment(inv, "initial", 12);
  loseShipCargo(inv, "initial");
  switchInventoryShip(inv, "initial");
  assert.deepEqual(inv.wear, { module: 35 });
});

test("broken modules go offline and repairs check credits, price, skill and duplicate payments", () => {
  const inv = createInventory();
  inv.equipment.engine = "engine20";
  inv.cargo[0] = "engine30";
  inv.wear = { 0: 1 };
  wearEquipment(inv, "initial", 99);
  wearEquipment(inv, "initial", 12);
  assert.equal(workingEquipment(inv).module, null);
  assert.equal(recipeQuote(inv, "engine40").ingredients[0].owned, 0);
  const repair = (item, total) => workshopOrder(inv, { side:"repair", item, total, quantity:1 });
  assert.equal(repair("engine", 0), undefined);
  assert.equal(workingEquipment(inv).engine, "engine20");
  const total = repairRows(inv)[0].price;
  assert.ok(repair("module", total));
  inv.credits = total;
  inv.skills = { engineer:2 };
  const discounted = repairRows(inv)[0].price;
  assert.ok(discounted < total);
  assert.ok(repair("module", total));
  assert.equal(repair("module", discounted), undefined);
  assert.equal(workingEquipment(inv).module, "repairDroid");
  assert.ok(repair("module", discounted));
  assert.equal(inv.credits, total - discounted);
  assert.equal(repair("all", repairRows(inv)[0].price), undefined);
  assert.equal(recipeQuote(inv, "engine40").ingredients[0].owned, 1);
});
