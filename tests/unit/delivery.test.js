import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CONTRACT_CARGO, DELIVERY_PORTS, FIRST_DELIVERY, deliveryFine, deliveryTerms,
} from "../../shared/delivery-contracts.js";
import { COURIER_HULL, DELIVERY_CARGO, DELIVERY_REWARD_ENGINE } from "../../shared/inventory.js";
import {
  acceptDeliveryContract, cancelDeliveryContract, completeDeliveryContract, deliveryOffers,
} from "../../server/delivery-contracts.js";
import {
  acceptFirstDelivery, completeFirstDelivery, createInventory, loseShipCargo, switchInventoryShip,
} from "../../server/inventory.js";

const pilot = "courier-test";
const start = "planet";

test("delivery offers use the planned distance and stay stable until acceptance", () => {
  const inventory = createInventory();
  for (const [origin, port] of Object.entries(DELIVERY_PORTS)) {
    const offers = deliveryOffers(inventory, pilot, origin);
    assert.deepEqual(offers, deliveryOffers(inventory, pilot, origin));
    assert.equal(new Set(offers.map(({ finish }) => finish)).size, 3);
    const sorted = [...offers].sort((a, b) => a.distance - b.distance);
    assert.ok(sorted.at(-1).credits > sorted[0].credits);
    for (const offer of offers) {
      assert.notEqual(DELIVERY_PORTS[offer.finish].system, port.system);
      assert.equal(offer.distance, deliveryTerms(offer.finish, origin).distance);
      assert.equal(offer.credits, 145 + Math.ceil(offer.distance / 100));
    }
  }
  assert.deepEqual(deliveryOffers(inventory, pilot, "pirate-station"), []);
  assert.equal(FIRST_DELIVERY.distance, 460);
});

test("acceptance needs room and completion pays the promised reward only once at the destination", () => {
  const inventory = createInventory();
  const [offer] = deliveryOffers(inventory, pilot, start);
  inventory.cargo.fill("ironOre");
  assert.equal(acceptDeliveryContract(inventory, offer, start, pilot), false);
  inventory.cargo[0] = null;
  assert.ok(acceptDeliveryContract(inventory, offer, start, pilot));
  assert.equal(inventory.cargo[0], CONTRACT_CARGO);
  assert.deepEqual(deliveryOffers(inventory, pilot, start), []);
  assert.equal(completeDeliveryContract(inventory, offer, start), false);
  inventory.cargo[0] = null;
  assert.equal(completeDeliveryContract(inventory, offer, offer.finish), false);
  inventory.cargo[0] = CONTRACT_CARGO;
  assert.ok(completeDeliveryContract(inventory, offer, offer.finish));
  assert.equal(completeDeliveryContract(inventory, offer, offer.finish), false);
  assert.equal(inventory.credits, offer.credits);
  assert.equal(inventory.cargo[0], null);
  assert.ok(deliveryOffers(inventory, pilot, start).every(({ id }) => id !== offer.id));
});

test("only the side contract is lost and fined when both delivery containers are aboard", () => {
  const inventory = createInventory();
  assert.ok(acceptFirstDelivery(inventory));
  const [offer] = deliveryOffers(inventory, pilot, start);
  assert.ok(acceptDeliveryContract(inventory, offer, start, pilot));
  assert.ok(loseShipCargo(inventory, inventory.activeShipId));
  const contractFine = deliveryFine(offer.credits);
  const debt = -contractFine;
  assert.equal(inventory.credits, debt);
  assert.equal(inventory.firstDelivery, "accepted");
  assert.equal(inventory.deliveryContract, undefined);
  assert.deepEqual(inventory.deliveryFailure, {
    contract: { id: offer.id, load: offer.load, fine: contractFine },
  });
  assert.deepEqual(inventory.cargo.filter(Boolean), [DELIVERY_CARGO]);
  assert.equal(loseShipCargo(inventory, inventory.activeShipId), false);
  assert.equal(completeDeliveryContract(inventory, offer, offer.finish), false);
  assert.equal(inventory.credits, debt);
  assert.ok(completeFirstDelivery(inventory));
  assert.ok(inventory.cargo.includes(DELIVERY_REWARD_ENGINE));
  assert.equal(inventory.credits, FIRST_DELIVERY.credits + debt);
});

test("the first delivery survives death at zero credits, including in overflow cargo", () => {
  const inventory = createInventory();
  assert.ok(acceptFirstDelivery(inventory));
  inventory.cargo[0] = "ironOre";
  inventory.storedCargo = [DELIVERY_CARGO, "copperOre"];
  assert.ok(loseShipCargo(inventory, inventory.activeShipId));
  assert.ok(inventory.cargo.every((item) => item === null));
  assert.deepEqual(inventory.storedCargo, [DELIVERY_CARGO]);
  assert.equal(inventory.firstDelivery, "accepted");
  assert.equal(inventory.deliveryFailure, undefined);
  assert.equal(inventory.credits, 0);
});

test("cargo on a parked ship survives death on the active ship", () => {
  const inventory = createInventory();
  assert.ok(acceptFirstDelivery(inventory));
  const parked = inventory.activeShipId;
  inventory.ownedShips.push({ id: "courier", model: COURIER_HULL, cargo: ["ironOre"], equipment: {} });
  assert.ok(switchInventoryShip(inventory, "courier"));
  assert.ok(loseShipCargo(inventory, "courier"));
  assert.ok(inventory.ownedShips.find(({ id }) => id === parked).cargo.includes(DELIVERY_CARGO));
  assert.equal(inventory.firstDelivery, "accepted");
  assert.equal(inventory.deliveryFailure, undefined);
  assert.equal(inventory.credits, 0);
});

test("legacy contracts still pay their saved reward, and cancelling clears reserved cargo without a fine", () => {
  const inventory = createInventory();
  const contract = { id: "legacy", start, finish: "planet:nival:0", load: "filters", credits: 177 };
  inventory.deliveryContract = contract;
  inventory.cargo[0] = CONTRACT_CARGO;
  assert.ok(completeDeliveryContract(inventory, contract, contract.finish));
  assert.equal(inventory.credits, 177);
  const [offer] = deliveryOffers(inventory, pilot, start);
  assert.ok(acceptDeliveryContract(inventory, offer, start, pilot));
  inventory.cargo[0] = null;
  inventory.storedCargo = [CONTRACT_CARGO, "copperOre"];
  assert.ok(cancelDeliveryContract(inventory, offer));
  assert.deepEqual(inventory.storedCargo, ["copperOre"]);
  assert.equal(inventory.deliveryContract, undefined);
  assert.equal(inventory.credits, 177);
});
