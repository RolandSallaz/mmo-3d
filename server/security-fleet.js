import { LASER_MODELS } from "../shared/equipment.js";
import { PATROL_HULL } from "../shared/ship-geometry.js";
import { PIRATE_FACTION } from "../shared/world.js";
import { canInterceptShip, closestNpcTarget, flyNpc, interceptNpc } from "./npc-flight.js";

export const PATROL_PREFIX = "npc:patrol:";
const WARRANT_MS = 90_000;
const RESPONSE_RANGE = 3600;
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

  constructor(room, createShip, sectorAt) {
    this.sectorAt = sectorAt;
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
      this.pilots.set(id, { ship, port, sector: sectorAt(home), radius, phase, angle: phase, nextScanAt: 0 });
    });
  }

  report(room, attackerId, targetId, now) {
    if (!attackerId || attackerId.startsWith("npc:") || !targetId) return;
    const attacker = room.state.players.get(attackerId);
    const target = room.state.players.get(targetId);
    // A wanted pilot can be engaged by other players.
    if (!attacker || !target || target.faction === PIRATE_FACTION || (this.warrants.get(targetId) ?? 0) > now) return;
    if ((this.warrants.get(attackerId) ?? 0) <= now) {
      room.clients.getById(attackerId)?.send("security:notice", "Дозор объявил вас в розыск на 90 секунд.");
    }
    this.warrants.set(attackerId, now + WARRANT_MS);
  }

  wantedTarget(room, id, pilot, home, now) {
    if (distance(pilot.ship, home) > RESPONSE_RANGE) return;
    const current = pilot.ship.attackTarget;
    const target = this.warrants.has(current) ? room.findAttackTarget(id, current)?.ship : undefined;
    if (canInterceptShip(target) && distance(target, home) <= RESPONSE_RANGE) return [current, target];
    if (now < pilot.nextScanAt) return;
    pilot.nextScanAt = now + SCAN_MS;
    let best = RESPONSE_RANGE;
    let closest;
    for (const suspectId of this.warrants.keys()) {
      const suspect = room.findAttackTarget(id, suspectId)?.ship;
      if (!canInterceptShip(suspect) || distance(suspect, home) > RESPONSE_RANGE) continue;
      const range = distance(pilot.ship, suspect);
      if (range >= best) continue;
      best = range;
      closest = [suspectId, suspect];
    }
    return closest;
  }

  update(room, seconds, now, previousPositions) {
    for (const [id, until] of this.warrants) if (now >= until) this.warrants.delete(id);
    const piratesBySector = new Map();
    const addPirate = (id, ship) => {
      if (ship?.faction !== PIRATE_FACTION || !canInterceptShip(ship)) return;
      const sector = this.sectorAt(ship);
      let pirates = piratesBySector.get(sector);
      if (!pirates) piratesBySector.set(sector, pirates = []);
      pirates.push([id, ship]);
    };
    for (const [id, ship] of room.state.players) addPirate(id, ship);
    addPirate("npc:pirate", room.state.pirate);

    for (const [id, pilot] of this.pilots) {
      const { ship, port, sector } = pilot;
      if (!ship.hp) continue;
      const home = room.dockPosition(port);
      const pirates = piratesBySector.get(sector);
      const contact = (pirates && closestNpcTarget(pirates, ship)) ?? this.wantedTarget(room, id, pilot, home, now);
      if (contact) {
        const [targetId, target] = contact;
        ship.attackTarget = targetId;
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
