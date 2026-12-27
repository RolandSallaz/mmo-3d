import { catalogLevelRequirement } from "../shared/workshop.js";
import { ITEMS } from "../shared/inventory.js";
import { upgradeInventory } from "./inventory.js";

const fail = message => { throw new AuctionError(message); };
export class AuctionError extends Error {}
export async function initializeAuction(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS pilot_auction (
    id serial PRIMARY KEY, seller text NOT NULL REFERENCES player_inventory(character_id),
    item text NOT NULL, amount integer NOT NULL CHECK(amount BETWEEN 1 AND 100),
    price integer NOT NULL CHECK(price BETWEEN 1 AND 1000000),
    bidder text REFERENCES player_inventory(character_id), ends_at timestamptz NOT NULL);
    CREATE INDEX IF NOT EXISTS pilot_auction_expiry ON pilot_auction(ends_at)`);
}

export async function listings(pool, actor) {
  const {rows} = await pool.query(`SELECT id,item,amount,price,seller=$1 AS mine,
    bidder IS NOT NULL AS sold, bidder=$1 AS leading,
    ceil(extract(epoch FROM ends_at-now()))::int AS seconds
    FROM pilot_auction WHERE ends_at > now() ORDER BY (seller=$1 OR COALESCE(bidder=$1,false)) DESC, ends_at LIMIT 100`, [actor]);
  return rows;
}

// One transaction locks the lot first, then all affected wallets in a
// consistent order. Item and highest bid stay in escrow until settlement.
export async function tradeLot(pool, actor, order) {
  const {action,id,price,item,amount,revision} = order ?? {};
  const settle = action === "settle" && actor === null;
  if (!settle && !["list","bid","cancel"].includes(action)) fail("Неизвестная операция.");
  if (action !== "list" && (!Number.isInteger(id) || id < 1 || id > 2147483647)) fail("Неверный лот.");
  if (["list","bid"].includes(action) && (!Number.isInteger(price) || price < 1 || price > 1000000))
    fail("Цена от 1 до 1 000 000 кредитов.");
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    let lot;
    if (action !== "list") {
      [lot] = (await db.query("SELECT *, ends_at <= clock_timestamp() AS expired FROM pilot_auction WHERE id=$1 FOR UPDATE",[id])).rows;
      if (!lot || lot.expired !== settle) fail("Лот уже закрыт или изменился.");
      if (action === "cancel" && (actor !== lot.seller || lot.bidder)) fail("Отмена доступна продавцу до первой ставки.");
      if (action === "bid" && (lot.seller === actor || lot.bidder === actor || price < lot.price + Number(Boolean(lot.bidder))))
        fail("Проверьте текущую ставку и владельца лота.");
    }
    const ids = [...new Set([actor,lot?.bidder,settle && lot.seller].filter(Boolean))];
    const {rows} = await db.query(`SELECT character_id,inventory,revision FROM player_inventory
      WHERE character_id=ANY($1::text[]) ORDER BY character_id FOR UPDATE`,[ids]);
    if (rows.length !== ids.length) fail("Пилот не найден.");
    const accounts = new Map(rows.map(row => [row.character_id,row]));
    const self = accounts.get(actor);
    if (!settle && (!self || self.revision !== revision)) fail("Состав склада изменился. Повторите действие.");
    for (const row of rows) upgradeInventory(row.inventory);
    if (action === "list") {
      if (typeof item !== "string" || !Object.hasOwn(ITEMS,item) || ITEMS[item].questItem ||
          !Number.isInteger(amount) || amount < 1 || amount > 100 ||
          !(self.inventory.stationStorage?.[item] - (self.inventory.storageWear?.[item]?.length ?? 0) >= amount)) fail("Проверьте количество предметов на складе.");
      const count = await db.query("SELECT count(*) FROM pilot_auction WHERE seller=$1",[actor]);
      if (+count.rows[0].count >= 8) fail("Можно выставить до восьми лотов.");
      if (!(self.inventory.stationStorage[item] -= amount)) delete self.inventory.stationStorage[item];
      await db.query(`INSERT INTO pilot_auction(seller,item,amount,price,ends_at)
        VALUES($1,$2,$3,$4,now()+interval '30 minutes')`,[actor,item,amount,price]);
    } else if (action === "bid") {
      const restriction = catalogLevelRequirement(self.inventory, lot.item);
      if (restriction) fail(restriction);
      if (self.inventory.credits < price) fail("Недостаточно кредитов.");
      self.inventory.credits -= price;
      if (lot.bidder) accounts.get(lot.bidder).inventory.credits += lot.price;
      await db.query("UPDATE pilot_auction SET bidder=$1,price=$2 WHERE id=$3",[actor,price,id]);
    } else {
      const storage = accounts.get(lot.bidder ?? lot.seller).inventory.stationStorage ??= {};
      storage[lot.item] = (storage[lot.item] ?? 0) + lot.amount;
      if (lot.bidder) accounts.get(lot.seller).inventory.credits += lot.price;
      await db.query("DELETE FROM pilot_auction WHERE id=$1",[id]);
    }
    for (const row of rows) await db.query("UPDATE player_inventory SET inventory=$1, revision=revision+1 WHERE character_id=$2",
      [row.inventory,row.character_id]);
    await db.query("COMMIT");
    return ids;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally { db.release(); }
}

export async function bindAuction(room,pool,loadouts,read) {
  await initializeAuction(pool);
  const refresh = ids => {
    for (const client of room.clients) {
      if (ids.includes(client.auth.characterId)) void room.sendInventory(client, () => read(client.auth.characterId));
    }
  };
  let running = false;
  const expire = async () => {
    if (running) return;
    running = true;
    try {
      const {rows} = await pool.query("SELECT id FROM pilot_auction WHERE ends_at<=now() ORDER BY ends_at LIMIT 50");
      for (const {id} of rows) {
        try { refresh(await tradeLot(pool,null,{action:"settle",id})); }
        catch (e) { if (!(e instanceof AuctionError)) throw e; }
      }
    } finally { running = false; }
  };
  await expire();
  room.clock.setInterval(() => void expire().catch(e => console.error("Auction:",e.message)),10000);
  const last = new WeakMap();
  room.onMessage("auction", async (client,order) => {
    const actor = client.auth.characterId;
    const player = room.state.players.get(client.sessionId);
    const loadout = loadouts.get(actor);
    const error = text => client.send("auction:result",{error:text});
    if (!player?.online || player.landing !== "landed" || !loadout) return error("Нужна посадка.");
    if (loadout.dockAction || Date.now() < (last.get(client) ?? 0)) return error("Подождите секунду.");
    last.set(client,Date.now()+350);
    const run = async () => {
      if (order?.action !== "read") refresh(await tradeLot(pool,actor,order));
      client.send("auction:result",{lots:await listings(pool,actor),changed:order?.action !== "read"});
    };
    loadout.dockAction = run();
    try { await loadout.dockAction; }
    catch (e) {
      if (!(e instanceof AuctionError)) console.error("Auction:",e.message);
      error(e instanceof AuctionError ? e.message : "Аукцион временно недоступен.");
      refresh([actor]);
    } finally { loadout.dockAction = undefined; }
  });
}
