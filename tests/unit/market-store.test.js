import test from "node:test";
import assert from "node:assert/strict";
import { TraderFleet } from "../../server/trader-fleet.js";
import { restoreMarket } from "../../server/market-store.js";
import { oreQuote } from "../../shared/ore-market.js";

test("market slots isolate concurrent rooms and recover stock with updated prices", async () => {
  const saved = new Map();
  const pool = {
    async query(sql, [id, data]) {
      if (sql.startsWith("SELECT")) return { rows: [{ quotes:saved.get(id) }] };
      saved.set(id, JSON.parse(data));
    },
  };
  const make = () => new TraderFleet({ tradeMarkets:new Map(), players:new Map() }, x=>x, x=>x, ()=>({x:0,y:0}),0);
  const fleet = make();
  const a = await restoreMarket(pool, fleet);
  const b = await restoreMarket(pool, make());
  const row = fleet.market.get("planet:ironOre");
  const first = a.history("planet:ironOre")[0];
  Object.assign(row,{stock:33,bought:11,sold:4});
  await Promise.all([a.close(),b.close()]);
  assert.equal(saved.size,2);
  const restored = make();
  const c = await restoreMarket(pool, restored);
  assert.deepEqual(c.history("planet:ironOre")[0], first);
  assert.equal(c.history("planet:ironOre", first.time + 300_000).at(-1).stock, 33);
  assert.equal(c.history("planet:ironOre", first.time + 86_400_000).length, 2);
  assert.deepEqual(restored.market.get("planet:ironOre"),{stock:33,bought:11,sold:4,...oreQuote("planet","ironOre",33)});
  await c.close();
});
