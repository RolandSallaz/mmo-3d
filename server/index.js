import { CHAT_COOLDOWN_MS, CHAT_MESSAGE_LIMIT } from "../shared/chat.js";
import { createHash } from "node:crypto";
import { fireLasers } from "./laser.js";
import { advanceMissile, missileSalvos } from "./missiles.js";
import { createFieldAsteroid, createMeteorite, FIELD_ASTEROID_COUNT, firstMeteoriteImpact, meteoriteStrength, rollAsteroidLoot, METEORITE_SPAWN_DISTANCE,
  randomMeteoriteDestination, steerMeteorite } from "./meteorites.js";
import { createAsteroidNavigator, createFieldFlight, routeCrossesField } from "./asteroid-navigation.js";
import { ErrorCode, Room, ServerError, defineRoom, defineServer } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { schema } from "@colyseus/schema";
import { engineModel, MISSILE_MODEL, SHIELD_MODELS, WEAPON_MOUNTS } from "../shared/equipment.js";
import { NOCTIL_PICKUP_RANGE, NOCTIL_SLIME, COURIER_HULL, QUEST_NOCTIL_COUNT, SCOUT_HP, STARTER_HULL, STARTER_HP } from "../shared/inventory.js";
import { advanceNoctil, createNoctilBrain } from "./noctil-ai.js";
import { advanceFlight, estimateRouteSeconds, getShipSpeed, FLIGHT_TICK_MS } from "../shared/flight.js";
import { advanceSafeFlight, planFlight } from "../shared/solar-navigation.js";
import {
  ASTEROID_FIELD_RADIUS, DESERT_PLANET_RADIUS, FREIGHT_STATION_RADIUS, PLANET_RADIUS, SUN_HEAT_RADIUS, WORLD_SIZE,
  desertPlanetPosition, freightStationPosition, frontierPositions, jumpGateCrossing, jumpGates, JUMP_GATE_RADIUS, meteoritePosition, planetPosition, sunPosition,
} from "../shared/world.js";

import {
  applyInventoryMove, collectCargo, getInventory, initializeInventoryStore, loadCharacter, loseCargoOnDeath,
  saveFlightPosition, saveLastBase, saveQuestAsteroid, saveQuestNoctil, selectInventoryShip, updateQuest,
} from "./inventory-store.js";

import {
  unloadToStation, withdrawFromStation, acceptMaterialsQuest, completeMaterialsQuest, acceptAridFlight, acceptFirstDelivery, acceptWeaponFitment, completeAridFlight, completeFirstDelivery, completeWeaponFitment,
} from "./inventory.js";

const SUN = sunPosition(WORLD_SIZE);
const METEORITE_CENTER = meteoritePosition(WORLD_SIZE);
const FRONTIER = frontierPositions(WORLD_SIZE);
const GATES = jumpGates(WORLD_SIZE);
const SOLAR_DAMAGE = 6;
const SOLAR_DAMAGE_INTERVAL = 500;
const orbitStartedAt = performance.now();
const PIRATE_ORBIT_RADIUS = 222;
const PIRATE_ORBIT_SPEED = 0.52;
const PIRATE_START_ANGLE = Math.PI * 0.42;
const PIRATE_HP = 150;
const ENABLE_PIRATE = process.env.MMO_ENABLE_PIRATE === "1";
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
const Player = schema({ nickname: "string", x: "float32", y: "float32", heading: "float32", online: "boolean", attackTarget: "string", engineModel: "string", secondaryEngineModel: "string", shieldModel: "string", ...HULL, ...WEAPON_SLOTS, landing: "string", dockTarget: "string", model: "string" });
const PirateShip = schema({ x: "float32", y: "float32", heading: "float32", shieldModel: "string", ...HULL, ...WEAPON_SLOTS });
const Missile = schema({ x: "float32", y: "float32", heading: "float32", hp: "uint8", owner: "string" });
const Meteorite = schema({ x: "float32", y: "float32", radius: "float32", vx: "float32", vy: "float32", hp: "uint8", maxHp: "uint8" });
const Noctil = schema({ x: "float32", y: "float32", heading: "float32", radius: "float32", hp: "uint8", maxHp: "uint8", charging: "boolean" });
const SlimeCharge = schema({ x: "float32", y: "float32", heading: "float32", originX: "float32", originY: "float32", launchedAt: "uint32" });
const SpaceLoot = schema({ x: "float32", y: "float32", item: "string" });
const WorldState = schema({ size: "uint32", players: { map: Player }, pirate: PirateShip, missiles: { map: Missile }, orbitSeconds: "uint32", meteorites: { map: Meteorite }, simulationMs: "uint32", slimeCharges: { map: SlimeCharge }, spaceLoot: { map: SpaceLoot }, wildNoctils: { map: Noctil } });
const METEORITE_COUNT = 4;
const FIELD_BUMP_COOLDOWN_MS = 950;
let navigateAsteroidField = createAsteroidNavigator([]);
let advanceFieldFlight = createFieldFlight([]);
const GATE_EXIT_CLEARANCE = JUMP_GATE_RADIUS * .75;
const GATE_APPROACH_DISTANCE = 100;

