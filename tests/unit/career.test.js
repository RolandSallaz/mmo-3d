import test from "node:test";
import assert from "node:assert/strict";
import { recordDelivery, recordEncounter, recordSurvey } from "../../server/career.js";
import { workshopOrder } from "../../server/workshop.js";
import { createInventory } from "../../server/inventory.js";

test("samples unlock conversion of an ordinary shield into a prism", () => {
  const inventory = { ...createInventory(), skills: { explorer: 1 }, credits: 130,
    cargo: ["shield","iridiumOre","cobaltOre",null], cargoExtras: { iridiumOre:5, cobaltOre:4 } };
  const order = { side:"craft", item:"prism", total:130, quantity:1 };
  assert.ok(workshopOrder(inventory, order));
  for (let i=0; i<3; i++) recordSurvey(inventory);
  assert.equal(inventory.pilotXp,15);
  assert.equal(workshopOrder(inventory, order),undefined);
  assert.deepEqual(inventory.cargo,["prism",null,null,null]);
  assert.deepEqual(inventory.cargoExtras,{});
});

test("reputation distinguishes civilian losses, deliveries and pirate bounties", () => {
  const inventory = { ...createInventory(), skills:{ defender:2 } };
  recordEncounter(inventory,"civilian");
  recordDelivery(inventory);
  recordEncounter(inventory,"pirate");
  assert.deepEqual(inventory.standing,{ patrol:0, merchants:-2 });
  assert.equal(inventory.credits,42);
});
