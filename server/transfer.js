import { createHash, randomBytes } from "node:crypto";
import { ErrorCode, ServerError } from "@colyseus/core";
import { pool } from "./inventory-store.js";

const digest = value => createHash("sha256").update(value).digest("hex");
const claiming = new Set();
const deny = () => { throw new ServerError(ErrorCode.AUTH_FAILED, "Invalid or expired character transfer."); };

export async function initializeTransfers() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS pilot_access (
      character_id text PRIMARY KEY REFERENCES player_inventory(character_id) ON DELETE CASCADE,
      token_hash text UNIQUE,
      code_hash text UNIQUE,
      expires_at timestamptz
    )
  `);
}

export async function issueTransfer(characterId) {
  const code = randomBytes(16).toString("hex");
  await pool.query(`
    INSERT INTO pilot_access (character_id, code_hash, expires_at) VALUES ($1, $2, now() + interval '5 minutes')
    ON CONFLICT (character_id) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at
  `, [characterId, digest(code)]);
  return code;
}

// Legacy credentials map directly to character IDs until their first transfer.
// Rotated credentials have a distinct namespace and can never create a new pilot.
export async function resolvePilot(credential, code, nickname, active) {
  if (typeof credential !== "string" || !/^(?:v2-)?[a-f0-9]{64}$/.test(credential)) deny();
  const tokenHash = digest(credential);
  if (!credential.startsWith("v2-")) {
    if (code !== undefined) deny();
    const result = await pool.query("SELECT token_hash FROM pilot_access WHERE character_id = $1", [tokenHash]);
    if (result.rows[0]?.token_hash) deny();
    return { characterId: tokenHash, tokenHash };
  }
  if (code === undefined) {
    const { rows } = await pool.query("SELECT character_id FROM pilot_access WHERE token_hash = $1", [tokenHash]);
    if (!rows.length) deny();
    return { characterId: rows[0].character_id, tokenHash };
  }
  if (typeof code !== "string" || !/^[a-f0-9]{32}$/.test(code)) deny();
  const hash = digest(code);
  const { rows } = await pool.query(`
    SELECT character_id FROM pilot_access JOIN player_inventory USING (character_id)
    WHERE code_hash = $1 AND expires_at > now() AND nickname = $2
  `, [hash, nickname]);
  const characterId = rows[0]?.character_id;
  if (!characterId || active.has(characterId) || claiming.has(characterId)) deny();
  claiming.add(characterId);
  try {
    const result = await pool.query(`
      UPDATE pilot_access SET token_hash = $1, code_hash = NULL, expires_at = NULL
      WHERE character_id = $2 AND code_hash = $3 AND expires_at > now()
    `, [tokenHash, characterId, hash]);
    if (!result.rowCount) deny();
    return { characterId, tokenHash };
  } finally {
    claiming.delete(characterId);
  }
}

// Recheck a reserved seat immediately before adding it to the active player set.
export async function verifySeat({ characterId, tokenHash }) {
  const { rows } = await pool.query("SELECT token_hash FROM pilot_access WHERE character_id = $1", [characterId]);
  if ((rows[0]?.token_hash ?? characterId) !== tokenHash || claiming.has(characterId)) deny();
}
