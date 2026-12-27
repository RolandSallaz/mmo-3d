import { ORE_VALUES, oreSpace } from "../shared/ore-market.js";
import { recordEncounter, recordSurvey } from "./career.js";
import { recordOrePickup } from "./workshop.js";
import { isStackableCargo } from "../shared/inventory.js";
import { WORLD_SIZE } from "../shared/world.js";
import { Pool } from "pg";
import {
  wearEquipment, createInventory, loseShipCargo, moveInventoryItem, recordQuestAsteroid, recordQuestNoctil, switchInventoryShip, upgradeInventory,
} from "./inventory.js";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL before starting the game server.");

export const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
const pendingPositionSaves = new Map();
const SECTOR_RELOCATIONS = [
  ["redistribute-galaxy-sectors", [
    [[-146_000, -109_000], [-91_000, -63_000]],
    [[137_000, 104_000], [168_000, 85_000]],
    [[112_000, -138_000], [181_000, -181_000]],
    [[-125_000, 118_000], [-99_000, 85_000]],
    [[0, 177_000], [13_000, 218_000]],
    [[-173_000, -6_000], [-151_000, -32_000]],
  ]],
  ["move-quiet-harbor-between-belts", [
    [[-151_000, -32_000], [-62_000, 169_000]],
  ]],
  ["move-quiet-harbor-into-copper-belt", [
    [[-62_000, 169_000], [10_600, 215_300]],
  ]],
  ["arrange-systems-by-home-belts", [
    [[-3_740, -130], [0, 0]],
    [[-91_000, -63_000], [-155_000, 208_000]],
    [[168_000, 85_000], [150_000, 208_000]],
    [[181_000, -181_000], [7_000, 64_000]],
    [[-99_000, 85_000], [-210_000, 238_000]],
    [[13_000, 218_000], [211_000, 234_000]],
  ]],
  ["arrange-galaxy-around-belt-triangle", [
    [[-155_000, 208_000], [-162_000, 282_000]],
    [[150_000, 208_000], [162_000, 282_000]],
    [[7_000, 64_000], [0, 65_000]],
    [[-210_000, 238_000], [-108_000, 250_000]],
    [[211_000, 234_000], [108_000, 250_000]],
  ]],
  ["isolate-the-black-dock", [
    [[105_930, 247_510], [206_330, 92_210], 1_600],
  ]],
];
pool.on("error", (error) => console.error("Inventory database connection:", error.message));

