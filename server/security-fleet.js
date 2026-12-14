import { FACTIONS, sameFaction } from "../shared/factions.js";
import { LASER_MODELS } from "../shared/equipment.js";
import { PATROL_HULL } from "../shared/ship-geometry.js";
import { PIRATE_FACTION } from "../shared/world.js";
import { canInterceptShip, closestNpcTarget, flyNpc, interceptNpc } from "./npc-flight.js";

export const PATROL_PREFIX = "npc:patrol:";
const WARRANT_MS = 90_000;
const RESPONSE_RANGE = 3600;
const GUN = "pulse";
const PATROLS = [
  { port: "planet", name: "Люмена", radius: 750, phase: 0 },
  { port: "arid", name: "Арид", radius: 660, phase: Math.PI },
  { port: "planet:nival:0", name: "Ниваль", radius: 720, phase: Math.PI / 2 },
  { port: "planet:nival:1", name: "Крион", radius: 660, phase: Math.PI },
  { port: "planet:saffron:0", name: "Сурик", radius: 750, phase: 0 },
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
      const faction = Object.keys(FACTIONS).find(key => [FACTIONS[key].home, FACTIONS[key].second].includes(port));
      const ship = createShip({
        faction,
        ...patrolPoint(home, { angle: phase, radius }), heading: phase + Math.PI,
        nickname: `Дозор · ${name}`, model: PATROL_HULL, engineModel: "engine100",
        online: true, hp: 140, maxHp: 140, shield: 45, maxShield: 45,
        shieldModel: "shield", weaponLeft: GUN,
      });
      room.state.players.set(id, ship);
      this.pilots.set(id, { ship, port, sector: sectorAt(home), radius, phase, angle: phase });
    });
  }

  report(room, attackerId, targetId, now) {
    if (!attackerId || attackerId.startsWith("npc:") || !targetId) return;
    const attacker = room.state.players.get(attackerId);
    const target = room.state.players.get(targetId);
    if (!attacker || !target || target.faction === PIRATE_FACTION || sameFaction(attacker.faction, target.faction)) return;
    // A faction only responds in its own system. Civilian traffic is protected locally.
    const sector = this.sectorAt(target);
    const guard = [...this.pilots.values()].find(pilot => pilot.sector === sector);
    if (!guard || (target.faction && guard.ship.faction !== target.faction) ||
        sameFaction(guard.ship.faction, attacker.faction)) return;
    const warrants = this.warrants.get(attackerId) ?? new Map();
    if ((warrants.get(sector) ?? 0) <= now) {
      room.clients.getById(attackerId)?.send("security:notice",
        `Дозор · ${FACTIONS[guard.ship.faction].name} · вы в розыске на 90 секунд.`);
    }
    warrants.set(sector, now + WARRANT_MS);
    this.warrants.set(attackerId, warrants);
  }

  escortPoint(room, pilot, home, now) {
    if (now >= (pilot.nextEscortScan ?? 0)) {
      pilot.nextEscortScan = now + 1000;
      pilot.escort = undefined;
      let nearest = RESPONSE_RANGE;
      for (const trader of room.traders?.pilots.values() ?? []) {
        if (!trader.cargo || !canInterceptShip(trader.ship)) continue;
        const range = distance(home, trader.ship);
        if (range < nearest) {
          pilot.escort = trader;
          nearest = range;
        }
      }
    }
    const trader = pilot.escort;
    if (!trader?.cargo || !canInterceptShip(trader.ship) || distance(home, trader.ship) > RESPONSE_RANGE) return;
    return {
      x: trader.ship.x + 120 * Math.cos(trader.ship.heading),
      y: trader.ship.y + 120 * Math.sin(trader.ship.heading),
    };
  }

  update(room, seconds, now, previousPositions) {
    const threats = new Map();
    for (const [id, warrants] of this.warrants) {
      for (const [sector, until] of warrants) if (now >= until) warrants.delete(sector);
      const attacker = room.state.players.get(id);
      if (!warrants.size || !attacker?.hp) {
        this.warrants.delete(id);
        continue;
      }
      if (!canInterceptShip(attacker)) continue;
      const sector = this.sectorAt(attacker);
      if (!warrants.has(sector)) continue;
      if (!threats.has(sector)) threats.set(sector, []);
      threats.get(sector).push([id, attacker]);
    }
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
      const attackers = threats.get(sector);
      const contact = (attackers && closestNpcTarget(attackers, ship)) ?? (pirates && closestNpcTarget(pirates, ship));
      if (contact) {
        const [targetId, target] = contact;
        ship.attackTarget = targetId;
        interceptNpc(ship, target, previousPositions.get(target) ?? target, seconds, LASER_MODELS[GUN].range);
        room.updateAttack(id, ship, now);
      } else {
        ship.attackTarget = "";
        const escort = this.escortPoint(room, pilot, home, now);
        if (!escort && distance(ship, patrolPoint(home, pilot)) < 45) pilot.angle += Math.PI / 3;
        flyNpc(ship, escort ?? patrolPoint(home, pilot), seconds);
      }
      room.applySolarDamage(ship, id, now);
    }
  }

  respawn(id, room) {
    const pilot = this.pilots.get(id);
    const { ship, port, phase } = pilot;
    pilot.angle = phase;
    Object.assign(ship, { ...patrolPoint(room.dockPosition(port), pilot),
      heading: phase + Math.PI, attackTarget: "", hp: ship.maxHp, shield: ship.maxShield });
  }
}
