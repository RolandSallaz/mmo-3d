import { CHAT_COOLDOWN_MS, CHAT_MESSAGE_LIMIT } from "../shared/chat.js";
import { createHash } from "node:crypto";
import { fireLasers } from "./laser.js";
import { advanceMissile, missileSalvos } from "./missiles.js";
import { createMeteorite, firstMeteoriteImpact, METEORITE_DAMAGE, METEORITE_HP, METEORITE_SPAWN_DISTANCE,
  randomMeteoriteDestination, steerMeteorite } from "./meteorites.js";
import { ErrorCode, Room, ServerError, defineRoom, defineServer } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { schema } from "@colyseus/schema";
import { MISSILE_MODEL, SHIELD_MODELS, WEAPON_MOUNTS } from "../shared/equipment.js";
import { STARTER_HULL, STARTER_HP, WEAPON_TRAINING_ALIEN } from "../shared/inventory.js";
import { advanceFlight, FLIGHT_TICK_MS } from "../shared/flight.js";
import { advanceSafeFlight, planFlight } from "../shared/solar-navigation.js";
import {
  FREIGHT_STATION_RADIUS, PLANET_RADIUS, SUN_HEAT_RADIUS, WORLD_SIZE,
  freightStationPosition, meteoritePosition, planetPosition, sunPosition,
} from "../shared/world.js";

import {
  applyInventoryMove, getInventory, initializeInventoryStore, loadCharacter, saveWeaponFitmentKill, selectInventoryShip, updateQuest,
} from "./inventory-store.js";

import {
  acceptFirstDelivery, acceptWeaponFitment, completeFirstDelivery, completeWeaponFitment,
} from "./inventory.js";

const SUN = sunPosition(WORLD_SIZE);
const METEORITE_CENTER = meteoritePosition(WORLD_SIZE);
const SOLAR_DAMAGE = 6;
const SOLAR_DAMAGE_INTERVAL = 500;
const orbitStartedAt = performance.now();
const PIRATE_ORBIT_RADIUS = 222;
const PIRATE_ORBIT_SPEED = 0.52;
const PIRATE_START_ANGLE = Math.PI * 0.42;
const PLAYER_HP = 100;
const PIRATE_HP = 150;
const TEST_SHIP_HP = 110;
const MAX_MISSILES = 640;
const RESPAWN_MS = 5000;
const LAUNCH_MS = 1800;
const SHIELD_RECHARGE_DELAY = 3800;
const SHIELD_RECHARGE_RATE = 15;
const HULL = { hp: "uint16", maxHp: "uint16", shield: "float32", maxShield: "uint16" };

function placePirate(pirate, angle, planet) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  pirate.x = planet.x + cos * PIRATE_ORBIT_RADIUS;
  pirate.y = planet.y + sin * PIRATE_ORBIT_RADIUS;
  pirate.heading = Math.atan2(-sin, -cos);
}
const WEAPON_SLOTS = Object.fromEntries(WEAPON_MOUNTS.map(({ field }) => [field, "string"]));
const Player = schema({ nickname: "string", x: "float32", y: "float32", heading: "float32", online: "boolean", attackTarget: "string", engineModel: "string", shieldModel: "string", ...HULL, ...WEAPON_SLOTS, landing: "string", dockTarget: "string", model: "string" });
const TestShip = schema({ x: "float32", y: "float32", heading: "float32", shieldModel: "string", ...HULL, ...WEAPON_SLOTS });
const Missile = schema({ x: "float32", y: "float32", heading: "float32", hp: "uint8", owner: "string" });
const Meteorite = schema({ x: "float32", y: "float32", radius: "float32", vx: "float32", vy: "float32", hp: "uint8", maxHp: "uint8" });
const TrainingAlien = schema({ x: "float32", y: "float32", radius: "float32", hp: "uint8", maxHp: "uint8" });
const WorldState = schema({ size: "uint32", players: { map: Player }, testShip: TestShip, pirate: TestShip, missiles: { map: Missile }, orbitSeconds: "uint32", meteorites: { map: Meteorite }, trainingAlien: TrainingAlien, simulationMs: "uint32" });
const METEORITE_COUNT = 4;
const TRAINING_ALIEN_HP = 10;
const TRAINING_ALIEN_RESPAWN_MS = 8000;
const spawnPoints = Array.from({ length: 36 }, (_, index) => {
  const cell = (index + 14) % 36;
  return {
    x: WORLD_SIZE / 2 + (cell % 6 - 2) * 96,
    y: WORLD_SIZE / 2 + (Math.floor(cell / 6) - 2) * 96,
  };
}).filter(({ x, y }) => Math.hypot(x - SUN.x, y - SUN.y) >= SUN_HEAT_RADIUS + 48);

