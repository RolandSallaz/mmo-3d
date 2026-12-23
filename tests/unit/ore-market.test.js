import assert from "node:assert/strict";
import { test } from "node:test";
import { ORE_PRODUCTION, ORE_STOCK_LIMIT, ORE_VALUES, oreOrderTotal, oreQuote } from "../../shared/ore-market.js";
import { createInventory, exchangeOre, tradeOre } from "../../server/inventory.js";

test("ore follows bounded regional prices and each ore has profitable routes between ports", () => {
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
    assert.ok(Math.max(...asks) - Math.min(...asks) <= Math.ceil(basePrice * .30));
    assert.ok(mostValuableSale > Math.min(...asks), `No profitable route for ${item}`);
    assert.ok(mostValuableSale <= Math.round(basePrice * 1.15));
    assert.ok(Math.min(...asks) >= Math.round(basePrice * .85));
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

test("ore exchanges reuse sale proceeds and slots without leaking rejected changes", () => {
  const state = { ...createInventory(), credits: 0, cargo: ["copperOre"] };
  const before = structuredClone(state);
  const sell = { item: "copperOre", side: "sell", quantity: 1, total: 18 };
  const buy = { item: "ironOre", side: "buy", quantity: 1, total: 14 };
  assert.ok(exchangeOre(state, [{ ...buy, total: 20 }, sell]));
  assert.deepEqual(state, before);
  assert.equal(exchangeOre(state, [buy, sell]), undefined);
  assert.deepEqual(state.cargo, ["ironOre"]);
  assert.equal(state.credits, 4);
});

test("ore volume limits stack purchases and same-port reselling gives no XP", () => {
  const pilot = { ...createInventory(), credits: 1000 };
  const initialXp = pilot.pilotXp;
  const order = { item: "ironOre", quantity: 20, side: "buy" };
  assert.equal(tradeOre(pilot, order, 200), undefined);
  assert.match(tradeOre(pilot, { ...order, quantity: 1 }, 10), /вместимость/);
  assert.equal(tradeOre(pilot, { ...order, side: "sell" }, 180), undefined);
  assert.equal(pilot.pilotXp, initialXp);
  assert.equal(pilot.credits, 980);
});
