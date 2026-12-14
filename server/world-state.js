import { schema } from "@colyseus/schema";
import { WEAPON_MOUNTS } from "../shared/equipment.js";

const HULL = { hp: "uint16", maxHp: "uint16", shield: "float32", maxShield: "uint16" };

const WEAPON_SLOTS = Object.fromEntries(WEAPON_MOUNTS.map(({ field }) => [field, "string"]));
export const Player = schema({ nickname: "string", registered: "boolean", x: "float32", y: "float32", heading: "float32", online: "boolean", attackTarget: "string", engineModel: "string", secondaryEngineModel: "string", shieldModel: "string", ...HULL, ...WEAPON_SLOTS, landing: "string", dockTarget: "string", model: "string", faction: "string", repairDroid: "boolean", frozenUntil: "uint32" });
export const PirateShip = schema({ x: "float32", y: "float32", heading: "float32", shieldModel: "string", ...HULL, ...WEAPON_SLOTS, faction: "string" });
export const Missile = schema({ x: "float32", y: "float32", heading: "float32", hp: "uint8", owner: "string" });
export const Meteorite = schema({ x: "float32", y: "float32", radius: "float32", vx: "float32", vy: "float32", hp: "uint8", maxHp: "uint8" });
export const Noctil = schema({ x: "float32", y: "float32", heading: "float32", radius: "float32", hp: "uint16", maxHp: "uint16",
  charging: "boolean", kind: "string", summoning: "boolean", hatchedAt: "uint32",
  frostX: "float32", frostY: "float32", strikeAt: "uint32", triple: "boolean" });
export const SlimeCharge = schema({ x: "float32", y: "float32", heading: "float32", originX: "float32", originY: "float32", launchedAt: "uint32", ice: "boolean" });
export const SpaceLoot = schema({ x: "float32", y: "float32", item: "string", anomalyUntil: "uint32" });
export const TradeQuote = schema({ stock: "uint8", ask: "uint8", bid: "uint8", bought: "uint32", sold: "uint32" });
export const WorldState = schema({ size: "uint32", roster: { map: "string" }, rosterFactions: { map: "string" }, players: { map: Player, view: true }, pirate: PirateShip, missiles: { map: Missile, view: true }, orbitSeconds: "uint32", meteorites: { map: Meteorite, view: true }, simulationMs: "uint32", slimeCharges: { map: SlimeCharge, view: true }, spaceLoot: { map: SpaceLoot, view: true }, wildNoctils: { map: Noctil, view: true }, tradeMarkets: { map: TradeQuote }, partiesEnabled: "boolean", missileShopEnabled: "boolean" });