function prepareFlight(start, route, direct = false) {
  const fieldFlight = !direct && routeCrossesField(start, route, FRONTIER.field, ASTEROID_FIELD_RADIUS + 100);
  return { route: fieldFlight ? navigateAsteroidField(start, route) : route, fieldFlight };
}

function gatePoint(gate, offset) {
  return { x: gate.x + gate.exitX * offset, y: gate.y + gate.exitY * offset };
}

function crossesGate(start, route) {
  for (const point of route) {
    if (GATES.some((gate) => jumpGateCrossing(gate, start, point))) return true;
    start = point;
  }
  return false;
}

function shortestPointFlight(start, destination, flight) {
  let best = flight;
  let bestSeconds = flight.route.length && !crossesGate(start, flight.route)
    ? estimateRouteSeconds(start, flight.route) : Infinity;
  const speed = getShipSpeed(start.model, engineModel(start.engineModel).speed, start.secondaryEngineModel);
  for (const gate of GATES) {
    const exit = GATES.find((other) => other !== gate);
    if (Math.hypot(gate.x - start.x, gate.y - start.y) / speed >= bestSeconds) continue;
    for (const side of [1, -1]) {
      const entry = gatePoint(gate, side * GATE_APPROACH_DISTANCE);
      const through = gatePoint(gate, side * -18);
      const approach = prepareFlight(start, [...planFlight(start, entry, WORLD_SIZE), through]);
      const { route } = approach;
      const crossing = route.length >= 2 && jumpGateCrossing(gate, route.at(-2), route.at(-1));
      if (crossing?.side !== side || Math.abs(crossing.lateral) > .01) continue;
      const entryRoute = route.slice(0, -1);
      if (crossesGate(start, entryRoute)) continue;
      const approachSeconds = estimateRouteSeconds(start, [...entryRoute, gate]);
      if (approachSeconds >= bestSeconds) continue;
      const exitStart = { ...gatePoint(exit, side * GATE_EXIT_CLEARANCE),
        heading: Math.atan2(exit.exitX * side, -exit.exitY * side), jumpExit: true };
      const onward = prepareFlight(exitStart, planFlight(exitStart, destination, WORLD_SIZE));
      if (!onward.route.length || crossesGate(exitStart, onward.route)) continue;
      const total = approachSeconds + estimateRouteSeconds({ ...exitStart, model: start.model, engineModel: start.engineModel, secondaryEngineModel: start.secondaryEngineModel }, onward.route);
      if (total >= bestSeconds) continue;
      bestSeconds = total;
      best = { ...approach, jump: { sourceId: gate.id, side, exitStart, onward } };
    }
  }
  return best;
}

function sendFlightRoute(client, { route, jump }) {
  client?.send("flight:route", jump ? [...route, jump.exitStart, ...jump.onward.route] : route);
}

const WILD_NOCTIL_COUNT = 12;
const NOCTIL_HP = 10;
const NOCTIL_RESPAWN_MS = 30_000;
const METEORITE_RESPAWN_MS = 120_000;
const SLIME_DAMAGE = 2;
const SLIME_SPEED = 300;
const SLIME_TURN_SPEED = 1.9;
const SLIME_LIFETIME_MS = 1500;
const SLIME_HIT_RADIUS = 12;
const LOOT_LIFETIME_MS = 90000;
const activeLoadouts = new Map();