const activeLoadouts = new Map();

function updateLoadout(characterId, { equipment, revision, shipModel, activeShipId, weaponFitment, weaponFitmentAlienDefeated }) {
  const loadout = activeLoadouts.get(characterId);
  if (!loadout) return;
  if (revision >= loadout.revision) {
    loadout.revision = revision;
    loadout.shipModel = shipModel ?? "";
    loadout.activeShipId = activeShipId;
    loadout.needsTrainingAlien = weaponFitment === "accepted" && !weaponFitmentAlienDefeated;
    loadout.engineModel = equipment.engine ?? "";
    loadout.shieldModel = equipment.shield ?? "";
    for (const { id, field } of WEAPON_MOUNTS) loadout[field] = equipment[id] ?? "";
  }
  for (const player of loadout.players) {
    const switched = loadout.shipIds.get(player) !== loadout.activeShipId;
    if (switched) {
      loadout.shipIds.set(player, loadout.activeShipId);
      player.model = loadout.shipModel;
      player.maxHp = player.model === STARTER_HULL ? STARTER_HP : PLAYER_HP;
      player.hp = player.maxHp;
    }
    player.engineModel = loadout.engineModel;
    player.shieldModel = loadout.shieldModel;
    for (const { field } of WEAPON_MOUNTS) player[field] = loadout[field];
    player.maxShield = SHIELD_MODELS[loadout.shieldModel]?.capacity ?? 0;
    player.shield = switched ? player.maxShield : Math.min(player.shield, player.maxShield);
  }
}

class WorldRoom extends Room {
  maxClients = 32;
  state = new WorldState({
    size: WORLD_SIZE,
    testShip: new TestShip({
      x: WORLD_SIZE / 2 + 100, y: WORLD_SIZE / 2 + 53, heading: 0.48,
      hp: TEST_SHIP_HP, maxHp: TEST_SHIP_HP, shield: 0, maxShield: 0, shieldModel: "",
    }),
    pirate: new TestShip({ hp: PIRATE_HP, maxHp: PIRATE_HP, shield: 45, maxShield: 45, shieldModel: "shield" }),
  });
  destinations = new Map();
  approaches = new Map();
  launchStartedAt = new WeakMap();
  meteoriteRespawns = new Map();
  trainingAlienRespawnAt = Infinity;
  meteoriteTurns = new Map();
  laserReadyAt = new Map();
  missileTargets = new Map();
  missileSequence = 0;
  lastHitAt = new WeakMap();
  lastChatAt = new WeakMap();
  solarDamageAt = new WeakMap();
  pirateAngle = PIRATE_START_ANGLE;

