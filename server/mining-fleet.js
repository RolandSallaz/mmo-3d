import { LASER_MODELS } from "../shared/equipment.js";
import { COURIER_HULL, NOCTIL_PICKUP_RANGE, SCOUT_HP } from "../shared/inventory.js";
import { planFlight } from "../shared/solar-navigation.js";
import { WORLD_SIZE } from "../shared/world.js";
import { interceptNpc } from "./npc-flight.js";

const GUN = "pulse";
const WORK_RANGE = 280;
const REPLAN_MS = 1_500;
const SEARCH_MS = 1_000;
const LOOT_TIMEOUT_MS = 14_000;
const BREAK_MS = 11_000;
const TARGET_TIMEOUT_MS = 35_000;

function approachPoint(ship, rock) {
  const dx = ship.x - rock.x;
  const dy = ship.y - rock.y;
  const distance = Math.hypot(dx, dy);
  if (!distance) return { x: rock.x + WORK_RANGE, y: rock.y };
  return { x: rock.x + dx * WORK_RANGE / distance, y: rock.y + dy * WORK_RANGE / distance };
}

export class MiningFleet {
  pilots = new Map();

  constructor(state, createShip, fields, now) {
    for (const { field, asteroidIds } of fields) {
      const id = `npc:miner:${field.id}`;
      const home = { x: field.x + field.radius + 190, y: field.y };
      const ship = createShip({
        ...home, heading: -Math.PI / 2, nickname: `Шахтёр · ${field.label}`,
        model: COURIER_HULL, engineModel: "engine80", weaponLeft: GUN,
        online: true, hp: SCOUT_HP, maxHp: SCOUT_HP, shield: 0, maxShield: 0,
        attackTarget: "", landing: "", dockTarget: "",
      });
      state.players.set(id, ship);
      this.pilots.set(id, { ship, home, asteroidIds, readyAt: now + SEARCH_MS });
    }
  }

  mined(id, asteroidId, lootId, now) {
    const pilot = this.pilots.get(id);
    if (pilot?.target !== asteroidId) return;
    pilot.target = undefined;
    pilot.ship.attackTarget = "";
    pilot.lootId = lootId;
    pilot.collectBy = now + LOOT_TIMEOUT_MS;
    pilot.route = undefined;
  }

  fly(pilot, destination, room, seconds, now) {
    const { ship } = pilot;
    if (!pilot.route || now >= pilot.replanAt) {
      pilot.route = room.prepareFlight(ship, planFlight(ship, destination, WORLD_SIZE)).route;
      pilot.replanAt = now + REPLAN_MS;
    }
    const waypoint = pilot.route[0];
    if (waypoint && room.advanceFieldFlight(ship, waypoint, seconds, WORLD_SIZE)) pilot.route.shift();
  }

  update(room, seconds, now) {
    const occupied = new Set();
    for (const client of room.clients) {
      const target = room.state.players.get(client.sessionId)?.attackTarget;
      if (target) occupied.add(target);
    }

    for (const [id, pilot] of this.pilots) {
      const { ship } = pilot;
      if (!ship.hp) continue;
      if (pilot.lootId) {
        const loot = room.state.spaceLoot.get(pilot.lootId);
        if (loot && now < pilot.collectBy) {
          if (Math.hypot(ship.x - loot.x, ship.y - loot.y) > NOCTIL_PICKUP_RANGE) {
            this.fly(pilot, loot, room, seconds, now);
            continue;
          }
          room.collectMiningLoot(id, ship, pilot.lootId, now);
        }
        pilot.lootId = pilot.route = undefined;
        pilot.readyAt = now + BREAK_MS;
        continue;
      }
      if (now < pilot.readyAt) continue;

      let rock = room.state.meteorites.get(pilot.target);
      const timedOut = now >= pilot.targetUntil ? pilot.target : undefined;
      if (!rock?.hp || timedOut !== undefined || occupied.has(`meteorite:${pilot.target}`)) {
        pilot.target = pilot.route = undefined;
        ship.attackTarget = "";
        let nearest = Infinity;
        for (const asteroidId of pilot.asteroidIds) {
          const candidate = room.state.meteorites.get(asteroidId);
          if (!candidate?.hp || asteroidId === timedOut || occupied.has(`meteorite:${asteroidId}`)) continue;
          const distance = Math.hypot(candidate.x - ship.x, candidate.y - ship.y);
          if (distance >= nearest) continue;
          nearest = distance;
          pilot.target = asteroidId;
          rock = candidate;
        }
        if (pilot.target === undefined) {
          pilot.readyAt = now + SEARCH_MS;
          continue;
        }
        pilot.targetUntil = now + TARGET_TIMEOUT_MS;
      }

      if (Math.hypot(ship.x - rock.x, ship.y - rock.y) > WORK_RANGE + 16) {
        ship.attackTarget = "";
        this.fly(pilot, approachPoint(ship, rock), room, seconds, now);
      } else {
        pilot.route = undefined;
        interceptNpc(ship, rock, rock, seconds, LASER_MODELS[GUN].range);
        ship.attackTarget = `meteorite:${pilot.target}`;
        room.updateAttack(id, ship, now);
      }
    }
  }

  respawn(id, now) {
    const pilot = this.pilots.get(id);
    const { ship, home } = pilot;
    Object.assign(ship, { ...home, heading: -Math.PI / 2, hp: ship.maxHp, shield: ship.maxShield });
    pilot.target = pilot.lootId = pilot.route = undefined;
    pilot.readyAt = now + SEARCH_MS;
  }
}
