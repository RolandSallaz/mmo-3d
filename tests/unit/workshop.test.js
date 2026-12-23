import { fireLasers } from "../../server/laser.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { buyEquipment, createInventory, loseShipCargo, switchInventoryShip } from "../../server/inventory.js";
import { deliveryOffers } from "../../server/delivery-contracts.js";
import { recordOrePickup, workshopOrder } from "../../server/workshop.js";
import { CARGO_SIZE } from "../../shared/inventory.js";
import { bestResale, oreOrderTotal } from "../../shared/ore-market.js";
import { catalogPrice, pilotProgress, recipeQuote, productionCost, orderFee, MARKET_GOODS } from "../../shared/workshop.js";

function order(state, side, item, total = 0) {
  return workshopOrder(state, { side, item, quantity: 1, total });
}

test("production consumes stacks, uses released holds and refuses invalid orders without mutation", () => {
  const pilot = { ...createInventory(), credits: 40,
    cargo: ["ironOre", "cobaltOre", "shield", "shield"], cargoExtras: { ironOre: 2, cobaltOre: 1 } };
  const unchanged = structuredClone(pilot);
  for (const [id, price] of [["constructor", 0], ["alloy", 0], ["alloy", 5], ["shield", 35]]) {
    assert.ok(order(pilot, "craft", id, price));
    assert.deepEqual(pilot, unchanged);
  }
  delete pilot.cargoExtras.cobaltOre;
  assert.equal(order(pilot, "craft", "alloy", 5), undefined);
  assert.deepEqual(pilot.cargo, ["ironOre", "alloy", "shield", "shield"]);
  assert.deepEqual(pilot.cargoExtras, {});
  assert.equal(pilot.credits, 35);
  assert.equal(pilot.pilotXp, 5);
});

test("construction grants one working scout and insurance follows the original ship", () => {
  const pilot = { ...createInventory(), credits: 500,
    cargo: ["alloy", "ironOre", "cobaltOre", "iridiumOre"], cargoExtras: { ironOre: 14, cobaltOre: 9, iridiumOre: 7 } };
  assert.equal(order(pilot, "insure", pilot.activeShipId, 25), undefined);
  assert.ok(order(pilot, "insure", pilot.activeShipId, 25));
  pilot.ownedShips.push({ id: "built-vega", model: "vega" });
  assert.equal(order(pilot, "craft", "scout", 450), undefined);
  assert.equal(recipeQuote(pilot, "scout").reason, "Уже в ангаре");
  pilot.cargo[0] = "ironOre";
  pilot.cargoExtras.ironOre = 99;
  assert.ok(switchInventoryShip(pilot, "built-scout"));
  assert.equal(pilot.cargo.length, CARGO_SIZE);
  assert.equal(pilot.equipment.engine, null);
  pilot.cargo[0] = "ironOre";
  assert.ok(loseShipCargo(pilot, pilot.activeShipId));
  assert.equal(pilot.credits, 25);
  assert.ok(loseShipCargo(pilot, "initial"));
  assert.equal(pilot.credits, 275);
  assert.deepEqual(pilot.orePolicies, []);
});

test("experience and skill points gate mining yields, delivery rewards and shop discounts", () => {
  const pilot = createInventory();
  assert.ok(order(pilot, "train", "miner"));
  pilot.pilotXp = 350;
  assert.ok(order(pilot, "train", "toString"));
  for (let i = 0; i < 3; i++) assert.equal(order(pilot, "train", "miner"), undefined);
  assert.ok(order(pilot, "train", "miner"));
  pilot.cargo[0] = "ironOre";
  for (let i = 0; i < 10; i++) recordOrePickup(pilot, "ironOre");
  assert.equal(pilot.cargoExtras.ironOre, 3);
  assert.equal(pilot.pilotXp, 370);
  const [base] = deliveryOffers(pilot, "test", "planet");
  for (const skill of ["courier", "engineer", "merchant"]) assert.equal(order(pilot, "train", skill), undefined);
  assert.equal(pilotProgress(pilot).points, 1);
  assert.equal(deliveryOffers(pilot, "test", "planet")[0].credits, Math.floor(base.credits * 1.05));
  assert.equal(recipeQuote(pilot, "engine30").total, 14);
  assert.equal(catalogPrice(pilot, "repairDroid"), 323);
  pilot.credits = 323;
  assert.equal(buyEquipment(pilot, { item: "repairDroid", quantity: 1, total: 323, side: "buy" }), undefined);
  assert.equal(pilot.credits, 0);
});