  onCreate() {
    this.updateOrbit(performance.now());
    for (let index = 0; index < METEORITE_COUNT; index++) {
      this.spawnMeteorite(String(index));
    }
    this.onMessage("chat:send", (client, message) => {
      const player = this.state.players.get(client.sessionId);
      if (!player?.online || typeof message !== "string" || message.length > CHAT_MESSAGE_LIMIT) return;
      const text = message.trim();
      if (!text) return;
      const now = performance.now();
      if (now - (this.lastChatAt.get(player) ?? -Infinity) < CHAT_COOLDOWN_MS) {
        client.send("chat:slow");
        return;
      }
      this.lastChatAt.set(player, now);
      this.broadcast("chat:message", { nickname: player.nickname, text });
    });
    this.onMessage("inventory:get", (client) =>
      this.sendInventory(client, () => getInventory(client.auth.characterId)));
    this.onMessage("inventory:move", (client, message) =>
      this.sendInventory(client, () => applyInventoryMove(client.auth.characterId, message)));
    this.onMessage("hangar:select", async (client, message) => {
      const player = this.state.players.get(client.sessionId);
      const { characterId } = client.auth;
      const loadout = activeLoadouts.get(characterId);
      if (!player?.online || player.landing !== "landed" || loadout.players.size !== 1 || loadout.dockAction) {
        client.send("inventory:error", "Смена корабля доступна после посадки в одной игровой сессии.");
        return;
      }
      loadout.dockAction = this.sendInventory(client, () => selectInventoryShip(characterId, message));
      try {
        await loadout.dockAction;
      } finally {
        loadout.dockAction = undefined;
      }
    });
    const dockQuest = (destination, change) => async (client, message) => {
      const player = this.state.players.get(client.sessionId);
      const { characterId } = client.auth;
      const loadout = activeLoadouts.get(characterId);
      if (!player?.online || player.landing !== "landed" || player.dockTarget !== destination || loadout.dockAction) {
        client.send("inventory:error", "Действие доступно только после посадки в пункте назначения.");
        return;
      }
      loadout.dockAction = this.sendInventory(client, () => updateQuest(characterId, message, change));
      try {
        await loadout.dockAction;
      } finally {
        loadout.dockAction = undefined;
      }
    };
    this.onMessage("quest:accept", dockQuest("planet", acceptFirstDelivery));
    this.onMessage("quest:deliver", dockQuest("freight-station", completeFirstDelivery));
    this.onMessage("quest:fitment:accept", dockQuest("freight-station", acceptWeaponFitment));
    this.onMessage("quest:fitment:complete", dockQuest("freight-station", completeWeaponFitment));
    this.onMessage("attack", (client, targetId) => {
      const player = this.state.players.get(client.sessionId);
      if (!player?.online || !player.hp || player.landing) return;
      if (targetId === "" || targetId === player.attackTarget) {
        player.attackTarget = "";
        return;
      }
      if (!this.findAttackTarget(client.sessionId, targetId)) return;
      player.attackTarget = targetId;
    });
    this.onMessage("move", (client, destination) => {
      const x = destination?.x;
      const y = destination?.y;
      const player = this.state.players.get(client.sessionId);
      if (!Number.isFinite(x) || !Number.isFinite(y) ||
          x < 0 || x > WORLD_SIZE || y < 0 || y > WORLD_SIZE ||
          !player?.online || !player.hp || (player.landing && player.landing !== "approach")) return;

      this.approaches.delete(client.sessionId);
      player.landing = "";
      player.dockTarget = "";
      const direct = destination.direct === true;
      const route = planFlight(player, { x, y }, WORLD_SIZE, direct);
      this.destinations.set(client.sessionId, { route, direct });
      client.send("flight:route", route);
    });
    const beginApproach = (client, target) => {
      const player = this.state.players.get(client.sessionId);
      if (!player?.online || !player.hp || (player.landing && player.landing !== "approach")) return;
      if (player.dockTarget === target) return;
      this.destinations.delete(client.sessionId);
      player.attackTarget = "";
      player.landing = "approach";
      player.dockTarget = target;
      this.approaches.set(client.sessionId, { route: [], refreshAt: 0 });
    };
    const launch = async (client, target) => {
      const dockAction = activeLoadouts.get(client.auth.characterId)?.dockAction;
      if (dockAction) await dockAction;
      const player = this.state.players.get(client.sessionId);
      if (!player?.online || player.landing !== "landed" || player.dockTarget !== target) return;
      const now = performance.now();
      this.launchStartedAt.set(player, now);
      player.landing = "launching";
      this.advanceLaunch(player, now);
    };
    this.onMessage("planet:land", (client) => beginApproach(client, "planet"));
    this.onMessage("station:dock", (client) => beginApproach(client, "freight-station"));
    this.onMessage("planet:launch", (client) => launch(client, "planet"));
    this.onMessage("station:launch", (client) => launch(client, "freight-station"));

    this.setSimulationInterval((deltaMs) => {
      const previousPositions = new Map();
      for (const ship of [this.state.pirate, ...this.state.players.values()]) {
        previousPositions.set(ship, { x: ship.x, y: ship.y });
      }
      const previousPlanet = this.planet;
      const seconds = Math.min(deltaMs, 100) / 1000;
      this.pirateAngle = (this.pirateAngle + PIRATE_ORBIT_SPEED * seconds) % (2 * Math.PI);
      const now = performance.now();
      this.updateOrbit(now);
      for (const player of this.state.players.values()) {
        if (player.landing === "launching") this.advanceLaunch(player, now);
        this.rechargeShield(player, seconds, now);
      }
      this.rechargeShield(this.state.pirate, seconds, now);
      for (const [id, { route, direct }] of this.destinations) {
        const player = this.state.players.get(id);
        const fly = direct ? advanceFlight : advanceSafeFlight;
        if (fly(player, route[0], seconds, WORLD_SIZE)) {
          route.shift();
          if (!route.length) this.destinations.delete(id);
          this.clients.getById(id)?.send("flight:route", route);
        }
      }
      this.updateMissiles(seconds, now);
      for (const client of this.clients) {
        const player = this.state.players.get(client.sessionId);
        if (player?.landing === "approach" && player.hp) this.approachDock(client, player, seconds, now);
        if (player?.landing === "landing" || player?.landing === "landed") continue;
        if (player?.online && player.hp && this.applySolarDamage(player, client, now)) continue;
        if (player?.online && player.hp && player.attackTarget) {
          this.updateAttack(client, player, now);
        }
      }
      this.updateMeteorites(seconds, now, previousPositions, previousPlanet);
      if (now >= this.trainingAlienRespawnAt) this.spawnTrainingAlien();
    }, FLIGHT_TICK_MS);
  }