export async function initializeInventoryStore() {
  await pool.query("CREATE TABLE IF NOT EXISTS world_markets (id text PRIMARY KEY, quotes jsonb NOT NULL)");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS player_inventory (
      character_id text PRIMARY KEY,
      nickname text NOT NULL,
      inventory jsonb NOT NULL,
      revision integer NOT NULL DEFAULT 0
    )
  `);
  await pool.query("ALTER TABLE player_inventory ADD COLUMN IF NOT EXISTS flight_position jsonb");
  await pool.query("ALTER TABLE player_inventory ADD COLUMN IF NOT EXISTS last_base text NOT NULL DEFAULT 'planet'");
  await relocateSavedPilots();
}

async function relocateSavedPilots() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(57184325)");
    await client.query("CREATE TABLE IF NOT EXISTS world_migrations (name text PRIMARY KEY)");
    for (const [name, relocations] of SECTOR_RELOCATIONS) {
      const result = await client.query(
        "INSERT INTO world_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING RETURNING name", [name],
      );
      if (!result.rowCount) continue;
      const sectors = relocations.map(([[oldX, oldY], [newX, newY], radius = 19_000]) => ({
        old_x: WORLD_SIZE / 2 + oldX, old_y: WORLD_SIZE / 2 + oldY,
        move_x: newX - oldX, move_y: newY - oldY, radius,
      }));
      await client.query(`
        UPDATE player_inventory AS player
        SET flight_position = player.flight_position || jsonb_build_object(
          'x', (player.flight_position->>'x')::double precision + sector.move_x,
          'y', (player.flight_position->>'y')::double precision + sector.move_y
        )
        FROM jsonb_to_recordset($1::jsonb) AS sector(
          old_x double precision, old_y double precision, move_x double precision, move_y double precision, radius double precision
        )
        WHERE jsonb_typeof(player.flight_position->'x') = 'number'
          AND jsonb_typeof(player.flight_position->'y') = 'number'
          AND power((player.flight_position->>'x')::double precision - sector.old_x, 2)
            + power((player.flight_position->>'y')::double precision - sector.old_y, 2) <= power(sector.radius, 2)
      `, [JSON.stringify(sectors)]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function loadCharacter(characterId, nickname) {
  await pendingPositionSaves.get(characterId)?.catch(() => {});
  await pool.query(`
    INSERT INTO player_inventory (character_id, nickname, inventory)
    VALUES ($1, $2, $3) ON CONFLICT (character_id) DO NOTHING
  `, [characterId, nickname, createInventory()]);
  const state = await applyInventoryMove(characterId);
  const { rows: [row] } = await pool.query(
    "SELECT nickname, last_base, flight_position FROM player_inventory WHERE character_id = $1", [characterId],
  );
  const { equipment, wear, revision, shipModel, activeShipId, aridFlight, weaponFitment, weaponFitmentAsteroidDestroyed, materialsQuest, materialsQuestAsteroidDestroyed, materialsQuestNoctils } = state;
  return { piratePassUntil: state.piratePassUntil, faction: state.faction ?? "dawn", nickname: row.nickname, lastBase: row.last_base, flightPosition: row.flight_position, equipment, wear, revision, shipModel, activeShipId, aridFlight, weaponFitment, weaponFitmentAsteroidDestroyed, materialsQuest, materialsQuestAsteroidDestroyed, materialsQuestNoctils };
}

function queuePositionSave(characterId, write) {
  const previous = pendingPositionSaves.get(characterId) ?? Promise.resolve();
  const save = previous.catch(() => {}).then(write).finally(() => {
    if (pendingPositionSaves.get(characterId) === save) pendingPositionSaves.delete(characterId);
  });
  pendingPositionSaves.set(characterId, save);
  return save;
}

export function saveFlightPosition(characterId, position) {
  return queuePositionSave(characterId, () => pool.query(
    "UPDATE player_inventory SET flight_position = $2 WHERE character_id = $1", [characterId, position],
  ));
}

export function saveLastBase(characterId, base) {
  return queuePositionSave(characterId, () => pool.query(
    "UPDATE player_inventory SET last_base = $2, flight_position = NULL WHERE character_id = $1",
    [characterId, base],
  ));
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

export function selectInventoryShip(characterId, message, port) {
  return updateInventory(characterId, message, (inventory) => switchInventoryShip(inventory, message.shipId, port));
}

export function updateQuest(characterId, message, change) {
  return updateInventory(characterId, message, change);
}

export function saveQuestNoctil(characterId) {
  return updateInventory(characterId, undefined, recordQuestNoctil, { authoritative: true });
}

export function saveQuestAsteroid(characterId) {
  return updateInventory(characterId, undefined, recordQuestAsteroid, { authoritative: true });
}

export function wearAfterFlight(characterId, shipId, damaged) {
  return updateInventory(characterId, undefined, inv => wearEquipment(inv, shipId, damaged ? 3 : 1), { authoritative: true });
}

export function loseCargoOnDeath(characterId, shipId) {
  return updateInventory(characterId, undefined, (inventory) => {
    wearEquipment(inventory, shipId, 12);
    loseShipCargo(inventory, shipId);
    // Invalidate inventory moves sent before death, including when the hold was already empty.
    return true;
  }, { authoritative: true });
}

export function payPirateToll(characterId, change) {
  return updateInventory(characterId, undefined, change, { authoritative: true });
}

export function saveEncounter(characterId, kind, sector) {
  return updateInventory(characterId, undefined, state => recordEncounter(state, kind, sector), { authoritative: true });
}

export async function collectCargo(characterId, item, anomaly = false) {
  let collected = false;
  const inventory = await updateInventory(characterId, undefined, (state) => {
    if (Object.hasOwn(ORE_VALUES, item) && !oreSpace(state)) return false;
    if (isStackableCargo(item) && state.cargo.includes(item)) {
      state.cargoExtras ??= {};
      state.cargoExtras[item] = (state.cargoExtras[item] ?? 0) + 1;
    } else {
      const slot = state.cargo.indexOf(null);
      if (slot < 0) return false;
      state.cargo[slot] = item;
    }
    if (anomaly) recordSurvey(state);
    recordOrePickup(state, item);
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
