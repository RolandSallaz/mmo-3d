import assert from "node:assert/strict";
import { test } from "node:test";
import { TraderFleet } from "../../server/trader-fleet.js";
import { DELIVERY_PORTS } from "../../shared/delivery-contracts.js";
import { ORE_STOCK_LIMIT } from "../../shared/ore-market.js";

function setupFleet() {
  const room = {
    dockPosition: () => ({ x: 0, y: 0 }),
    launchShip(ship) { ship.landing = "launching"; },
  };
  const fleet = new TraderFleet({ players: new Map(), tradeMarkets: new Map() }, (ship) => ship,
    (quote) => quote, room.dockPosition, 0);
  return { fleet, room };
}

test("traders choose an interstellar destination with cargo or when repositioning empty", () => {
  const { fleet, room } = setupFleet();
  for (const pilot of fleet.pilots.values()) {
    const deal = fleet.chooseDeal(pilot);
    if (deal) assert.notEqual(DELIVERY_PORTS[deal.port].system, DELIVERY_PORTS[pilot.port].system);
    pilot.credits = 0;
    fleet.service(pilot, room, 20_000);
    assert.equal(pilot.ship.landing, "launching");
    assert.notEqual(DELIVERY_PORTS[pilot.destination].system, DELIVERY_PORTS[pilot.port].system);
  }
});

test("a trader with a full destination market redirects its cargo to another system", () => {
  const { fleet, room } = setupFleet();
  const pilot = [...fleet.pilots.values()].find(({ port }) => port === "arid");
  pilot.cargo = { item: "ironOre", quantity: 3 };
  for (const port of Object.keys(DELIVERY_PORTS)) fleet.market.get(`${port}:ironOre`).stock = ORE_STOCK_LIMIT;
  fleet.market.get("planet:ironOre").stock = 0;
  fleet.market.get("planet:nival:0:ironOre").stock = 0;
  fleet.service(pilot, room, 5000);
  assert.equal(pilot.destination, "planet:nival:0");
  assert.equal(pilot.ship.landing, "launching");
  assert.equal(pilot.cargo.quantity, 3);
});

test("exchange reserves all resources together and releases them on a failed fill", async () => {
  const { fleet } = setupFleet();
  const iron = fleet.market.get("planet:ironOre");
  const copper = fleet.market.get("planet:copperOre");
  const stocks = () => [iron.stock, copper.stock];
  const before = stocks();
  const buy = { item: "ironOre", side: "buy", quantity: 1, total: iron.ask };
  const sell = { item: "copperOre", side: "sell", quantity: 1, total: copper.bid };
  for (const bad of [null, [], [buy, buy], [buy, { ...sell, total: 0 }], [{ ...buy, quantity: -1 }]]) {
    assert.ok(await fleet.trade("planet", bad, assert.fail));
  }
  assert.equal(await fleet.trade("planet", [buy, sell], async () => {
    assert.ok(await fleet.trade("planet", [sell], assert.fail));
    return "rejected";
  }), "rejected");
  assert.deepEqual(stocks(), before);
  assert.equal(await fleet.trade("planet", [buy, sell], () => undefined), undefined);
  assert.deepEqual(stocks(), [before[0] - 1, before[1] + 1]);
});