test("trade tips use the entire batch and skip ports without enough storage", () => {
  const quotes = new Map([["arid:ironOre", { stock: 80 }], ["planet:ironOre", { stock: 0 }]]);
  const profit = oreOrderTotal("planet", "ironOre", 0, "sell", 3) - oreOrderTotal("arid", "ironOre", 80, "buy", 3);
  assert.deepEqual(bestResale(quotes, "arid", "ironOre", 3), { port: "planet", profit });
  quotes.get("planet:ironOre").stock = 78;
  assert.equal(bestResale(quotes, "arid", "ironOre", 3), undefined);
});

test("frontier hulls have independent holds and the separator adds one ore every five pickups", () => {
  for (const [model, slots, cost] of [["falcon", 12, 520], ["atlasFreighter", 36, 650]]) {
    const pilot = { ...createInventory(), credits: 800, cargo: ["alloy", "copperOre", "iridiumOre", model === "falcon" ? "cobaltOre" : "ironOre"],
      cargoExtras: { copperOre: 17, iridiumOre: 14, [model === "falcon" ? "cobaltOre" : "ironOre"]: 25 } };
    pilot.ownedShips.push({ id: "built-vega", model: "vega" });
    assert.equal(order(pilot, "craft", model, cost), undefined);
    assert.equal(recipeQuote(pilot, model).reason, "Уже в ангаре");
    assert.ok(switchInventoryShip(pilot, "built-" + model));
    assert.equal(pilot.cargo.length, slots);
    pilot.equipment.module = "separator";
    pilot.cargo[0] = "ironOre";
    for (let i = 0; i < 5; i++) recordOrePickup(pilot, "ironOre");
    assert.equal(pilot.cargoExtras.ironOre, 1);
    assert.ok(switchInventoryShip(pilot, "initial"));
    assert.equal(pilot.cargo.length, 4);
  }
});

test("the courier unlocks Vega, then one specialization until level ten", () => {
  const pilot = { ...createInventory(), credits: 2200,
    cargo: ["alloy", "ironOre", "copperOre", "cobaltOre"], cargoExtras: { ironOre: 5, copperOre: 3, cobaltOre: 2 } };
  const initial = structuredClone(pilot);
  assert.match(order(pilot, "craft", "vega", 180), /Стриж/);
  assert.match(order(pilot, "craft", "falcon", 520), /Вегу/);
  assert.deepEqual(pilot, initial);
  pilot.ownedShips.push({ id: "materials-scout", model: "courier" });
  assert.equal(order(pilot, "craft", "vega", 180), undefined);
  assert.ok(switchInventoryShip(pilot, "built-vega"));
  assert.equal(pilot.cargo.length, 10);
  pilot.cargo.splice(0, 5, "alloy", "ironOre", "copperOre", "cobaltOre", "iridiumOre");
  pilot.cargoExtras = { ironOre: 23, copperOre: 29, cobaltOre: 11, iridiumOre: 21 };
  assert.equal(order(pilot, "craft", "falcon", 520), undefined);
  pilot.cargo[0] = "alloy";
  pilot.pilotXp = 639;
  const before = structuredClone(pilot);
  assert.match(order(pilot, "craft", "atlasFreighter", 650), /10/);
  assert.deepEqual(pilot, before);
  pilot.pilotXp++;
  assert.equal(order(pilot, "craft", "atlasFreighter", 650), undefined);
});

test("Falcon has a shorter laser cooldown", () => {
  const cooldown = model => fireLasers({ x: 200, y: 200, heading: 0, model, weaponLeft: "starterLaser" },
    { x: 200, y: 150 }, [0,0,0], 1, 1000)[0].cooldown;
  assert.equal(cooldown("falcon"), Math.round(cooldown("vega") * .85));
});

test("manufacturing uses intermediate parts, skill discounts and rocket level requirements", () => {
  const pilot = { ...createInventory(), credits: 5000, cargo: ["missile3", "cobaltOre", "iridiumOre", null],
    cargoExtras: { cobaltOre: 3, iridiumOre: 2 } };
  assert.ok(MARKET_GOODS.includes("ion"));
  assert.equal(productionCost("missile4"), 1775);
  assert.ok(productionCost("missile4", {skills: { engineer: 2 }}) < 1775);
  assert.equal(orderFee("missile4", 2000), 60);
  assert.equal(orderFee("ironOre", 2000), 0);
  assert.match(order(pilot, "craft", "missile4", 240), /7-го уровня/);
  pilot.pilotXp = 250;
  assert.equal(order(pilot, "craft", "missile4", 240), undefined);
  assert.deepEqual(pilot.cargo, ["missile4", null, null, null]);
  assert.equal(pilot.credits, 4760);
});
