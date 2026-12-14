import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { ErrorCode, ServerError } from "@colyseus/core";
import { FACTIONS } from "../shared/factions.js";
import { createInventory } from "./inventory.js";

const derive = promisify(scrypt);
const attempts = new Map();
let busy = 0;
function reject(reason) { throw new ServerError(ErrorCode.AUTH_FAILED, reason); }

export async function initializeAccounts(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS pilot_accounts (
    login text PRIMARY KEY, character_id text NOT NULL UNIQUE REFERENCES player_inventory(character_id),
    salt bytea NOT NULL, verifier bytea NOT NULL
  )`);
}

export async function authenticate(pool, nickname, options, context) {
  const { mode, password, faction } = options;
  delete options.password;
  if (!["login","register","choose"].includes(mode) || !/^[\p{L}\p{N}][\p{L}\p{N} _-]{2,23}$/u.test(nickname) ||
      typeof password !== "string" || password.length < 10 || password.length > 128) reject("ACCOUNT_INPUT");
  const login = nickname.normalize("NFKC").toLowerCase();
  const ip = String(context?.ip);
  const now = Date.now();
  for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
  const rate = attempts.get(ip) ?? { count: 0, until: now + 60000 };
  attempts.set(ip,rate);
  if (++rate.count > 20 || busy >= 3) reject("ACCOUNT_BUSY");
  busy++;
  try {
    const { rows: [user] } = await pool.query(`
      SELECT a.*, p.inventory @> '{"awaitingFaction":true}' AS pending
      FROM pilot_accounts a JOIN player_inventory p USING (character_id) WHERE login=$1`, [login]);
    const salt = user?.salt ?? randomBytes(16);
    const verifier = await derive(password, salt, 64, { N:131072, r:8, p:1, maxmem:192*1024*1024 });
    if (mode !== "register") {
      if (!user || !timingSafeEqual(user.verifier, verifier)) reject("ACCOUNT_DENIED");
      if (user.pending) {
        if (mode === "login") reject("ACCOUNT_PENDING");
        if (typeof faction !== "string" || !Object.hasOwn(FACTIONS,faction)) reject("ACCOUNT_FACTION");
        const result = await pool.query(`
          UPDATE player_inventory SET inventory = (inventory - 'awaitingFaction') || $2::jsonb, last_base=$3
          WHERE character_id=$1 AND inventory @> '{"awaitingFaction":true}'`,
          [user.character_id, { faction }, FACTIONS[faction].home]);
        if (!result.rowCount) reject("ACCOUNT_SELECTED");
      } else if (mode === "choose") reject("ACCOUNT_SELECTED");
      return { characterId:user.character_id, account:true };
    }
    if (user) reject("ACCOUNT_TAKEN");
    const characterId = "account:" + randomBytes(24).toString("hex");
    const inventory = { ...createInventory(), awaitingFaction:true };
    delete inventory.faction;
    try {
      await pool.query(`WITH pilot AS (
        INSERT INTO player_inventory(character_id,nickname,inventory,last_base)
        VALUES ($1,$2,$3,$4) RETURNING character_id
      ) INSERT INTO pilot_accounts(login,character_id,salt,verifier)
        SELECT $5,character_id,$6,$7 FROM pilot`,
        [characterId,nickname,inventory,"planet",login,salt,verifier]);
    } catch (error) {
      if (error.code === "23505") reject("ACCOUNT_TAKEN");
      throw error;
    }
    // The account exists, but no world seat can be issued until a home is selected.
    reject("ACCOUNT_PENDING");
  } finally { busy--; }
}
