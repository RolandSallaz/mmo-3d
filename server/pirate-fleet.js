import { LASER_MODELS } from "../shared/equipment.js";
import { flyNpc, interceptNpc } from "./npc-flight.js";
import { jumpGates, PIRATE_STATION_ID, pirateStationPosition, sunPosition, WORLD_SIZE } from "../shared/world.js";

export const PIRATE_PREFIX = "npc:raider:";
const HARBOR = pirateStationPosition(WORLD_SIZE);
const SUN = sunPosition(WORLD_SIZE);
const GATES = jumpGates(WORLD_SIZE);
const SCAN_INTERVAL = 450;
const DETECTION_RANGE = 950;
const PATROL_RADIUS = 560;
const CHASE_LIMIT = 2400;
const CHASE_MS = 15_000;
const REPAIR_MS = 6_000;
const RELAUNCH_DELAY_MS = 1_000;
const GUN = "starterLaser";

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function offset(position, angle, radius) {
  return { x: position.x + Math.cos(angle) * radius, y: position.y + Math.sin(angle) * radius };
}

function tradeHideout(room) {
  const angle = Math.atan2(room.planet.y - SUN.y, room.planet.x - SUN.x);
  return offset(room.planet, angle + 2.65, 1050);
}

export class PirateFleet {
  pilots = new Map();

  constructor(room, createShip) {
    const patrols = [
      { name: "Кремень", patrolCenter: () => offset(HARBOR, 3.4, 820), angle: 2.8 },
      { name: "Грач", patrolCenter: () => offset(HARBOR, 5.5, 1050), angle: 5.5 },
      { name: "Шрам", patrolCenter: tradeHideout, angle: 1.5 },
    ];
    patrols.forEach(({ name, patrolCenter, angle }, index) => {
      const id = PIRATE_PREFIX + index;
      const ship = createShip({
        ...offset(patrolCenter(room), angle, 320), nickname: name, online: true, model: "pirate",
        heading: angle + Math.PI / 2, hp: 105, maxHp: 105, shield: 20, maxShield: 20,
        shieldModel: "shield", engineModel: "engine80", weaponLeft: GUN,
      });
      room.state.players.set(id, ship);
      this.pilots.set(id, { ship, patrolCenter, angle, mode: "patrol", nextScanAt: 0 });
    });
  }

  canAttack(targetId, target, base, safeZones) {
    return target?.hp && target.online && !targetId.startsWith(PIRATE_PREFIX) &&
      (!target.landing || target.landing === "approach") &&
      distance(target, base) <= CHASE_LIMIT &&
      safeZones.every((position) => distance(target, position) > 450);
  }

  chooseTarget(room, pilot, base, safeZones) {
    let bestScore = DETECTION_RANGE;
    let bestId = "";
    for (const [id, target] of room.state.players) {
      if (room.security.pilots.has(id) || !this.canAttack(id, target, base, safeZones)) continue;
      const range = distance(target, pilot.ship);
      if (range > DETECTION_RANGE) continue;
      const trader = room.traders.pilots.get(id);
      const score = range - (trader?.cargo ? 220 : 0);
      if (score >= bestScore) continue;
      bestScore = score;
      bestId = id;
    }
    return bestId;
  }

  update(room, seconds, now, previousPositions) {
    const safeZones = [room.planet, room.desertPlanet, room.dockPosition("freight-station"), HARBOR, ...GATES];
    for (const [id, pilot] of this.pilots) {
      const { ship } = pilot;
      if (!ship.hp || ship.landing === "launching") continue;
      if (ship.landing === "landed") {
        if (now >= pilot.launchAt) room.launchShip(ship, now);
        continue;
      }
      const base = pilot.patrolCenter(room);
      if (pilot.mode === "redeploy") {
        if (room.destinations.has(id)) {
          room.applySolarDamage(ship, id, now);
          continue;
        }
        if (distance(ship, base) > PATROL_RADIUS) {
          const flight = room.planDestinationFlight(ship, base);
          if (flight.route.length) {
            room.destinations.set(id, flight);
            continue;
          }
        }
        pilot.mode = "patrol";
        pilot.attackerId = undefined;
        pilot.nextScanAt = now + SCAN_INTERVAL;
      }
      if (pilot.mode !== "return" && pilot.attackerId) {
        const attacker = room.state.players.get(pilot.attackerId);
        if (this.canAttack(pilot.attackerId, attacker, base, safeZones) &&
            distance(ship, attacker) <= DETECTION_RANGE) {
          if (ship.attackTarget !== pilot.attackerId || pilot.mode !== "attack") pilot.chaseUntil = now + CHASE_MS;
          ship.attackTarget = pilot.attackerId;
          pilot.mode = "attack";
        }
        pilot.attackerId = undefined;
      }
      const target = room.state.players.get(ship.attackTarget);

      if (pilot.mode !== "return" && (ship.hp <= ship.maxHp * 0.35 ||
          (pilot.mode === "attack" && (now >= pilot.chaseUntil ||
            !this.canAttack(ship.attackTarget, target, base, safeZones))))) {
        this.retreat(pilot);
      }

      if (pilot.mode === "patrol" && now >= pilot.nextScanAt) {
        pilot.nextScanAt = now + SCAN_INTERVAL;
        ship.attackTarget = this.chooseTarget(room, pilot, base, safeZones);
        if (ship.attackTarget) {
          pilot.mode = "attack";
          pilot.chaseUntil = now + CHASE_MS;
        }
      }

      if (pilot.mode === "attack") {
        const prey = room.state.players.get(ship.attackTarget);
        interceptNpc(ship, prey, previousPositions.get(prey) ?? prey, seconds, LASER_MODELS[GUN].range);
        room.updateAttack(id, ship, now);
        if (!ship.attackTarget) this.retreat(pilot);
      } else if (pilot.mode === "return") {
        if (distance(ship, base) > 30) {
          pilot.repairAt = undefined;
          flyNpc(ship, base, seconds);
        } else {
          pilot.repairAt ??= now + REPAIR_MS;
          if (now >= pilot.repairAt) {
            ship.hp = ship.maxHp;
            ship.shield = ship.maxShield;
            pilot.mode = "patrol";
            pilot.nextScanAt = now + SCAN_INTERVAL;
          }
        }
      } else {
        if (distance(ship, offset(base, pilot.angle, PATROL_RADIUS)) < 35) pilot.angle += Math.PI / 2;
        flyNpc(ship, offset(base, pilot.angle, PATROL_RADIUS), seconds);
      }
      room.applySolarDamage(ship, id, now);
    }
  }

  retaliate(id, attackerId) {
    const pilot = this.pilots.get(id);
    if (pilot) pilot.attackerId = attackerId;
  }

  retreat(pilot) {
    pilot.ship.attackTarget = "";
    pilot.mode = "return";
    pilot.repairAt = undefined;
  }

  respawn(id, room, now) {
    const pilot = this.pilots.get(id);
    const { ship } = pilot;
    Object.assign(ship, room.dockPosition(PIRATE_STATION_ID), {
      landing: "landed", dockTarget: PIRATE_STATION_ID, attackTarget: "", hp: ship.maxHp, shield: ship.maxShield,
    });
    Object.assign(pilot, {
      mode: "redeploy", launchAt: now + RELAUNCH_DELAY_MS, attackerId: undefined, repairAt: undefined, chaseUntil: undefined,
    });
  }
}
