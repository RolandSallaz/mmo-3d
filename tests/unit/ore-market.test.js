import assert from "node:assert/strict";
import { test } from "node:test";
import { FIRST_DELIVERY } from "../../shared/delivery-contracts.js";
import { ORE_PRODUCTION, ORE_STOCK_LIMIT, ORE_VALUES, oreOrderTotal, oreQuote } from "../../shared/ore-market.js";
import { createInventory, tradeOre } from "../../server/inventory.js";

test("ore remains cheaper than a delivery and each ore has profitable routes between ports", () => {
  for (const [item, basePrice] of Object.entries(ORE_VALUES)) {
    const asks = [];
    const bids = [];
    for (const port of Object.keys(ORE_PRODUCTION)) {
      for (let stock = 0; stock <= ORE_STOCK_LIMIT; stock++) {
        const { ask, bid } = oreQuote(port, item, stock);
        assert.ok(ask > bid && bid > 0);
        if (stock < ORE_STOCK_LIMIT) {
          const stocked = oreQuote(port, item, stock + 1);
          assert.ok(stocked.ask <= ask && stocked.bid <= bid);
          bids.push(bid);
        }
        if (stock > 0) asks.push(ask);
      }
    }
    const mostValuableSale = Math.max(...bids);
    assert.ok(Math.max(...asks) - Math.min(...asks) <= Math.ceil(basePrice * .20));
    assert.ok(mostValuableSale > Math.min(...asks), `No profitable route for ${item}`);
    assert.ok(2 * mostValuableSale < FIRST_DELIVERY.credits / 2);
  }
});

test("buying then selling the same batch at the same port loses the spread", () => {
  const port = "planet";
  const item = "copperOre";
  const stock = 20;
  const quantity = 5;
  const cost = oreOrderTotal(port, item, stock, "buy", quantity);
  const revenue = oreOrderTotal(port, item, stock - quantity, "sell", quantity);
  assert.equal(cost - revenue, quantity);
});

test("ore trades stack in one slot and rejected trades preserve credits and cargo", () => {
  const inventory = createInventory();
  const item = "cobaltOre";
  const buy = { item, side: "buy", quantity: 3 };
  const sell = { item, side: "sell", quantity: 2 };
  const before = structuredClone(inventory);
  assert.ok(tradeOre(inventory, buy, 60));
  assert.deepEqual(inventory, before);
  inventory.credits = 100;
  inventory.cargo.fill("ironOre");
  assert.ok(tradeOre(inventory, buy, 60));
  assert.equal(inventory.credits, 100);
  inventory.cargo[0] = null;
  assert.equal(tradeOre(inventory, buy, 60), undefined);
  assert.equal(inventory.cargo[0], item);
  assert.equal(inventory.cargoExtras[item], 2);
  assert.equal(inventory.credits, 40);
  assert.equal(tradeOre(inventory, sell, 38), undefined);
  assert.equal(inventory.cargo[0], item);
  assert.equal(inventory.cargoExtras[item], undefined);
  assert.equal(inventory.credits, 78);
  assert.ok(tradeOre(inventory, sell, 38));
  assert.equal(inventory.cargo[0], item);
  assert.equal(inventory.credits, 78);
});