  async sendInventory(client, read) {
    try {
      const inventory = await read();
      updateLoadout(client.auth.characterId, inventory);
      if (activeLoadouts.get(client.auth.characterId)?.needsTrainingAlien) this.ensureTrainingAlien();
      client.send("inventory:state", inventory);
    } catch (error) {
      console.error("Inventory request:", error.message);
      client.send("inventory:error", "Инвентарь временно недоступен. Попробуйте ещё раз.");
    }
  }

  ensureTrainingAlien() {
    const alien = this.state.trainingAlien;
    if (Number.isFinite(this.trainingAlienRespawnAt)) return;
    if (alien?.hp) {
      const dock = this.dockPosition("freight-station");
      if (Math.hypot(alien.x - dock.x, alien.y - dock.y) < 900) return;
      for (const player of this.state.players.values()) {
        if (player.online && player.hp && !player.landing && Math.hypot(alien.x - player.x, alien.y - player.y) < 600) return;
      }
    }
    this.spawnTrainingAlien();
  }

  spawnTrainingAlien() {
    const dock = this.dockPosition("freight-station");
    const dx = dock.x - SUN.x;
    const dy = dock.y - SUN.y;
    const distance = Math.hypot(dx, dy);
    this.state.trainingAlien = new TrainingAlien({
      x: dock.x + (254 * dx - 96 * dy) / distance,
      y: dock.y + (254 * dy + 96 * dx) / distance,
      radius: 24, hp: TRAINING_ALIEN_HP, maxHp: TRAINING_ALIEN_HP,
    });
    this.trainingAlienRespawnAt = Infinity;
  }

