import { repairDroidDeployed } from "../shared/inventory.js";

const REPAIR_INTERVAL_MS = 1000;
const repairStartedAt = new WeakMap();

export function resetHullRepair(ship) {
  repairStartedAt.delete(ship);
}

export function repairHull(ship, now) {
  if (!repairDroidDeployed(ship) || ship.hp >= ship.maxHp) {
    resetHullRepair(ship);
    return;
  }
  const started = repairStartedAt.get(ship) ?? now;
  const restored = Math.floor((now - started) / REPAIR_INTERVAL_MS);
  if (restored) ship.hp = Math.min(ship.maxHp, ship.hp + restored);
  if (ship.hp === ship.maxHp) resetHullRepair(ship);
  else repairStartedAt.set(ship, started + restored * REPAIR_INTERVAL_MS);
}
