import { ORE_PRODUCTION, ORE_STOCK_LIMIT } from "../shared/ore-market.js";

// Each process owns a named world, each concurrent room gets its own market.
const occupied = new Set();

export async function restoreMarket(pool, traders) {
  let slot = 0;
  while (occupied.has(slot)) slot++;
  occupied.add(slot);
  const id = (process.env.MMO_WORLD_ID || "world") + ":" + slot;
  let previous;
  try {
    const { rows } = await pool.query("SELECT quotes FROM world_markets WHERE id = $1", [id]);
    const snapshot = rows[0]?.quotes;
    for (const [port, items] of Object.entries(ORE_PRODUCTION)) {
      for (const item of Object.keys(items)) {
        const key = port + ":" + item;
        const saved = snapshot?.[key];
        if (!Number.isInteger(saved?.stock) || saved.stock < 0 || saved.stock > ORE_STOCK_LIMIT) continue;
        const row = traders.market.get(key);
        traders.setStock(row, port, item, saved.stock);
        row.bought = saved.bought >>> 0;
        row.sold = saved.sold >>> 0;
      }
    }
  } catch (error) {
    occupied.delete(slot);
    throw error;
  }
  let pending = Promise.resolve();
  function save() {
    pending = pending.catch(() => {}).then(async () => {
      const data = {};
      for (const [key, { stock, bought, sold }] of traders.market) data[key] = { stock, bought, sold };
      const json = JSON.stringify(data);
      if (previous === json) return;
      await pool.query(`INSERT INTO world_markets(id, quotes) VALUES ($1,$2)
        ON CONFLICT (id) DO UPDATE SET quotes = excluded.quotes`, [id, json]);
      previous = json;
    });
    return pending;
  }
  return {
    save,
    async close() {
      try { await save(); } finally { occupied.delete(slot); }
    },
  };
}
