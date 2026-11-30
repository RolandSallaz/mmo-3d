import { ITEMS, NOCTIL_SLIME } from "../shared/inventory.js";
import { Pool } from "pg";
import {
  createInventory, loseShipCargo, moveInventoryItem, recordWeaponFitmentAsteroid, switchInventoryShip, upgradeInventory,
} from "./inventory.js";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL before starting the game server.");

const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
pool.on("error", (error) => console.error("Inventory database connection:", error.message));

export async function initializeInventoryStore() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS player_inventory (
      character_id text PRIMARY KEY,
      nickname text NOT NULL,
      inventory jsonb NOT NULL,
      revision integer NOT NULL DEFAULT 0
    )
  `);
  await pool.query("ALTER TABLE player_inventory ADD COLUMN IF NOT EXISTS last_base text NOT NULL DEFAULT 'planet'");
}

export async function loadCharacter(characterId, nickname) {
  await pool.query(`
    INSERT INTO player_inventory (character_id, nickname, inventory)
    VALUES ($1, $2, $3) ON CONFLICT (character_id) DO NOTHING
  `, [characterId, nickname, createInventory()]);
  const state = await applyInventoryMove(characterId);
  const { rows: [row] } = await pool.query(
    "SELECT nickname, last_base FROM player_inventory WHERE character_id = $1", [characterId],
  );
  const { equipment, revision, shipModel, activeShipId, aridFlight, weaponFitment, weaponFitmentAsteroidDestroyed } = state;
  return { nickname: row.nickname, lastBase: row.last_base, equipment, revision, shipModel, activeShipId, aridFlight, weaponFitment, weaponFitmentAsteroidDestroyed };
}

export async function saveLastBase(characterId, base) {
  await pool.query("UPDATE player_inventory SET last_base = $2 WHERE character_id = $1", [characterId, base]);
}

function inventorySnapshot(inventory, revision) {
  return { ...inventory, revision, ownedShips: inventory.ownedShips.map(({ id, model }) => ({ id, model })) };
}

export async function getInventory(characterId) {
  const { rows: [row] } = await pool.query(
    "SELECT inventory, revision FROM player_inventory WHERE character_id = $1", [characterId],
  );
  return inventorySnapshot(row.inventory, row.revision);
}

export function applyInventoryMove(characterId, message) {
  return updateInventory(characterId, message, (inventory) =>
    moveInventoryItem(inventory, message.source, message.destination));
}

export function selectInventoryShip(characterId, message) {
  return updateInventory(characterId, message, (inventory) => switchInventoryShip(inventory, message.shipId));
}

export function updateQuest(characterId, message, change) {
  return updateInventory(characterId, message, change);
}

export function saveWeaponFitmentAsteroid(characterId) {
  return updateInventory(characterId, undefined, recordWeaponFitmentAsteroid, { authoritative: true });
}

export function loseCargoOnDeath(characterId, shipId) {
  return updateInventory(characterId, undefined, (inventory) => {
    loseShipCargo(inventory, shipId);
    // Invalidate inventory moves sent before death, including when the hold was already empty.
    return true;
  }, { authoritative: true });
}

export async function collectCargo(characterId, item) {
  let collected = false;
  const inventory = await updateInventory(characterId, undefined, (state) => {
    if ((ITEMS[item]?.oreColor || item === NOCTIL_SLIME) && state.cargo.includes(item)) {
      state.cargoExtras ??= {};
      state.cargoExtras[item] = (state.cargoExtras[item] ?? 0) + 1;
      collected = true;
      return true;
    }
    const slot = state.cargo.indexOf(null);
    if (slot < 0) return false;
    state.cargo[slot] = item;
    collected = true;
    return true;
  }, { authoritative: true });
  return { collected, inventory };
}

async function updateInventory(characterId, message, change, { authoritative = false } = {}) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: [row] } = await client.query(
      "SELECT inventory, revision FROM player_inventory WHERE character_id = $1 FOR UPDATE", [characterId],
    );
    const { inventory } = row;
    let { revision } = row;
    const upgraded = upgradeInventory(inventory);
    const changed = (authoritative || (!upgraded && message?.revision === revision)) && change(inventory);
    if (changed || upgraded) {
      if (changed) upgradeInventory(inventory);
      revision++;
      await client.query(
        "UPDATE player_inventory SET inventory = $2, revision = $3 WHERE character_id = $1",
        [characterId, inventory, revision],
      );
    }
    await client.query("COMMIT");
    return inventorySnapshot(inventory, revision);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
