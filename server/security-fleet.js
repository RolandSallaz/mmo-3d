import { LASER_MODELS } from "../shared/equipment.js";
import { PATROL_HULL } from "../shared/ship-geometry.js";
import { flyNpc, interceptNpc } from "./npc-flight.js";
import { PIRATE_PREFIX } from "./pirate-fleet.js";

export const PATROL_PREFIX = "npc:patrol:";
const WARRANT_MS = 90_000;
const RESPONSE_RANGE = 3600;
const DOCK_GUARD_RANGE = 1050;
const SCAN_MS = 400;
const GUN = "pulse";
const PATROLS = [
  { port: "planet", name: "Люмена", radius: 750, phase: 0 },
  { port: "arid", name: "Арид", radius: 660, phase: Math.PI },
  { port: "planet:nival:0", name: "Ниваль", radius: 720, phase: Math.PI / 2 },
  { port: "planet:saffron:1", name: "Шафран", radius: 790, phase: Math.PI / 2 },
];

function patrolPoint(home, pilot) {
  return { x: home.x + Math.cos(pilot.angle) * pilot.radius, y: home.y + Math.sin(pilot.angle) * pilot.radius };
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export class SecurityFleet {
  pilots = new Map();
  warrants = new Map();

  constructor(room, createShip) {
    PATROLS.forEach(({ port, name, radius, phase }, index) => {
      const id = PATROL_PREFIX + index;
      const home = room.dockPosition(port);
      const ship = createShip({
        ...patrolPoint(home, { angle: phase, radius }), heading: phase + Math.PI,
        nickname: `Дозор · ${name}`, model: PATROL_HULL, engineModel: "engine100",
        online: true, hp: 140, maxHp: 140, shield: 45, maxShield: 45,
        shieldModel: "shield", weaponLeft: GUN,
      });
      room.state.players.set(id, ship);
      this.pilots.set(id, { ship, port, radius, phase, angle: phase, nextScanAt: 0 });
    });
  }

  report(room, attackerId, targetId, now) {
    if (!attackerId || attackerId.startsWith("npc:") || !targetId ||
        targetId.startsWith(PIRATE_PREFIX)) return;
    const attacker = room.state.players.get(attackerId);
    const target = room.state.players.get(targetId);
    // A wanted pilot can be engaged by other players.
    if (!attacker || !target || (this.warrants.get(targetId) ?? 0) > now) return;
    if ((this.warrants.get(attackerId) ?? 0) <= now) {
      room.clients.getById(attackerId)?.send("security:notice", "Дозор объявил вас в розыск на 90 секунд.");
    }
    this.warrants.set(attackerId, now + WARRANT_MS);
  }

  canIntercept(id, target, home, now) {
    if (!target?.hp || target.online === false || (target.landing && target.landing !== "approach")) return false;
    const range = distance(target, home);
    if (range > RESPONSE_RANGE) return false;
    if ((this.warrants.get(id) ?? 0) > now) return true;
    const pirate = id === "npc:pirate" || id.startsWith(PIRATE_PREFIX);
    return pirate && (range <= DOCK_GUARD_RANGE || Boolean(target.attackTarget));
  }

  update(room, seconds, now, previousPositions) {
    for (const [id, until] of this.warrants) if (now >= until) this.warrants.delete(id);
    for (const [id, pilot] of this.pilots) {
      const { ship, port } = pilot;
      if (!ship.hp) continue;
      const home = room.dockPosition(port);
      let target = room.findAttackTarget(id, ship.attackTarget)?.ship;
      if (!this.canIntercept(ship.attackTarget, target, home, now)) {
        target = undefined;
        ship.attackTarget = "";
      }
      const onStation = distance(ship, home) <= RESPONSE_RANGE;
      if (!target && onStation && now >= pilot.nextScanAt) {
        pilot.nextScanAt = now + SCAN_MS;
        let best = RESPONSE_RANGE;
        const consider = (targetId, suspect) => {
          if (!this.canIntercept(targetId, suspect, home, now)) return;
          const range = distance(ship, suspect);
          if (range >= best) return;
          best = range;
          target = suspect;
          ship.attackTarget = targetId;
        };
        for (const [targetId, suspect] of room.state.players) consider(targetId, suspect);
        consider("npc:pirate", room.state.pirate);
      }
      if (target && onStation) {
        interceptNpc(ship, target, previousPositions.get(target) ?? target, seconds, LASER_MODELS[GUN].range);
        room.updateAttack(id, ship, now);
      } else {
        ship.attackTarget = "";
        if (distance(ship, patrolPoint(home, pilot)) < 45) pilot.angle += Math.PI / 3;
        flyNpc(ship, patrolPoint(home, pilot), seconds);
      }
      room.applySolarDamage(ship, id, now);
    }
  }

  respawn(id, room) {
    const pilot = this.pilots.get(id);
    const { ship, port, phase } = pilot;
    pilot.angle = phase;
    pilot.nextScanAt = 0;
    Object.assign(ship, { ...patrolPoint(room.dockPosition(port), pilot),
      heading: phase + Math.PI, attackTarget: "", hp: ship.maxHp, shield: ship.maxShield });
  }
}
