import { LASER_MODELS } from "../shared/equipment.js";
import { flyNpc, interceptNpc } from "./npc-flight.js";
import { PIRATE_PREFIX } from "./pirate-fleet.js";

export const PATROL_PREFIX = "npc:patrol:";
const WARRANT_MS = 90_000;
const RESPONSE_RANGE = 3600;
const SCAN_MS = 400;
const GUN = "pulse";

function patrolPoint(home, angle) {
  return { x: home.x + Math.cos(angle) * 550, y: home.y + Math.sin(angle) * 550 };
}

export class SecurityFleet {
  pilots = new Map();
  warrants = new Map();

  constructor(room, createShip) {
    ["planet", "arid"].forEach((port, index) => {
      const id = PATROL_PREFIX + index;
      const home = room.dockPosition(port);
      const ship = createShip({
        x: home.x, y: home.y + 500, heading: Math.PI / 2,
        nickname: `Дозор-${index + 1}`, model: "pirate", engineModel: "engine100",
        online: true, hp: 140, maxHp: 140, shield: 45, maxShield: 45,
        shieldModel: "shield", weaponLeft: GUN,
      });
      room.state.players.set(id, ship);
      this.pilots.set(id, { ship, port, angle: 0, nextScanAt: 0 });
    });
  }

  report(room, attackerId, targetId, now) {
    if (!attackerId || attackerId.startsWith("npc:") || !targetId ||
        targetId.startsWith(PIRATE_PREFIX)) return;
    const attacker = room.state.players.get(attackerId);
    const target = room.state.players.get(targetId);
    // A wanted pilot can be engaged by other players.
    if (!attacker || !target || (this.warrants.get(targetId) ?? 0) > now) return;
    this.warrants.set(attackerId, now + WARRANT_MS);
  }

  update(room, seconds, now, previousPositions) {
    for (const [id, until] of this.warrants) if (now >= until) this.warrants.delete(id);
    for (const [id, pilot] of this.pilots) {
      const { ship, port } = pilot;
      if (!ship.hp) continue;
      const home = room.dockPosition(port);
      if (now >= pilot.nextScanAt) {
        pilot.nextScanAt = now + SCAN_MS;
        let best = RESPONSE_RANGE;
        ship.attackTarget = "";
        for (const [targetId, target] of room.state.players) {
          if ((!room.raiders.pilots.has(targetId) && !this.warrants.has(targetId)) ||
              !target.online || !target.hp || (target.landing && target.landing !== "approach") ||
              Math.hypot(target.x - home.x, target.y - home.y) > RESPONSE_RANGE) continue;
          const distance = Math.hypot(target.x - ship.x, target.y - ship.y);
          if (distance >= best) continue;
          best = distance;
          ship.attackTarget = targetId;
        }
      }
      const target = room.findAttackTarget(id, ship.attackTarget)?.ship;
      if (target && target.landing !== "launching") {
        interceptNpc(ship, target, previousPositions.get(target) ?? target, seconds, LASER_MODELS[GUN].range);
        room.updateAttack(id, ship, now);
      } else {
        const point = patrolPoint(home, pilot.angle);
        if (Math.hypot(ship.x - point.x, ship.y - point.y) < 35) pilot.angle += Math.PI / 2;
        flyNpc(ship, patrolPoint(home, pilot.angle), seconds);
      }
      room.applySolarDamage(ship, id, now);
    }
  }

  respawn(id, room) {
    const { ship, port } = this.pilots.get(id);
    const home = room.dockPosition(port);
    Object.assign(ship, { x: home.x, y: home.y + 500, hp: ship.maxHp, shield: ship.maxShield });
  }
}