  spawnMeteorite(id) {
    this.state.meteorites.set(id, new Meteorite({
      ...createMeteorite(METEORITE_CENTER), hp: METEORITE_HP, maxHp: METEORITE_HP,
    }));
  }

  breakMeteorite(id, rock, x, y, now, surface = false) {
    rock.hp = 0;
    this.state.meteorites.delete(id);
    this.meteoriteTurns.delete(id);
    this.meteoriteRespawns.set(id, now + 8000);
    this.broadcast("meteorite:impact", {
      id, x, y, vx: rock.vx, vy: rock.vy, surface, simulationMs: this.state.simulationMs,
    });
  }

  updateMeteorites(seconds, now, previousPositions, previousPlanet) {
    const targets = [{ ...this.planet, previous: previousPlanet, radius: PLANET_RADIUS, kind: "planet" }];
    const addShip = (ship, id) => {
      if (!ship.hp || ship.online === false || ship.landing === "landing" || ship.landing === "landed") return;
      targets.push({ x: ship.x, y: ship.y, previous: previousPositions.get(ship),
        radius: ship.model === STARTER_HULL ? 13 : 21, kind: "ship", ship, id });
    };
    addShip(this.state.testShip);
    addShip(this.state.pirate);
    for (const [id, player] of this.state.players) addShip(player, id);

    for (const [id, rock] of this.state.meteorites) {
      const dx = rock.x - METEORITE_CENTER.x;
      const dy = rock.y - METEORITE_CENTER.y;
      if (!this.meteoriteTurns.has(id) && Math.hypot(dx, dy) > METEORITE_SPAWN_DISTANCE + 450 &&
          dx * rock.vx + dy * rock.vy > 0) {
        this.meteoriteTurns.set(id, randomMeteoriteDestination(METEORITE_CENTER));
      }
      const turn = this.meteoriteTurns.get(id);
      if (turn && steerMeteorite(rock, turn, seconds)) this.meteoriteTurns.delete(id);
      const next = { x: rock.x + rock.vx * seconds, y: rock.y + rock.vy * seconds };
      const impact = firstMeteoriteImpact(rock, next, rock.radius, targets);
      if (impact) {
        const { target, x, y } = impact;
        this.breakMeteorite(id, rock, x, y, now, target.kind === "planet");
        if (target.ship && this.damageShip(target, METEORITE_DAMAGE, now)) {
          this.broadcast("ship:explosion", { x: target.x, y: target.y });
        }
      } else {
        Object.assign(rock, next);
      }
    }
    for (const [id, readyAt] of this.meteoriteRespawns) {
      if (now < readyAt) continue;
      this.spawnMeteorite(id);
      this.meteoriteRespawns.delete(id);
    }
  }

  dockPosition(target) {
    return target === "freight-station" ? freightStationPosition(this.planet, SUN) : this.planet;
  }

  advanceLaunch(player, now) {
    const atStation = player.dockTarget === "freight-station";
    const dock = this.dockPosition(player.dockTarget);
    const dx = dock.x - SUN.x;
    const dy = dock.y - SUN.y;
    const distance = Math.hypot(dx, dy);
    const progress = Math.min(1, (now - this.launchStartedAt.get(player)) / LAUNCH_MS);
    const launchPoint = atStation ? FREIGHT_STATION_RADIUS : PLANET_RADIUS * 0.42;
    const clearance = atStation ? FREIGHT_STATION_RADIUS + 42 : 190;
    const offset = launchPoint + (clearance - launchPoint) * progress ** 1.25;
    player.x = dock.x + dx * offset / distance;
    player.y = dock.y + dy * offset / distance;
    player.heading = Math.atan2(dx, -dy);
    if (progress === 1) {
      player.landing = "";
      player.dockTarget = "";
      this.launchStartedAt.delete(player);
    }
  }