function updateLoadout(characterId, { equipment, revision, shipModel, activeShipId, aridFlight, weaponFitment, weaponFitmentAsteroidDestroyed, materialsQuest, materialsQuestAsteroidDestroyed, materialsQuestNoctils }) {
  const loadout = activeLoadouts.get(characterId);
  if (!loadout) return;
  if (revision >= loadout.revision) {
    loadout.revision = revision;
    loadout.shipModel = shipModel ?? "";
    loadout.activeShipId = activeShipId;
    loadout.needsFieldAsteroid =
      (aridFlight === "completed" && weaponFitment === "accepted" && !weaponFitmentAsteroidDestroyed) ||
      (materialsQuest === "accepted" && !materialsQuestAsteroidDestroyed);
    loadout.needsNoctils = materialsQuest === "accepted" && (materialsQuestNoctils ?? 0) < QUEST_NOCTIL_COUNT;
    loadout.engineModel = equipment.engine ?? "";
    loadout.secondaryEngineModel = shipModel === COURIER_HULL ? equipment["engine-secondary"] ?? "" : "";
    loadout.shieldModel = equipment.shield ?? "";
    for (const { id, field } of WEAPON_MOUNTS) loadout[field] = shipModel === COURIER_HULL && id === "weapon-nose" ? "" : equipment[id] ?? "";
  }
  for (const player of loadout.players) {
    const switched = loadout.shipIds.get(player) !== loadout.activeShipId;
    if (switched) {
      loadout.shipIds.set(player, loadout.activeShipId);
      player.model = loadout.shipModel;
      player.maxHp = player.model === STARTER_HULL ? STARTER_HP : SCOUT_HP;
      player.hp = player.maxHp;
    }
    player.engineModel = loadout.engineModel;
    player.secondaryEngineModel = loadout.secondaryEngineModel;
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
    pirate: ENABLE_PIRATE
      ? new PirateShip({ hp: PIRATE_HP, maxHp: PIRATE_HP, shield: 45, maxShield: 45, shieldModel: "shield" })
      : undefined,
  });
  destinations = new Map();
  approaches = new Map();
  pilots = new WeakMap();
  launchStartedAt = new WeakMap();
  meteoriteRespawns = new Map();
  noctilBrains = new WeakMap();
  slimeTargets = new Map();
  slimeSequence = 0;
  lootSequence = 0;
  lootDrops = new Map();
  wildRespawns = new Map();
  meteoriteTurns = new Map();
  fieldContacts = new WeakMap();
  fieldBumpReadyAt = new WeakMap();
  laserReadyAt = new Map();
  missileTargets = new Map();
  missileSequence = 0;
  lastHitAt = new WeakMap();
  lastChatAt = new WeakMap();
  solarDamageAt = new WeakMap();
  pirateAngle = PIRATE_START_ANGLE;

  onCreate() {
    this.updateOrbit(performance.now());
    for (let index = 0; index < METEORITE_COUNT + FIELD_ASTEROID_COUNT; index++) {
      this.spawnMeteorite(String(index));
    }
    for (let index = 0; index < WILD_NOCTIL_COUNT; index++) this.spawnWildNoctil(String(index));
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
    this.onMessage("inventory:move", (client, message) => {
      if (!this.state.players.get(client.sessionId)?.hp) {
        client.send("inventory:error", "Трюм снова будет доступен после возрождения.");
        return;
      }
      return this.sendInventory(client, () => applyInventoryMove(client.auth.characterId, message));
    });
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
    const dockInventoryAction = (destination, change) => async (client, message) => {
      const player = this.state.players.get(client.sessionId);
      const { characterId } = client.auth;
      const loadout = activeLoadouts.get(characterId);
      if (!player?.online || player.landing !== "landed" || (destination && player.dockTarget !== destination) || loadout.dockAction) {
        client.send("inventory:error", "Действие доступно только после посадки в пункте назначения.");
        return;
      }
      loadout.dockAction = this.sendInventory(client, () => updateQuest(characterId, message, inventory => change(inventory, message)));
      try {
        await loadout.dockAction;
      } finally {
        loadout.dockAction = undefined;
      }
    };
    this.onMessage("storage:unload", dockInventoryAction(null, unloadToStation));
    this.onMessage("storage:withdraw", dockInventoryAction(null, (inventory, message) =>
      typeof message?.item === "string" && withdrawFromStation(inventory, message.item)));
    this.onMessage("quest:accept", dockInventoryAction("planet", acceptFirstDelivery));
    this.onMessage("quest:deliver", dockInventoryAction("freight-station", completeFirstDelivery));
    this.onMessage("quest:arid:accept", dockInventoryAction("freight-station", acceptAridFlight));
    this.onMessage("quest:arid:complete", dockInventoryAction("arid", completeAridFlight));
    this.onMessage("quest:fitment:accept", dockInventoryAction("arid", acceptWeaponFitment));
    this.onMessage("quest:fitment:complete", dockInventoryAction("arid", completeWeaponFitment));
    this.onMessage("quest:materials:accept", dockInventoryAction("arid", acceptMaterialsQuest));
    this.onMessage("quest:materials:complete", dockInventoryAction("arid", completeMaterialsQuest));
    this.onMessage("loot:collect", (client, id) => {
      if (typeof id !== "string") return;
      const player = this.state.players.get(client.sessionId);
      const loot = this.state.spaceLoot.get(id);
      const drop = this.lootDrops.get(id);
      if (!loot || !drop || drop.collecting || !player?.online || !player.hp ||
          (player.landing && player.landing !== "approach")) return;
      this.setFlightDestination(client, player, { x: loot.x, y: loot.y }, false, { lootId: id });
    });
    this.onMessage("gate:approach", (client, gateId) => {
      const player = this.state.players.get(client.sessionId);
      const gate = GATES.find(({ id }) => id === gateId);
      if (!gate || !player?.online || !player.hp || (player.landing && player.landing !== "approach")) return;
      const entry = gatePoint(gate, GATE_APPROACH_DISTANCE);
      const approach = planFlight(player, entry, WORLD_SIZE);
      approach.push({ x: gate.x - gate.exitX * 18, y: gate.y - gate.exitY * 18 });
      this.setFlightDestination(client, player, entry, false, { route: approach });
    });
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

      this.setFlightDestination(client, player, { x, y }, destination.direct === true, { useGates: destination.useGates !== false });
    });
    const beginApproach = (client, target) => {
      const player = this.state.players.get(client.sessionId);
      if (!player?.online || !player.hp || (player.landing && player.landing !== "approach")) return;
      if (player.dockTarget === target) return;
      this.destinations.delete(client.sessionId);
      player.attackTarget = "";
      player.landing = "approach";
      player.dockTarget = target;
      const dock = this.dockPosition(target);
      const flight = shortestPointFlight(player, dock, prepareFlight(player, planFlight(player, dock, WORLD_SIZE)));
      this.approaches.set(client.sessionId, { ...flight, refreshAt: 0 });
      sendFlightRoute(client, flight);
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
    this.onMessage("arid:land", (client) => beginApproach(client, "arid"));
    this.onMessage("planet:launch", (client) => launch(client, "planet"));
    this.onMessage("station:launch", (client) => launch(client, "freight-station"));
    this.onMessage("arid:launch", (client) => launch(client, "arid"));

    this.setSimulationInterval((deltaMs) => {
      const previousPositions = new Map();
      for (const ship of [this.state.pirate, ...this.state.players.values()]) {
        if (ship) previousPositions.set(ship, { x: ship.x, y: ship.y });
      }
      const previousPlanet = this.planet;
      const previousDesert = this.desertPlanet;
      const seconds = Math.min(deltaMs, 100) / 1000;
      this.pirateAngle = (this.pirateAngle + PIRATE_ORBIT_SPEED * seconds) % (2 * Math.PI);
      const now = performance.now();
      this.updateOrbit(now);
      for (const player of this.state.players.values()) {
        if (player.landing === "launching") this.advanceLaunch(player, now);
        this.rechargeShield(player, seconds, now);
      }
      if (this.state.pirate) this.rechargeShield(this.state.pirate, seconds, now);
      for (const [id, flight] of this.destinations) {
        const { route, direct, lootId, fieldFlight } = flight;
        const player = this.state.players.get(id);
        if (lootId !== undefined) {
          const loot = this.state.spaceLoot.get(lootId);
          const client = this.clients.getById(id);
          if (!loot || !client || Math.hypot(player.x - loot.x, player.y - loot.y) <= NOCTIL_PICKUP_RANGE) {
            this.destinations.delete(id);
            client?.send("flight:route", []);
            if (loot && client) void this.collectSpaceLoot(client, lootId);
            continue;
          }
        }
        const fly = direct ? advanceFlight : fieldFlight ? advanceFieldFlight : advanceSafeFlight;
        if (fly(player, route[0], seconds, WORLD_SIZE)) {
          route.shift();
          if (!route.length) {
            this.destinations.delete(id);
            const client = this.clients.getById(id);
            if (lootId !== undefined && client) void this.collectSpaceLoot(client, lootId);
          }
          sendFlightRoute(this.clients.getById(id), flight);
        }
      }
      for (const client of this.clients) {
        const player = this.state.players.get(client.sessionId);
        if (!player?.online || !player.hp || player.landing) continue;
        this.crossJumpGate(client, player, previousPositions);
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
      this.updateMeteorites(seconds, now, previousPositions, previousPlanet, previousDesert);
      for (const [id, readyAt] of this.wildRespawns) {
        if (now < readyAt) continue;
        this.wildRespawns.delete(id);
        this.spawnWildNoctil(id);
      }
      const rocks = [...this.state.meteorites.values()];
      this.updateSlimeCharges(seconds, now, rocks);
      this.updateNoctils(seconds, now, rocks);
      for (const [id, drop] of this.lootDrops) {
        if (!drop.collecting && now >= drop.expiresAt) this.removeSpaceLoot(id);
      }
    }, FLIGHT_TICK_MS);
  }

  crossJumpGate(client, player, previousPositions) {
    const start = previousPositions.get(player);
    for (const gate of GATES) {
      const crossing = jumpGateCrossing(gate, start, player);
      if (!crossing) continue;
      const { lateral, side } = crossing;
      const exit = GATES.find((option) => option !== gate);
      const exitX = exit.exitX * side;
      const exitY = exit.exitY * side;
      const clearance = GATE_EXIT_CLEARANCE;
      const approach = this.approaches.get(client.sessionId);
      const jump = (approach ?? this.destinations.get(client.sessionId))?.jump;
      player.x = exit.x + exitX * clearance - exit.exitY * lateral;
      player.y = exit.y + exitY * clearance + exit.exitX * lateral;
      player.heading = Math.atan2(exitX, -exitY);
      player.attackTarget = "";
      previousPositions.set(player, { x: player.x, y: player.y });
      client.send("gate:jump", { sourceId: gate.id, x: player.x, y: player.y });
      if (jump?.sourceId === gate.id && jump.side === side) {
        if (approach) Object.assign(approach, jump.onward, { jump: undefined, refreshAt: 0 });
        else this.destinations.set(client.sessionId, jump.onward);
        sendFlightRoute(client, jump.onward);
        break;
      }
      this.setFlightDestination(client, player, {
        x: player.x + exitX * 125,
        y: player.y + exitY * 125,
      }, false);
      break;
    }
  }

  setFlightDestination(client, player, destination, direct, { lootId, useGates, route = planFlight(player, destination, WORLD_SIZE, direct) } = {}) {
    this.approaches.delete(client.sessionId);
    player.landing = "";
    player.dockTarget = "";
    const prepared = prepareFlight(player, route, direct);
    const flight = { ...(useGates && !direct ? shortestPointFlight(player, destination, prepared) : prepared), direct, lootId };
    if (flight.route.length) this.destinations.set(client.sessionId, flight);
    else this.destinations.delete(client.sessionId);
    sendFlightRoute(client, flight);
  }

  async sendInventory(client, read) {
    try {
      const inventory = await read();
      updateLoadout(client.auth.characterId, inventory);
      client.send("inventory:state", inventory);
    } catch (error) {
      console.error("Inventory request:", error.message);
      client.send("inventory:error", "Инвентарь временно недоступен. Попробуйте ещё раз.");
    }
  }

  spawnSpaceLoot(x, y, item, now) {
    const id = String(++this.lootSequence);
    this.state.spaceLoot.set(id, new SpaceLoot({ x, y, item }));
    this.lootDrops.set(id, { expiresAt: now + LOOT_LIFETIME_MS, collecting: false });
  }

  removeSpaceLoot(id) {
    this.lootDrops.delete(id);
    this.state.spaceLoot.delete(id);
  }

  async collectSpaceLoot(client, id) {
    if (typeof id !== "string") return;
    const drop = this.lootDrops.get(id);
    const loot = this.state.spaceLoot.get(id);
    const ship = this.state.players.get(client.sessionId);
    if (!drop || drop.collecting || performance.now() >= drop.expiresAt || !ship?.online || !ship.hp || ship.landing) return;
    const pilot = this.pilots.get(ship);
    if (pilot.pickup) return;
    if (Math.hypot(ship.x - loot.x, ship.y - loot.y) > NOCTIL_PICKUP_RANGE) {
      client.send("loot:notice", "Подлетите ближе к добыче.");
      return;
    }
    drop.collecting = true;
    try {
      const { characterId } = client.auth;
      pilot.pickup = collectCargo(characterId, loot.item);
      const { collected, inventory } = await pilot.pickup;
      if (collected) {
        this.removeSpaceLoot(id);
        this.broadcast("loot:beam", {
          id, item: loot.item, x: loot.x, y: loot.y, pilotId: client.sessionId, shipX: ship.x, shipY: ship.y,
        });
      }
      updateLoadout(characterId, inventory);
      client.send("inventory:state", inventory);
      client.send("loot:notice", collected ? "Добыча в трюме." : "В трюме нет свободного места.");
    } catch (error) {
      console.error("Space loot:", error.message);
      client.send("loot:notice", "Не удалось забрать добычу. Попробуйте ещё раз.");
    } finally {
      pilot.pickup = undefined;
      drop.collecting = false;
    }
  }

  spawnWildNoctil(id) {
    const index = Number(id);
    const inner = index < 4;
    const { x, y } = FRONTIER.field;
    const radius = 24;
    const neighbors = [...this.state.wildNoctils.values()].filter((other) => other.hp);
    for (let attempt = 0; attempt < 32; attempt++) {
      const direction = Math.random() * 2 * Math.PI;
      const distance = (inner ? 540 : 1_680) + Math.random() * (inner ? 360 : 470);
      const px = x + Math.cos(direction) * distance;
      const py = y + Math.sin(direction) * distance;
      if (Math.hypot(px - x, py - y) > ASTEROID_FIELD_RADIUS - 600) continue;
      if ([...this.state.meteorites.values()].some((rock) => Math.hypot(px - rock.x, py - rock.y) < rock.radius + radius + 15)) continue;
      if (neighbors.some((other) => Math.hypot(px - other.x, py - other.y) < 110)) continue;
      const noctil = new Noctil({ x: px, y: py, heading: direction, radius, hp: NOCTIL_HP, maxHp: NOCTIL_HP });
      this.state.wildNoctils.set(id, noctil);
      this.noctilBrains.set(noctil, createNoctilBrain(px, py, index));
      return;
    }
    this.wildRespawns.set(id, performance.now() + 500);
  }

  updateNoctils(seconds, now, rocks) {
    const pilots = [];
    for (const client of this.clients) {
      const ship = this.state.players.get(client.sessionId);
      if (ship?.online && ship.hp && (!ship.landing || ship.landing === "approach")) {
        pilots.push({ ship, id: client.sessionId });
      }
    }
    for (const noctil of this.state.wildNoctils.values()) {
      if (!noctil.hp) continue;
      const target = advanceNoctil(noctil, this.noctilBrains.get(noctil), pilots, rocks, seconds);
      if (target) this.fireSlimeCharge(noctil, now, target);
    }
  }

  updateSlimeCharges(seconds, now, rocks) {
    for (const [id, { targetId, expiresAt }] of this.slimeTargets) {
      const charge = this.state.slimeCharges.get(id);
      const ship = this.state.players.get(targetId);
      if (ship?.online && ship.hp && (!ship.landing || ship.landing === "approach") && now < expiresAt) {
        const dx = ship.x - charge.x;
        const dy = ship.y - charge.y;
        const desired = Math.atan2(dy, dx);
        const turn = desired - charge.heading;
        const limit = SLIME_TURN_SPEED * seconds;
        const heading = charge.heading + Math.max(-limit, Math.min(limit, Math.atan2(Math.sin(turn), Math.cos(turn))));
        const step = SLIME_SPEED * seconds;
        const next = { x: charge.x + Math.cos(heading) * step, y: charge.y + Math.sin(heading) * step, heading };
        const pilot = { x: ship.x, y: ship.y, radius: SLIME_HIT_RADIUS };
        const impact = firstMeteoriteImpact(charge, next, 0, [pilot, ...rocks]);
        if (!impact) {
          Object.assign(charge, next);
          continue;
        }
        this.broadcast("slime:impact", { id, x: impact.x, y: impact.y, heading, simulationMs: this.state.simulationMs });
        if (impact.target === pilot && this.damageShip({ ship, id: targetId }, SLIME_DAMAGE, now)) {
          this.broadcast("ship:explosion", { x: ship.x, y: ship.y });
        }
      }
      this.state.slimeCharges.delete(id);
      this.slimeTargets.delete(id);
    }
  }

  fireSlimeCharge(alien, now, { ship, id: targetId }) {
    const dx = ship.x - alien.x;
    const dy = ship.y - alien.y;
    const heading = Math.atan2(dy, dx);
    const id = String(++this.slimeSequence);
    this.state.slimeCharges.set(id, new SlimeCharge({
      x: alien.x, y: alien.y, heading,
      originX: alien.x, originY: alien.y, launchedAt: this.state.simulationMs,
    }));
    this.slimeTargets.set(id, { targetId, expiresAt: now + SLIME_LIFETIME_MS });
  }

  spawnMeteorite(id) {
    const index = Number(id) - METEORITE_COUNT;
    const field = index >= 0;
    const rock = field ? this.findFieldAsteroidSpawn(index) : createMeteorite(METEORITE_CENTER);
    if (!rock) {
      this.meteoriteRespawns.set(id, performance.now() + 500);
      return;
    }
    const maxHp = meteoriteStrength(rock.radius, field);
    this.state.meteorites.set(id, new Meteorite({ ...rock, hp: maxHp, maxHp }));
    if (field) this.updateFieldNavigation();
  }

  updateFieldNavigation() {
    const rocks = [...this.state.meteorites].filter(([id]) => Number(id) >= METEORITE_COUNT).map(([, rock]) => ({
      x: rock.x, y: rock.y, radius: rock.radius,
    }));
    navigateAsteroidField = createAsteroidNavigator(rocks);
    advanceFieldFlight = createFieldFlight(rocks);
  }

  findFieldAsteroidSpawn(index) {
    const neighbors = [...this.state.meteorites.values(), ...this.state.wildNoctils.values(), ...this.state.players.values()];
    for (let attempt = 0; attempt < 32; attempt++) {
      const rock = createFieldAsteroid(FRONTIER.field, index);
      if (neighbors.every(other => !other.hp || Math.hypot(rock.x - other.x, rock.y - other.y) >= rock.radius + (other.radius ?? 21) + 25)) {
        return rock;
      }
    }
  }

  breakMeteorite(id, rock, x, y, now, surface = false) {
    rock.hp = 0;
    this.state.meteorites.delete(id);
    if (Number(id) >= METEORITE_COUNT) this.updateFieldNavigation();
    this.meteoriteTurns.delete(id);
    this.meteoriteRespawns.set(id, now + METEORITE_RESPAWN_MS);
    this.broadcast("meteorite:impact", {
      id, x, y, radius: rock.radius, vx: rock.vx, vy: rock.vy, surface, simulationMs: this.state.simulationMs,
    });
  }

  updateMeteorites(seconds, now, previousPositions, previousPlanet, previousDesert) {
    const targets = [
      { ...this.planet, previous: previousPlanet, radius: PLANET_RADIUS, surface: true },
      { ...this.desertPlanet, previous: previousDesert, radius: DESERT_PLANET_RADIUS, surface: true },
      {
        ...this.dockPosition("freight-station"),
        previous: freightStationPosition(previousPlanet, SUN),
        radius: FREIGHT_STATION_RADIUS,
        surface: true,
      },
    ];
    const addShip = (ship, id) => {
      if (!ship?.hp || ship.online === false || ship.landing === "landing" || ship.landing === "landed") return;
      targets.push({ x: ship.x, y: ship.y, previous: previousPositions.get(ship),
        radius: ship.model === STARTER_HULL ? 13 : 21, ship, id });
    };
    addShip(this.state.pirate);
    for (const [id, player] of this.state.players) addShip(player, id);
    const fieldShips = [];
    for (const target of targets) {
      if (!target.ship) continue;
      if (Math.hypot(target.x - FRONTIER.field.x, target.y - FRONTIER.field.y) > ASTEROID_FIELD_RADIUS + 180) {
        this.fieldContacts.delete(target.ship);
        continue;
      }
      target.fieldContacts = new Set();
      fieldShips.push(target);
    }

    for (const [id, rock] of this.state.meteorites) {
      if (Number(id) >= METEORITE_COUNT) {
        this.checkFieldAsteroidContact(id, rock, fieldShips, now);
        continue;
      }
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
        this.breakMeteorite(id, rock, x, y, now, target.surface);
        if (target.ship && this.damageShip(target, rock.maxHp, now)) {
          this.broadcast("ship:explosion", { x: target.x, y: target.y });
        }
      } else {
        Object.assign(rock, next);
      }
    }
    for (const { ship, fieldContacts } of fieldShips) this.fieldContacts.set(ship, fieldContacts);
    for (const [id, readyAt] of this.meteoriteRespawns) {
      if (now < readyAt) continue;
      this.meteoriteRespawns.delete(id);
      this.spawnMeteorite(id);
    }
  }

  checkFieldAsteroidContact(id, rock, targets, now) {
    for (const target of targets) {
      const radius = target.radius + rock.radius;
      if (Math.abs(target.x - rock.x) > radius + 60 || Math.abs(target.y - rock.y) > radius + 60 ||
          !firstMeteoriteImpact(rock, rock, rock.radius, [target])) continue;
      target.fieldContacts.add(id);
      const { ship } = target;
      if (this.fieldContacts.get(ship)?.has(id) || now < (this.fieldBumpReadyAt.get(ship) ?? 0)) continue;
      this.fieldBumpReadyAt.set(ship, now + FIELD_BUMP_COOLDOWN_MS);
      if (this.damageShip(target, Math.max(1, Math.round(rock.maxHp / 6)), now)) {
        this.broadcast("ship:explosion", { x: target.x, y: target.y });
      }
    }
  }

  dockPosition(target) {
    if (target === "arid") return this.desertPlanet;
    return target === "freight-station" ? freightStationPosition(this.planet, SUN) : this.planet;
  }

  advanceLaunch(player, now) {
    const atStation = player.dockTarget === "freight-station";
    const dock = this.dockPosition(player.dockTarget);
    const dx = dock.x - SUN.x;
    const dy = dock.y - SUN.y;
    const distance = Math.hypot(dx, dy);
    const progress = Math.min(1, (now - this.launchStartedAt.get(player)) / LAUNCH_MS);
    const planetRadius = player.dockTarget === "arid" ? DESERT_PLANET_RADIUS : PLANET_RADIUS;
    const launchPoint = atStation ? FREIGHT_STATION_RADIUS : planetRadius * 0.42;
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
        if (player.landing !== "landing" || this.state.players.get(client.sessionId) !== player) return;
        player.landing = "landed";
        const pilot = this.pilots.get(player);
        if (pilot.lastBase === player.dockTarget) return;
        pilot.lastBase = player.dockTarget;
        void saveLastBase(pilot.characterId, pilot.lastBase).catch((error) => {
          console.error("Last base:", error.message);
        });
      }, 1700);
      return;
    }
    if (!approach.jump && (!approach.route.length || now >= approach.refreshAt)) {
      Object.assign(approach, prepareFlight(player, planFlight(player, dock, WORLD_SIZE)));
      approach.refreshAt = now + (distance < 100 ? 250 : 700);
      client.send("flight:route", approach.route);
    }
    const waypoint = approach.route[0];
    if (!waypoint) return;
    const fly = approach.fieldFlight ? advanceFieldFlight : advanceSafeFlight;
    const start = { x: player.x, y: player.y };
    if (fly(player, waypoint, seconds, WORLD_SIZE)) approach.route.shift();
    if (approach.jump) this.crossJumpGate(client, player, new Map([[player, start]]));
  }

  updateOrbit(now) {
    const elapsed = now - orbitStartedAt;
    this.state.simulationMs = Math.floor(elapsed);
    this.state.orbitSeconds = Math.floor(elapsed / 1000);
    this.planet = planetPosition(WORLD_SIZE, elapsed);
    this.desertPlanet = desertPlanetPosition(WORLD_SIZE, elapsed);
    if (this.state.pirate) placePirate(this.state.pirate, this.pirateAngle, this.planet);
  }

  findAttackTarget(attackerId, targetId) {
    if (typeof targetId !== "string" || targetId === attackerId) return;
    if (targetId.startsWith("npc:noctil:")) {
      const wildId = targetId.slice("npc:noctil:".length);
      const ship = this.state.wildNoctils.get(wildId);
      return ship?.hp ? { ship, alien: true, wildId, effectId: targetId } : undefined;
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
    if (targetId === "npc:pirate") {
      const ship = this.state.pirate;
      return ship?.hp ? { ship, effectId: targetId } : undefined;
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

  damageShip({ ship, id, missileId, meteoriteId, alien, wildId, effectId }, damage, now, attackerId) {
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
      this.wildRespawns.set(wildId, now + NOCTIL_RESPAWN_MS);
      this.spawnSpaceLoot(ship.x, ship.y, NOCTIL_SLIME, now);
      const client = attackerId && this.clients.getById(attackerId);
      if (client && activeLoadouts.get(client.auth.characterId)?.needsNoctils) {
        void this.sendInventory(client, () => saveQuestNoctil(client.auth.characterId));
      }
      this.broadcast("noctil:death", { id: effectId, x: ship.x, y: ship.y, radius: ship.radius });
      return true;
    }

    if (meteoriteId !== undefined) {
      if (attackerId && Number(meteoriteId) >= METEORITE_COUNT) {
        const client = this.clients.getById(attackerId);
        if (client && activeLoadouts.get(client.auth.characterId)?.needsFieldAsteroid) {
          void this.sendInventory(client, () => saveQuestAsteroid(client.auth.characterId));
        }
        this.spawnSpaceLoot(ship.x, ship.y, rollAsteroidLoot(), now);
      }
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
      this.respawnPilot(id, ship);
      return true;
    }
    this.clock.setTimeout(() => {
      ship.hp = ship.maxHp;
      ship.shield = ship.maxShield;
    }, RESPAWN_MS);
    return true;
  }

  respawnPilot(id, ship) {
    const pilot = this.pilots.get(ship);
    const { characterId } = pilot;
    const shipId = activeLoadouts.get(characterId).shipIds.get(ship);
    const clearCargo = async () => {
      await pilot.pickup?.catch(() => {});
      try {
        const inventory = await loseCargoOnDeath(characterId, shipId);
        updateLoadout(characterId, inventory);
        this.clients.getById(id)?.send("inventory:state", inventory);
        return true;
      } catch (error) {
        console.error("Cargo loss:", error.message);
        return false;
      }
    };
    const cargoCleared = clearCargo();
    const finish = async (cleared) => {
      if (!await cleared) {
        if (this.state.players.get(id) === ship) this.clock.setTimeout(() => void finish(clearCargo()), 1000);
        return;
      }
      if (this.state.players.get(id) !== ship) return;
      Object.assign(ship, this.dockPosition(pilot.lastBase));
      ship.heading = 0;
      ship.dockTarget = pilot.lastBase;
      ship.landing = "landed";
      ship.hp = ship.maxHp;
      ship.shield = ship.maxShield;
    };
    this.clock.setTimeout(() => void finish(cargoCleared), RESPAWN_MS);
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

  onJoin(client, _options, auth) {
    const { nickname, characterId, shipModel, lastBase, flightPosition } = auth;
    const dockTarget = lastBase === "freight-station" || lastBase === "arid" ? lastBase : "planet";
    const hp = shipModel === STARTER_HULL ? STARTER_HP : SCOUT_HP;
    const inFlight = flightPosition && [flightPosition.x, flightPosition.y, flightPosition.heading].every(Number.isFinite);
    const spawn = inFlight ? flightPosition : { ...this.dockPosition(dockTarget), heading: 0 };
    const player = new Player({
      nickname, ...spawn, online: true, attackTarget: "", landing: inFlight ? "" : "landed", dockTarget: inFlight ? "" : dockTarget,
      hp, maxHp: hp, shield: 0, maxShield: 0, model: shipModel ?? "",
    });
    this.pilots.set(player, { characterId, lastBase: dockTarget });
    if (!activeLoadouts.has(characterId)) {
      activeLoadouts.set(characterId, { revision: -1, players: new Set(), shipIds: new WeakMap() });
    }
    activeLoadouts.get(characterId).players.add(player);
    updateLoadout(characterId, auth);
    player.shield = player.maxShield;
    this.state.players.set(client.sessionId, player);
  }

  persistPlayerPosition(player) {
    const pilot = this.pilots.get(player);
    if (!pilot) return;
    const position = player.hp > 0 && player.landing !== "landed"
      ? { x: player.x, y: player.y, heading: player.heading } : null;
    return saveFlightPosition(pilot.characterId, position).catch((error) => {
      console.error("Save flight position:", error.message);
    });
  }

  onDrop(client) {
    this.destinations.delete(client.sessionId);
    this.approaches.delete(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    if (player) {
      void this.persistPlayerPosition(player);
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

  async onLeave(client) {
    const player = this.state.players.get(client.sessionId);
    const saved = player?.online ? this.persistPlayerPosition(player) : undefined;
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
    await saved;
  }
}

const server = defineServer({
  transport: new WebSocketTransport(),
  rooms: { world: defineRoom(WorldRoom) },
});

await initializeInventoryStore();
await server.listen(Number(process.env.PORT ?? 2567));
