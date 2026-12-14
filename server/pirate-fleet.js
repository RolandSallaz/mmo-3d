import { PirateCalls } from "./pirate-calls.js";
import { LASER_MODELS } from "../shared/equipment.js";
import { canInterceptShip, closestNpcTarget, flyNpc, interceptNpc } from "./npc-flight.js";
import { HOME_BELTS, miningSystems, jumpGates, PIRATE_FACTION, PIRATE_STATION_ID, pirateStationPosition, pirateSystem, sunPosition, WORLD_SIZE } from "../shared/world.js";

export const PIRATE_PREFIX = "npc:raider:";
const HARBOR = pirateStationPosition(WORLD_SIZE);
const HARBOR_SECTOR = pirateSystem(WORLD_SIZE).id;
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
  calls = new PirateCalls();

  constructor(room, createShip, sectorAt) {
    this.sectorAt = sectorAt;
    const patrols = [
      { name: "Кремень", patrolCenter: () => offset(HARBOR, 3.4, 820), angle: 2.8 },
      { name: "Грач", patrolCenter: () => offset(HARBOR, 5.5, 1050), angle: 5.5 },
      { name: "Шрам", patrolCenter: tradeHideout, homePatrol: () => offset(HARBOR, .9, 950), angle: 1.5 },
    ];
    const fields = miningSystems(WORLD_SIZE);
    const names = { lumena: "Скат", nival: "Север", saffron: "Коршун" };
    for (const [home, belt] of Object.entries(HOME_BELTS)) {
      const field = fields.find(entry => entry.id === belt);
      const base = offset(field, 0, field.radius + 320);
      patrols.push({ name: names[home], patrolCenter: () => base, angle: Math.PI, local: true });
    }
    patrols.forEach(({ name, patrolCenter, homePatrol, angle, local }, index) => {
      const id = PIRATE_PREFIX + index;
      const ship = createShip({
        ...offset(patrolCenter(room), angle, 320), nickname: name, online: true, model: "pirate", faction: PIRATE_FACTION,
        heading: angle + Math.PI / 2, hp: 105, maxHp: 105, shield: 20, maxShield: 20,
        shieldModel: "shield", engineModel: "engine80", weaponLeft: GUN,
      });
      room.state.players.set(id, ship);
      this.pilots.set(id, { ship, local, patrolCenter, homePatrol, angle, guardsHarbor: sectorAt(ship) === HARBOR_SECTOR,
        mode: "patrol", nextScanAt: 0 });
    });
  }

  canAttack(target, base, safeZones) {
    return canInterceptShip(target) && target.faction !== PIRATE_FACTION &&
      distance(target, base) <= CHASE_LIMIT &&
      safeZones.every((position) => distance(target, position) > 450);
  }

  chooseTarget(room, pilot, base, safeZones, now) {
    let bestScore = DETECTION_RANGE;
    let bestId = "";
    for (const [id, target] of room.state.players) {
      if (room.security.pilots.has(id) || !this.canAttack(target, base, safeZones)) continue;
      const range = distance(target, pilot.ship);
      if (range > DETECTION_RANGE || this.calls.protected(room, target, now)) continue;
      const trader = room.traders.pilots.get(id);
      const score = range - (trader?.cargo ? 220 : 0);
      if (score >= bestScore) continue;
      bestScore = score;
      bestId = id;
    }
    return bestId;
  }

  raidConvoy(room, now, safeZones) {
    this.nextRaid ??= now + 180_000;
    if (now < this.nextRaid) return;
    this.nextRaid = now + 5000;
    const raider = this.pilots.get(PIRATE_PREFIX + "2");
    if (!raider.guardsHarbor || raider.mode !== "patrol" || !raider.ship.hp || raider.ship.landing) return;
    const convoy = [...room.traders.pilots.values()].find(({ cargo, ship }) =>
      cargo && this.canAttack(ship, ship, safeZones) && safeZones.every(point => distance(ship, point) > 950) &&
      room.clients.some(client => {
        const pilot = room.state.players.get(client.sessionId);
        return canInterceptShip(pilot) && distance(pilot, ship) < 4000;
      }));
    if (!convoy) return;
    this.nextRaid = now + 240_000;
    const base = offset(convoy.ship, convoy.ship.heading - Math.PI / 2, 550);
    Object.assign(raider.ship, base, { attackTarget: "", heading: convoy.ship.heading + Math.PI });
    Object.assign(raider, { guardsHarbor: false, patrolCenter: () => base, nextScanAt: now, raidUntil: now + 45_000 });
    for (const client of room.clients) {
      const pilot = room.state.players.get(client.sessionId);
      if (pilot && distance(pilot, base) < 5000) {
        client.send("security:notice", `Сигнал бедствия · ${convoy.ship.nickname} просит защиты от пиратов.`);
      }
    }
  }

  update(room, seconds, now, previousPositions) {
    const safeZones = [room.planet, room.desertPlanet, room.dockPosition("freight-station"), ...(room.remotePlanets?.values() ?? []), HARBOR, ...GATES];
    this.safeZones = safeZones;
    this.calls.update(room, now);
    this.raidConvoy(room, now, safeZones);
    const intruders = [];
    for (const [id, ship] of room.state.players) {
      if (ship.faction !== PIRATE_FACTION && canInterceptShip(ship) && this.sectorAt(ship) === HARBOR_SECTOR &&
          !this.calls.protected(room, ship, now)) {
        intruders.push([id, ship]);
      }
    }
    for (const [id, pilot] of this.pilots) {
      const { ship } = pilot;
      if (!ship.hp || ship.landing === "launching") continue;
      if (ship.landing === "landed") {
        if (now >= pilot.launchAt) room.launchShip(ship, now);
        continue;
      }
      if (pilot.raidUntil && now >= pilot.raidUntil) {
        pilot.raidUntil = undefined;
        this.respawn(id, room, now);
        continue;
      }
      const base = pilot.patrolCenter(room);
      const intruder = pilot.guardsHarbor && closestNpcTarget(intruders, ship);
      if (intruder) {
        const [targetId, target] = intruder;
        if (pilot.mode === "redeploy") room.destinations.delete(id);
        if (!this.calls.allowAttack(room, targetId, ship, now, () =>
          canInterceptShip(ship) && canInterceptShip(target) && this.sectorAt(target) === HARBOR_SECTOR)) {
          ship.attackTarget = "";
          room.applySolarDamage(ship, id, now);
          continue;
        }
        pilot.mode = "guard";
        pilot.attackerId = undefined;
        ship.attackTarget = targetId;
        interceptNpc(ship, target, previousPositions.get(target) ?? target, seconds, LASER_MODELS[GUN].range);
        room.updateAttack(id, ship, now);
        room.applySolarDamage(ship, id, now);
        continue;
      }
      if (pilot.mode === "guard") this.retreat(pilot);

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
        if (this.canAttack(attacker, base, safeZones) &&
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
            !this.canAttack(target, base, safeZones))))) {
        this.retreat(pilot);
      }

      if (pilot.mode === "patrol" && now >= pilot.nextScanAt) {
        pilot.nextScanAt = now + SCAN_INTERVAL;
        const victim = this.chooseTarget(room, pilot, base, safeZones, now);
        const prey = room.state.players.get(victim);
        if (victim && !this.calls.allowAttack(room, victim, ship, now, () =>
          canInterceptShip(ship) && this.canAttack(prey, pilot.patrolCenter(room), this.safeZones) &&
          distance(ship, prey) <= DETECTION_RANGE)) {
          room.applySolarDamage(ship, id, now);
          continue;
        }
        ship.attackTarget = victim;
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

  retaliate(id, attackerId, room, now) {
    const pilot = this.pilots.get(id);
    if (pilot) {
      this.calls.provoke(room, attackerId, now);
      pilot.attackerId = attackerId;
    }
  }

  retreat(pilot) {
    pilot.ship.attackTarget = "";
    pilot.mode = "return";
    pilot.repairAt = undefined;
  }

  respawn(id, room, now) {
    const pilot = this.pilots.get(id);
    const { ship } = pilot;
    if (pilot.local) {
      Object.assign(ship, pilot.patrolCenter(room), { hp: ship.maxHp, shield: ship.maxShield, attackTarget: "" });
      Object.assign(pilot, { mode: "patrol", attackerId: undefined, nextScanAt: now + SCAN_INTERVAL });
      return;
    }
    pilot.patrolCenter = pilot.homePatrol ?? pilot.patrolCenter;
    Object.assign(ship, room.dockPosition(PIRATE_STATION_ID), {
      landing: "landed", dockTarget: PIRATE_STATION_ID, attackTarget: "", hp: ship.maxHp, shield: ship.maxShield,
    });
    Object.assign(pilot, {
      mode: "redeploy", guardsHarbor: true, raidUntil: undefined, launchAt: now + RELAUNCH_DELAY_MS,
      attackerId: undefined, repairAt: undefined, chaseUntil: undefined,
    });
  }
}