  approachDock(client, player, seconds, now) {
    const approach = this.approaches.get(client.sessionId);
    if (!approach) return;
    const dock = this.dockPosition(player.dockTarget);
    const distance = Math.hypot(player.x - dock.x, player.y - dock.y);
    if (distance <= 10) {
      Object.assign(player, dock);
      player.landing = "landing";
      this.approaches.delete(client.sessionId);
      client.send("flight:route", []);
      this.clock.setTimeout(() => {
        if (player.landing === "landing") player.landing = "landed";
      }, 1700);
      return;
    }
    if (!approach.route.length || now >= approach.refreshAt) {
      approach.route = planFlight(player, dock, WORLD_SIZE);
      approach.refreshAt = now + (distance < 100 ? 250 : 700);
      client.send("flight:route", approach.route);
    }
    if (advanceSafeFlight(player, approach.route[0], seconds, WORLD_SIZE)) approach.route.shift();
  }

  updateOrbit(now) {
    const elapsed = now - orbitStartedAt;
    this.state.simulationMs = Math.floor(elapsed);
    this.state.orbitSeconds = Math.floor(elapsed / 1000);
    this.planet = planetPosition(WORLD_SIZE, elapsed);
    placePirate(this.state.pirate, this.pirateAngle, this.planet);
  }

  findAttackTarget(attackerId, targetId) {
    if (typeof targetId !== "string" || targetId === attackerId) return;
    if (targetId === WEAPON_TRAINING_ALIEN) {
      const pilot = this.clients.getById(attackerId);
      const ship = this.state.trainingAlien;
      if (ship?.hp && activeLoadouts.get(pilot?.auth?.characterId)?.needsTrainingAlien) {
        return { ship, alien: true, effectId: targetId };
      }
      return;
    }
    if (targetId.startsWith("meteorite:")) {
      const meteoriteId = targetId.slice("meteorite:".length);
      const ship = this.state.meteorites.get(meteoriteId);
      return ship?.hp ? { meteoriteId, ship, effectId: targetId } : undefined;
    }
    if (targetId.startsWith("missile:")) {
      const missileId = targetId.slice("missile:".length);
      const ship = this.state.missiles.get(missileId);
      return ship?.hp && ship.owner !== attackerId ? { missileId, ship } : undefined;
    }
    if (targetId === "npc:pirate" || targetId === "npc:test") {
      const ship = targetId === "npc:pirate" ? this.state.pirate : this.state.testShip;
      return ship.hp ? { ship, effectId: targetId } : undefined;
    }
    const ship = this.state.players.get(targetId);
    if (ship?.online && ship.hp && ship.landing !== "landed" && ship.landing !== "landing") return { id: targetId, ship };
  }

  updateAttack(client, player, now) {
    const target = this.findAttackTarget(client.sessionId, player.attackTarget);
    if (!target) {
      player.attackTarget = "";
      return;
    }

    const canLaunch = target.missileId === undefined && !target.alien &&
      WEAPON_MOUNTS.some(({ field }) => player[field] === "missile");
    const readyAt = this.laserReadyAt.get(client.sessionId) ?? WEAPON_MOUNTS.map(() => 0);
    if (canLaunch) {
      const launches = missileSalvos(player, target.ship, readyAt, now, WORLD_SIZE,
        MAX_MISSILES - this.state.missiles.size);
      if (launches.length) this.broadcast("missile:launch", { x: player.x, y: player.y });
      for (const launch of launches) {
        const id = String(this.missileSequence++);
        this.state.missiles.set(id, new Missile({
          ...launch, hp: MISSILE_MODEL.missileHp, owner: client.sessionId,
        }));
        this.missileTargets.set(id, { target, launchedAt: now });
        this.laserReadyAt.set(client.sessionId, readyAt);
      }
    }
    const hitRadius = target.alien || target.meteoriteId !== undefined ? target.ship.radius : target.missileId !== undefined ? 4 : undefined;
    const shots = fireLasers(player, target.ship, readyAt, now, WORLD_SIZE, hitRadius);
    if (!shots.length) return;

    this.laserReadyAt.set(client.sessionId, readyAt);
    const effects = [];
    for (const { damage, slotIndex, cooldown, ...shot } of shots) {
      readyAt[slotIndex] = now + cooldown;
      const destroyed = this.damageShip(target, damage, now, client.sessionId);
      effects.push({
        ...shot, shooterId: client.sessionId, slotIndex, hit: true, destroyed,
        explosion: destroyed && !target.alien && target.missileId === undefined && target.meteoriteId === undefined
          ? { x: target.ship.x, y: target.ship.y } : undefined,
      });
      if (destroyed) {
        player.attackTarget = "";
        break;
      }
    }
    this.broadcast("laser:shots", effects);
  }

