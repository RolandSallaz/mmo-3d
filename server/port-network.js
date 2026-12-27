import { MARKET_GOODS, catalogLevelRequirement, orderFee } from "../shared/workshop.js";
import { randomBytes } from "node:crypto";
import { ORE_VALUES, oreSpace } from "../shared/ore-market.js";
import { tradeOre, storeAtPort } from "./inventory.js";

export async function initializePorts(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS port_orders (
      id serial PRIMARY KEY, owner text NOT NULL, port text NOT NULL, item text NOT NULL,
      quantity integer NOT NULL, total integer NOT NULL, requested boolean NOT NULL, filled boolean DEFAULT false
    );
    ALTER TABLE port_orders ADD COLUMN IF NOT EXISTS wear integer NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS port_sales (
      order_id integer PRIMARY KEY, port text NOT NULL, item text NOT NULL,
      quantity integer NOT NULL, total integer NOT NULL, wear integer NOT NULL,
      sold_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS sales_by_port ON port_sales(port,item,sold_at DESC);
    CREATE INDEX IF NOT EXISTS orders_by_port ON port_orders(port,filled,id);
    CREATE INDEX IF NOT EXISTS orders_by_owner ON port_orders(owner);
    CREATE TABLE IF NOT EXISTS corporations (
      id serial PRIMARY KEY, name text UNIQUE NOT NULL, founder text UNIQUE NOT NULL,
      invite text UNIQUE NOT NULL, ally integer REFERENCES corporations(id)
    );
    CREATE TABLE IF NOT EXISTS corp_members (
      pilot text PRIMARY KEY, corp integer REFERENCES corporations(id) NOT NULL
    );
    CREATE TABLE IF NOT EXISTS outposts (
      port text NOT NULL, corp integer REFERENCES corporations(id) NOT NULL,
      stock jsonb NOT NULL DEFAULT '{}', level integer NOT NULL DEFAULT 0, PRIMARY KEY (port,corp)
    );
  `);
}

class Notice extends Error {}
function requireValue(ok, message = "Проверьте параметры операции.") {
  if (!ok) throw new Notice(message);
}
function transfer(inventory, item, quantity, receive, total = 0, wear = 0) {
  if (!Object.hasOwn(ORE_VALUES, item)) {
    requireValue(MARKET_GOODS.includes(item) && quantity === 1);
    const slot = receive ? inventory.cargo.indexOf(null) :
      inventory.cargo.findIndex((id, i) => id === item && (inventory.wear?.[i] ?? 0) === wear);
    requireValue(slot !== -1, receive ? "Освободите ячейку в трюме." : "В трюме нет предмета с нужной прочностью.");
    if (receive && wear) (inventory.wear ??= {})[slot] = wear;
    if (!receive) delete inventory.wear?.[slot];
    inventory.cargo[slot] = receive ? item : null;
    return;
  }
  const error = tradeOre(inventory, { item, quantity, side: receive ? "buy" : "sell" }, total);
  requireValue(!error, error);
}
function changeCredits(inventory, delta) {
  requireValue(delta >= 0 || inventory.credits >= -delta, "Недостаточно кредитов.");
  inventory.credits += delta;
}
async function orders(db, pilot, port, inventory, msg) {
  const { action, item, quantity, total } = msg;
  if (action === "offer" || action === "request") {
    requireValue(MARKET_GOODS.includes(item));
    requireValue(Object.hasOwn(ORE_VALUES, item) || quantity === 1, "Снаряжение и сплавы продаются поштучно.");
    const restriction = catalogLevelRequirement(inventory, item);
    if (action === "request") requireValue(!restriction, restriction);
    requireValue(Number.isInteger(quantity) && quantity > 0 && quantity <= 80);
    requireValue(Number.isInteger(total) && total > 0 && total <= 100000);
    const count = await db.query("SELECT 1 FROM port_orders WHERE owner=$1 LIMIT 10", [pilot]);
    requireValue(count.rowCount < 10, "Сначала закройте один из десяти заказов.");
    const wear = action === "offer" && !Object.hasOwn(ORE_VALUES, item) ? msg.wear ?? 0 : 0;
    if (action === "request") changeCredits(inventory, -total);
    else transfer(inventory, item, quantity, false, 0, wear);
    await db.query(`INSERT INTO port_orders(owner,port,item,quantity,total,requested,wear)
      VALUES ($1,$2,$3,$4,$5,$6,$7)`, [pilot, port, item, quantity, total, action === "request", wear]);
    return;
  }
  requireValue(Number.isInteger(msg.id));
  const { rows: [lot] } = await db.query("SELECT * FROM port_orders WHERE id=$1 AND port=$2 FOR UPDATE", [msg.id, port]);
  requireValue(lot, "Заказ уже закрыт.");
  if (action === "settle") {
    requireValue(lot.owner === pilot && msg.filled === lot.filled, "Состояние заказа изменилось.");
    if (lot.requested === lot.filled) {
      if (Object.hasOwn(ORE_VALUES, lot.item) && lot.quantity > oreSpace(inventory)) {
        storeAtPort(inventory, port, lot.item, lot.quantity);
      } else transfer(inventory, lot.item, lot.quantity, true, 0, lot.wear);
    }
    else changeCredits(inventory, lot.total - (lot.filled ? orderFee(lot.item, lot.total) : 0));
    await db.query("DELETE FROM port_orders WHERE id=$1", [lot.id]);
  } else {
    requireValue(action === "fill" && !lot.filled && lot.owner !== pilot, "Заказ недоступен.");
    const restriction = catalogLevelRequirement(inventory, lot.item);
    if (!lot.requested) requireValue(!restriction, restriction);
    if (Object.hasOwn(ORE_VALUES, lot.item)) {
      transfer(inventory, lot.item, lot.quantity, !lot.requested, lot.total);
    } else {
      transfer(inventory, lot.item, lot.quantity, !lot.requested, 0, lot.wear);
      changeCredits(inventory, lot.requested ? lot.total - orderFee(lot.item, lot.total) : -lot.total);
    }
    await db.query("UPDATE port_orders SET filled=true WHERE id=$1", [lot.id]);
    await db.query(`INSERT INTO port_sales(order_id,port,item,quantity,total,wear)
      VALUES ($1,$2,$3,$4,$5,$6)`, [lot.id, port, lot.item, lot.quantity, lot.total, lot.wear]);
  }
}

async function membership(db, pilot) {
  const { rows: [corp] } = await db.query(`SELECT c.id, c.name, c.founder=$1 AS leader,
    CASE WHEN c.founder=$1 THEN c.invite END AS invite, c.ally,
    a.name AS partner, a.ally=c.id AS allied,
    (SELECT count(*)::int FROM corp_members WHERE corp=c.id) AS members
    FROM corp_members m JOIN corporations c ON c.id=m.corp
    LEFT JOIN corporations a ON a.id=c.ally WHERE m.pilot=$1`, [pilot]);
  return corp;
}

async function corporation(db, pilot, port, inventory, msg) {
  const corp = await membership(db, pilot);
  if (!corp) {
    const name = typeof msg.name === "string" ? msg.name.trim() : "";
    requireValue(name.length >= 3 && name.length <= 24);
    let result;
    if (msg.action === "create") {
      result = await db.query(`INSERT INTO corporations(name,founder,invite) VALUES($1,$2,$3)
        ON CONFLICT DO NOTHING RETURNING id`, [name,pilot,randomBytes(8).toString("hex")]);
    } else {
      requireValue(msg.action === "join");
      result = await db.query("SELECT id FROM corporations WHERE invite=$1", [name]);
    }
    requireValue(result.rowCount, "Название занято или приглашение недействительно.");
    await db.query("INSERT INTO corp_members(pilot,corp) VALUES($1,$2)", [pilot,result.rows[0].id]);
    return;
  }
  if (msg.action === "leave") {
    requireValue(!corp.leader, "Основатель управляет корпорацией.");
    await db.query("DELETE FROM corp_members WHERE pilot=$1", [pilot]);
    return;
  }
  if (msg.action === "ally") {
    requireValue(corp.leader && Number.isInteger(msg.id) && msg.id !== corp.id);
    const changed = await db.query(`UPDATE corporations SET ally=NULLIF($1,0) WHERE id=$2
      AND ($1=0 OR EXISTS (SELECT 1 FROM corporations WHERE id=$1))`, [msg.id,corp.id]);
    requireValue(changed.rowCount, "Корпорация не найдена.");
    return;
  }
  await db.query("INSERT INTO outposts(port,corp) VALUES($1,$2) ON CONFLICT DO NOTHING", [port,corp.id]);
  const { rows: [site] } = await db.query("SELECT * FROM outposts WHERE port=$1 AND corp=$2 FOR UPDATE", [port,corp.id]);
  if (msg.action === "build") {
    requireValue(corp.leader);
    for (const item of Object.keys(ORE_VALUES)) {
      requireValue(site.stock[item] >= 5, "На складе нужно по 5 единиц каждой руды.");
      site.stock[item] -= 5;
    }
    site.level++;
  } else {
    const { item, quantity, action } = msg;
    requireValue(typeof item === "string" && Object.hasOwn(ORE_VALUES,item) && Number.isInteger(quantity) && quantity > 0 && quantity <= 80);
    requireValue(action === "deposit" || action === "withdraw");
    const amount = (site.stock[item] ?? 0) + (action === "deposit" ? quantity : -quantity);
    requireValue(amount >= 0, "На складе недостаточно руды.");
    transfer(inventory, item, quantity, action === "withdraw");
    site.stock[item] = amount;
  }
  await db.query("UPDATE outposts SET stock=$3,level=$4 WHERE port=$1 AND corp=$2", [port,corp.id,site.stock,site.level]);
}

export async function portAction(pool, pilot, port, msg) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const { rows: [row] } = await db.query("SELECT inventory FROM player_inventory WHERE character_id=$1 FOR UPDATE", [pilot]);
    const fn = ["offer","request","settle","fill"].includes(msg.action) ? orders : corporation;
    await fn(db, pilot, port, row.inventory, msg);
    await db.query("UPDATE player_inventory SET inventory=$2,revision=revision+1 WHERE character_id=$1", [pilot,row.inventory]);
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    if (error instanceof Notice) return error.message;
    throw error;
  } finally { db.release(); }
}

export async function portState(pool, pilot, port) {
  const corp = await membership(pool, pilot);
  const { rows: orders } = await pool.query(`SELECT id,owner=$1 AS mine,port,item,quantity,total,requested,filled,wear
    FROM port_orders WHERE owner=$1 OR NOT filled ORDER BY mine DESC,(port=$2) DESC,id DESC LIMIT 100`, [pilot,port]);
  const { rows: sites } = await pool.query(`SELECT c.id,c.name,s.level,CASE WHEN c.id=$2 THEN s.stock END AS stock
    FROM outposts s JOIN corporations c ON c.id=s.corp WHERE s.port=$1 AND (s.level>0 OR c.id=$2)
    ORDER BY s.level DESC,c.id`, [port,corp?.id]);
  const { rows: sales } = await pool.query(`SELECT recent.* FROM unnest($2::text[]) AS goods(id)
    CROSS JOIN LATERAL (SELECT item,quantity,total,wear,extract(epoch from sold_at)::float8 * 1000 AS time
      FROM port_sales WHERE port=$1 AND item=goods.id AND sold_at > now() - interval '30 days'
      ORDER BY sold_at DESC LIMIT 8) recent ORDER BY time DESC`, [port, MARKET_GOODS]);
  const { rows: [{ inventory }] } = await pool.query("SELECT inventory FROM player_inventory WHERE character_id=$1", [pilot]);
  const conditions = {};
  inventory.cargo.forEach((item, i) => {
    if (MARKET_GOODS.includes(item)) (conditions[item] ??= []).push(inventory.wear?.[i] ?? 0);
  });
  return { port, orders, corp, sites, sales, conditions };
}

export function bindPorts(room, pool, loadouts, getInventory) {
  room.onMessage("port:action", async (client, msg) => {
    const pilot = client.auth.characterId;
    const player = room.state.players.get(client.sessionId);
    const loadout = loadouts.get(pilot);
    if (!player?.online || player.landing !== "landed" || !loadout || loadout.dockAction || !msg?.action) {
      client.send("port:error", "Дождитесь посадки и завершения операции.");
      return;
    }
    const port = player.dockTarget;
    const run = async () => {
      if (msg.action !== "list") {
        const error = await portAction(pool, pilot, port, msg);
        if (error) return client.send("port:error", error);
        await room.sendInventory(client, () => getInventory(pilot));
      }
      client.send("port:state", await portState(pool, pilot, port));
    };
    loadout.dockAction = run();
    try { await loadout.dockAction; }
    catch (e) {
      console.error("Port:", e.message);
      client.send("port:error", "Обновите список и проверьте состояние заказа.");
    } finally { loadout.dockAction = undefined; }
  });
}
