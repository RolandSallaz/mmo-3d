import { FROST, frostZones } from "../shared/cryonite.js";

// Lock the strike locations when the warning begins. Every pilot can dodge.
export function updateFrostStrike(boss, brain, pilots, clock, hit) {
  if (boss.strikeAt) {
    if (clock < boss.strikeAt) return;
    const zones = frostZones(boss);
    boss.strikeAt = 0;
    for (const pilot of pilots) {
      if (zones.some(zone => Math.hypot(pilot.ship.x - zone.x, pilot.ship.y - zone.y) <= FROST.blastRadius)) hit(pilot);
    }
    return;
  }
  if (clock < (brain.nextStrike ?? 0)) return;
  let target;
  let nearest = FROST.range;
  for (const { ship } of pilots) {
    const distance = Math.hypot(ship.x - boss.x, ship.y - boss.y);
    if (distance < nearest) {
      nearest = distance;
      target = ship;
    }
  }
  if (!target) return;
  boss.triple = boss.hp <= boss.maxHp / 2;
  boss.frostX = target.x;
  boss.frostY = target.y;
  boss.strikeAt = clock + FROST.warningMs;
  brain.nextStrike = clock + (boss.triple ? 6200 : FROST.cooldownMs);
}