  updateMissiles(seconds, now) {
    const impacts = [];
    for (const [id, { target, launchedAt }] of this.missileTargets) {
      const missile = this.state.missiles.get(id);
      const landed = target.ship.landing === "landing" || target.ship.landing === "landed";
      const result = landed ? "expired" : advanceMissile(missile, target.ship, (now - launchedAt) / 1000, seconds, WORLD_SIZE);
      if (result === "flying") continue;
      if (result === "hit") {
        const destroyed = this.damageShip(target, MISSILE_MODEL.damage, now, missile.owner);
        impacts.push({
          x: missile.x, y: missile.y,
          explosion: destroyed && !target.alien && target.missileId === undefined && target.meteoriteId === undefined
            ? { x: target.ship.x, y: target.ship.y } : undefined,
        });
      }
      this.state.missiles.delete(id);
      this.missileTargets.delete(id);
    }
    if (impacts.length) this.broadcast("missile:impacts", impacts);
  }

  rechargeShield(ship, seconds, now) {
    if (!ship.hp || ship.shield >= ship.maxShield || now - (this.lastHitAt.get(ship) ?? -Infinity) < SHIELD_RECHARGE_DELAY) return;
    ship.shield = Math.min(ship.maxShield, ship.shield + SHIELD_RECHARGE_RATE * seconds);
  }

  applySolarDamage(ship, client, now) {
    if (Math.hypot(ship.x - SUN.x, ship.y - SUN.y) >= SUN_HEAT_RADIUS ||
        now < (this.solarDamageAt.get(ship) ?? 0)) return false;
    this.solarDamageAt.set(ship, now + SOLAR_DAMAGE_INTERVAL);
    client.send("solar:hit");
    if (!this.damageShip({ ship, id: client.sessionId }, SOLAR_DAMAGE, now)) return false;
    this.broadcast("ship:explosion", { x: ship.x, y: ship.y });
    return true;
  }

  damageShip({ ship, id, missileId, meteoriteId, alien, effectId }, damage, now, attackerId) {
    if (!ship.hp) return false;

    const hasShield = !alien && missileId === undefined && meteoriteId === undefined;
    const absorbed = hasShield ? Math.min(ship.shield, damage) : 0;
    const hull = Math.min(ship.hp, Math.ceil(damage - absorbed));
    ship.hp -= hull;
    if (hasShield) {
      ship.shield -= absorbed;
      this.lastHitAt.set(ship, now);
    }
    const hit = {
      target: id ?? effectId ?? `missile:${missileId}`,
      x: ship.x, y: ship.y, hull, shield: absorbed,
    };
    if (attackerId && attackerId !== id) this.clients.getById(attackerId)?.send("damage:number", hit);
    if (id) this.clients.getById(id)?.send("damage:number", { ...hit, incoming: true });
    if (ship.hp) return false;

    if (alien) {
      this.trainingAlienRespawnAt = now + TRAINING_ALIEN_RESPAWN_MS;
      this.broadcast("ship:explosion", { x: ship.x, y: ship.y });
      const pilot = this.clients.getById(attackerId);
      if (pilot) void this.sendInventory(pilot, () => saveWeaponFitmentKill(pilot.auth.characterId));
      return true;
    }

    if (meteoriteId !== undefined) {
      this.breakMeteorite(meteoriteId, ship, ship.x, ship.y, now);
      return true;
    }

    if (missileId !== undefined) {
      this.state.missiles.delete(missileId);
      this.missileTargets.delete(missileId);
      return true;
    }

    if (id) {
      this.destinations.delete(id);
      this.approaches.delete(id);
      this.launchStartedAt.delete(ship);
      ship.landing = "";
      ship.dockTarget = "";
      ship.attackTarget = "";
    }
    this.clock.setTimeout(() => {
      if (id && this.state.players.get(id) !== ship) return;
      if (id) {
        Object.assign(ship, this.findSpawn());
        ship.heading = 0;
      }
      ship.hp = ship.maxHp;
      ship.shield = ship.maxShield;
    }, RESPAWN_MS);
    return true;
  }

