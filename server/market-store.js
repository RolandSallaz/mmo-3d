import { ORE_PRODUCTION, ORE_STOCK_LIMIT } from "../shared/ore-market.js";

// Each process owns a named world, each concurrent room gets its own market.
const occupied = new Set();

export async function restoreMarket(pool, traders) {
  let slot = 0;
  while (occupied.has(slot)) slot++;
  occupied.add(slot);
  const id = (process.env.MMO_WORLD_ID || "world") + ":" + slot;
  let previous;
  const samples = new Map();
  const interval = 300_000;
  const day = 86_400_000;
  function history(key, now = Date.now()) {
    const { ask, bid, stock } = traders.market.get(key);
    const points = (samples.get(key) ?? []).filter(point => point.time > now - day);
    const live = { time: now, ask, bid, stock };
    if (!points.length || now - points.at(-1).time >= interval) {
      points.push(live);
      samples.set(key, points);
      return points;
    }
    return points.at(-1).time === now ? points : [...points, live];
  }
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
        if (Array.isArray(saved.history)) samples.set(key, saved.history.slice(-288));
      }
    }
  } catch (error) {
    occupied.delete(slot);
    throw error;
  }
  for (const key of traders.market.keys()) history(key);
  let pending = Promise.resolve();
  function save() {
    pending = pending.catch(() => {}).then(async () => {
      const data = {};
      for (const [key, { stock, bought, sold }] of traders.market) {
        history(key);
        data[key] = { stock, bought, sold, history: samples.get(key) };
      }
      const json = JSON.stringify(data);
      if (previous === json) return;
      await pool.query(`INSERT INTO world_markets(id, quotes) VALUES ($1,$2)
        ON CONFLICT (id) DO UPDATE SET quotes = excluded.quotes`, [id, json]);
      previous = json;
    });
    return pending;
  }
  return {
    history,
    save,
    async close() {
      try { await save(); } finally { occupied.delete(slot); }
    },
  };
}