  static async onAuth(_token, options) {
    const nickname = typeof options.nickname === "string" ? options.nickname.trim() : "";
    if (!nickname || nickname.length > 24) {
      throw new ServerError(ErrorCode.AUTH_FAILED, "Nickname must be 1–24 characters.");
    }
    const credential = options?.inventoryToken;
    if (typeof credential !== "string" || !/^[a-f0-9]{64}$/.test(credential)) {
      throw new ServerError(ErrorCode.AUTH_FAILED, "Invalid character credential.");
    }
    const characterId = createHash("sha256").update(credential).digest("hex");
    return { ...await loadCharacter(characterId, nickname), characterId };
  }

  findSpawn() {
    const players = [...this.state.players.values()].filter((player) => player.hp);
    return spawnPoints.find(({ x, y }) =>
      players.every((player) => Math.hypot(player.x - x, player.y - y) >= 56)
    ) ?? spawnPoints.find(({ x, y }) =>
      players.every((player) => player.x !== x || player.y !== y)
    );
  }

  onJoin(client, _options, auth) {
    const { nickname, characterId, shipModel } = auth;
    const hp = shipModel === STARTER_HULL ? STARTER_HP : PLAYER_HP;
    const player = new Player({
      nickname, ...this.planet, heading: 0, online: true, attackTarget: "", landing: "landed", dockTarget: "planet",
      hp, maxHp: hp, shield: 0, maxShield: 0, model: shipModel ?? "",
    });
    if (!activeLoadouts.has(characterId)) {
      activeLoadouts.set(characterId, { revision: -1, players: new Set(), shipIds: new WeakMap() });
    }
    activeLoadouts.get(characterId).players.add(player);
    updateLoadout(characterId, auth);
    player.shield = player.maxShield;
    this.state.players.set(client.sessionId, player);
    if (activeLoadouts.get(characterId)?.needsTrainingAlien) this.ensureTrainingAlien();
  }

  onDrop(client) {
    this.destinations.delete(client.sessionId);
    this.approaches.delete(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    if (player) {
      player.online = false;
      player.attackTarget = "";
      if (player.landing === "approach") {
        player.landing = "";
        player.dockTarget = "";
      }
    }
    this.allowReconnection(client, 120);
  }

  onReconnect(client) {
    const player = this.state.players.get(client.sessionId);
    if (player) player.online = true;
  }

  onLeave(client) {
    this.laserReadyAt.delete(client.sessionId);
    const characterId = client.auth?.characterId;
    const loadout = activeLoadouts.get(characterId);
    if (loadout) {
      loadout.players.delete(this.state.players.get(client.sessionId));
      if (!loadout.players.size) activeLoadouts.delete(characterId);
    }
    this.destinations.delete(client.sessionId);
    this.approaches.delete(client.sessionId);
    this.state.players.delete(client.sessionId);
  }
}

const server = defineServer({
  transport: new WebSocketTransport(),
  rooms: { world: defineRoom(WorldRoom) },
});

await initializeInventoryStore();
await server.listen(Number(process.env.PORT ?? 2567));
