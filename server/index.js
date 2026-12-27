import { createFrontier, addFrontierSpawns } from "./frontier.js";
import { VARIANTS, phased } from "../shared/frontier.js";
import { bindAuction } from "./auction.js";
import { updateFrostStrike } from "./frost-heart.js";
import { cryoniteSites, CRYONITE, ICE, FROST_HEART, FROST } from "../shared/cryonite.js";
import { OUTPOSTS, outpostReward } from "../shared/outposts.js";
import { inLinkRange, tradeAtOutpost } from "./outposts.js";
import { bindPorts, initializePorts } from "./port-network.js";
import { createDamageEvents } from "./damage-events.js";
import { TickStats } from "./telemetry.js";
import { restoreMarket } from "./market-store.js";
import { contactIndex, updateView, sendNearby, flushLaserShots } from "./interest.js";
import { workshopOrder } from "./workshop.js";
import { CHAT_COOLDOWN_MS, CHAT_MESSAGE_LIMIT } from "../shared/chat.js";
import { initializeTransfers, issueTransfer, resolvePilot, verifySeat } from "./transfer.js";
import { fireLasers } from "./laser.js";
import { advanceMissile, missileSalvos } from "./missiles.js";
import { createFieldAsteroid, createMeteorite, FIELD_ASTEROID_COUNT, fieldLoot, firstMeteoriteImpact, meteoriteStrength, METEORITE_SPAWN_DISTANCE,
  randomMeteoriteDestination, steerMeteorite } from "./meteorites.js";
import { createAsteroidNavigator, createFieldFlight, routeCrossesField } from "./asteroid-navigation.js";
import { AsteroidGrid } from "./asteroid-grid.js";
import { MiningAnomalies } from "./anomalies.js";
import { ErrorCode, Room, ServerError, defineRoom, defineServer } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { Player, PirateShip, Missile, Meteorite, Noctil, SlimeCharge, SpaceLoot, TradeQuote, WorldState } from "./world-state.js";
import { engineModel, MISSILE_MODEL, MISSILE_MODELS, SHIELD_MODELS, WEAPON_MOUNTS } from "../shared/equipment.js";
import {
  workingEquipment, ITEMS, NOCTIL_PICKUP_RANGE, NOCTIL_SLIME, COURIER_HULL, QUEST_NOCTIL_COUNT, REPAIR_DROID, hullHp, STARTER_HULL,
} from "../shared/inventory.js";
import { repairHull, resetHullRepair } from "./hull-repair.js";
import { createNoctilBrain } from "./noctil-ai.js";
import { NOCTIL_HATCHLING, NOCTIL_MATRIARCH, NOCTIL_VARIANTS } from "../shared/noctils.js";
import { TraderFleet } from "./trader-fleet.js";
import { MiningFleet } from "./mining-fleet.js";
import { Parties } from "./party.js";
import { factionOf, sameFaction } from "../shared/factions.js";
import { initializeAccounts, authenticate } from "./accounts.js";
import { acceptDeliveryContract, cancelDeliveryContract, completeDeliveryContract, deliveryOffers } from "./delivery-contracts.js";
import { ORE_STOCK_LIMIT, ORE_VALUES } from "../shared/ore-market.js";
import { PirateFleet } from "./pirate-fleet.js";
import { SecurityFleet } from "./security-fleet.js";
import { advanceFlight, FLIGHT_TICK_MS } from "../shared/flight.js";
import { advanceSafeFlight, planFlight } from "../shared/solar-navigation.js";
import {
  ASTEROID_FIELD_RADIUS, closestSystem, DEEP_RIFT_ID, DESERT_PLANET_RADIUS, FREIGHT_STATION_RADIUS, PLANET_RADIUS, WORLD_SIZE,
  createOrbitFrame, freightStationPosition, jumpGateCapture, jumpGateCrossing, jumpGates, JUMP_GATE_RADIUS,
  isStationDock, meteoritePosition, miningSystems, PIRATE_FACTION, PIRATE_STATION_ID, pirateStationPosition, pirateSystem,
  solarSystems, sunPosition, systemRoute, travelSystems,
} from "../shared/world.js";

import {
  pool, applyInventoryMove, collectCargo, getInventory, initializeInventoryStore, loadCharacter, loseCargoOnDeath, wearAfterFlight,
  payPirateToll, saveEncounter, saveFlightPosition, saveLastBase, saveQuestAsteroid, saveQuestNoctil, selectInventoryShip, updateQuest,
} from "./inventory-store.js";

import {
  buyEquipment, exchangeOre, depositAtStation, unloadToStation, withdrawFromStation, acceptMaterialsQuest, completeMaterialsQuest, acceptAridFlight, acceptFirstDelivery, acceptWeaponFitment, completeAridFlight, completeFirstDelivery, completeWeaponFitment,
} from "./inventory.js";

const SUN = sunPosition(WORLD_SIZE);
const PIRATE_HARBOR = pirateSystem(WORLD_SIZE);
const PIRATE_STATION = pirateStationPosition(WORLD_SIZE);
const METEORITE_CENTER = meteoritePosition(WORLD_SIZE);
const GATES = jumpGates(WORLD_SIZE);
const GATES_BY_ID = new Map(GATES.map((gate) => [gate.id, gate]));
const STARS = solarSystems(WORLD_SIZE);
const SYSTEMS = travelSystems(WORLD_SIZE);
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
function placePirate(pirate, angle, planet) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  pirate.x = planet.x + cos * PIRATE_ORBIT_RADIUS;
  pirate.y = planet.y + sin * PIRATE_ORBIT_RADIUS;
  pirate.heading = Math.atan2(-sin, -cos);
}
const METEORITE_COUNT = 4;
const MOVING_ROCK_IDS = Array.from({ length: METEORITE_COUNT }, (_, index) => String(index));
const ASTEROID_FIELDS = miningSystems(WORLD_SIZE);
const ICE_SITES = cryoniteSites(ASTEROID_FIELDS);
const HEART_HOME = ICE_SITES.find(site => site.kind === FROST_HEART);
const ICE_CLEARINGS = ICE_SITES.flatMap(site => site === HEART_HOME
  ? [{ ...site, radius: 225 }]
  : [{ ...site, radius: 55 }, ...site.patrols.map(point => ({ ...point, radius: 100 }))]);

function inIceClearing(x, y, radius) {
  return ICE_CLEARINGS.some(site => Math.hypot(x - site.x, y - site.y) < radius + site.radius);
}
const DEEP_RIFT = ASTEROID_FIELDS.find(({ id }) => id === DEEP_RIFT_ID);
const FIELD_ASTEROID_SPAWNS = ASTEROID_FIELDS.flatMap((field) => {
  const count = field.asteroids ?? FIELD_ASTEROID_COUNT;
  return Array.from({ length: count }, (_, index) => ({
    field, slot: Math.floor(index * FIELD_ASTEROID_COUNT / count),
  }));
});
const MINING_FIELDS = ASTEROID_FIELDS.filter(({ rich }) => !rich).map((field) => ({
  field,
  asteroidIds: FIELD_ASTEROID_SPAWNS.flatMap((spawn, index) => spawn.field === field ? [String(index + METEORITE_COUNT)] : []),
}));
const FIELD_NOCTIL_SPAWNS = ASTEROID_FIELDS.flatMap((field) =>
  Array.from({ length: field.noctils }, (_, slot) => ({ field, slot })));
for (const site of ICE_SITES) {
  const field = ASTEROID_FIELDS.find(entry => entry.id === site.sector);
  for (const home of site.patrols) FIELD_NOCTIL_SPAWNS.push({ field, home, kind: CRYONITE });
}
const HUNTING_GROUNDS = SYSTEMS.filter(system => system.kind === "hunt");
addFrontierSpawns(FIELD_NOCTIL_SPAWNS, HUNTING_GROUNDS);
const FIELD_BUMP_COOLDOWN_MS = 950;
const GATE_EXIT_CLEARANCE = JUMP_GATE_RADIUS * .75;
const GATE_APPROACH_DISTANCE = 100;
const GATE_RELEASE_DISTANCE = JUMP_GATE_RADIUS * 2.5;

function gatePoint(gate, offset) {
  return { x: gate.x + gate.exitX * offset, y: gate.y + gate.exitY * offset };
}

function alignForGateTransit(ship, through, seconds) {
  const heading = Math.atan2(through.x - ship.x, ship.y - through.y);
  const turn = Math.atan2(Math.sin(heading - ship.heading), Math.cos(heading - ship.heading));
  const limit = engineModel(ship.engineModel).turnSpeed * seconds;
  if (Math.abs(turn) <= limit) return true;
  ship.heading += Math.sign(turn) * limit;
  return false;
}

function nearestSystem(point) {
  return closestSystem(SYSTEMS, point).id;
}

function systemGates(from, to) {
  const systems = systemRoute(from, to);
  return systems.slice(1).map((id, index) => GATES_BY_ID.get(`gate:${systems[index]}:${id}`));
}

function passGate(prepareFlight, start, gate, side) {
  const entry = gatePoint(gate, side * GATE_APPROACH_DISTANCE);
  const center = gatePoint(gate, 0);
  const flight = prepareFlight(start, [...planFlight(start, entry, WORLD_SIZE), center]);
  const { route } = flight;
  const finalStart = route.at(-2) ?? start;
  const end = route.at(-1);
  if (!end || end.x !== center.x || end.y !== center.y) return;
  const crossing = jumpGateCrossing(gate, finalStart, end);
  if (crossing?.side !== side || Math.abs(crossing.lateral) > .01) return;
  const exit = GATES_BY_ID.get(gate.exitId);
  const exitStart = {
    ...gatePoint(exit, side * GATE_EXIT_CLEARANCE),
    heading: Math.atan2(exit.exitX * side, -exit.exitY * side),
    jumpExit: true,
  };
  return { ...flight, jump: { sourceId: gate.id, side, exitStart } };
}

function buildGateFlight(prepareFlight, start, gates, destination) {
  let first;
  let previousJump;
  let ship = start;
  for (const gate of gates) {
    const depth = (ship.x - gate.x) * gate.exitX + (ship.y - gate.y) * gate.exitY;
    const side = depth < 0 ? -1 : 1;
    const leg = passGate(prepareFlight, ship, gate, side) ?? passGate(prepareFlight, ship, gate, -side);
    if (!leg) return;
    if (previousJump) previousJump.onward = leg;
    else first = leg;
    previousJump = leg.jump;
    ship = { ...ship, ...leg.jump.exitStart };
  }
  if (!previousJump) return;
  if (!destination) {
    const exit = GATES_BY_ID.get(GATES_BY_ID.get(previousJump.sourceId).exitId);
    destination = gatePoint(exit, previousJump.side * (GATE_EXIT_CLEARANCE + 125));
  }
  const tail = prepareFlight(ship, planFlight(ship, destination, WORLD_SIZE));
  if (!tail.route.length) return;
  previousJump.onward = tail;
  return first;
}

function sendFlightRoute(client, flight) {
  if (!client) return;
  const points = [];
  for (let leg = flight; leg; leg = leg.jump?.onward) {
    points.push(...leg.route);
    if (leg.jump) points.push(leg.jump.exitStart);
  }
  client.send("flight:route", flight?.steering ? { route: points, constrained: flight.constrained } : points);
}

const NOCTIL_HP = 10;
const NOCTIL_RESPAWN_MS = 30_000;
const MATRIARCH_RESPAWN_MS = 180_000;
const BROOD_WINDUP_MS = 1_100;
const BROOD_DISPERSE_MS = 12_000;
const BROOD_SIZE = 3;
const BROOD_LIMIT = 6;
const METEORITE_RESPAWN_MS = 120_000;
const SLIME_DAMAGE = 2;
const SLIME_SPEED = 300;
const SLIME_TURN_SPEED = 1.9;
const SLIME_LIFETIME_MS = 1500;
const SLIME_HIT_RADIUS = 12;
const LOOT_LIFETIME_MS = 90000;
const activeLoadouts = new Map();

function snapshotPosition(positions, ship) {
  let position = positions.get(ship);
  if (!position) positions.set(ship, position = {});
  position.x = ship.x;
  position.y = ship.y;
}

function updateLoadout(characterId, { equipment: installed, wear, revision, shipModel, activeShipId, aridFlight, weaponFitment, weaponFitmentAsteroidDestroyed, materialsQuest, materialsQuestAsteroidDestroyed, materialsQuestNoctils }) {
  const loadout = activeLoadouts.get(characterId);
  if (!loadout) return;
  if (revision >= loadout.revision) {
    const equipment = workingEquipment({ equipment: installed, wear });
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
    loadout.maxShield = (SHIELD_MODELS[loadout.shieldModel]?.capacity ?? 0) +
      (loadout.shieldModel && equipment.module === "capacitor" ? 30 : 0);
    loadout.module = equipment.module;
    loadout.repairDroid = equipment.module === REPAIR_DROID;
    for (const { id, field } of WEAPON_MOUNTS) loadout[field] = shipModel === COURIER_HULL && id === "weapon-nose" ? "" : equipment[id] ?? "";
  }
  for (const player of loadout.players) {
    const switched = loadout.shipIds.get(player) !== loadout.activeShipId;
    if (switched) {
      loadout.shipIds.set(player, loadout.activeShipId);
      player.model = loadout.shipModel;
      player.maxHp = hullHp(player.model);
      player.hp = player.maxHp;
    }
    player.engineModel = loadout.engineModel;
    player.secondaryEngineModel = loadout.secondaryEngineModel;
    player.shieldModel = loadout.shieldModel;
    if (switched || player.repairDroid !== loadout.repairDroid) resetHullRepair(player);
    player.repairDroid = loadout.repairDroid;
    for (const { field } of WEAPON_MOUNTS) player[field] = loadout[field];
    player.maxShield = loadout.maxShield;
    player.shield = switched ? player.maxShield : Math.min(player.shield, player.maxShield);
  }
}

class WorldRoom extends Room {
  parties = new Parties(this);
  maxClients = 32;
  state = new WorldState({
    size: WORLD_SIZE,
    partiesEnabled: true,
    missileShopEnabled: true,
    pirate: ENABLE_PIRATE
      ? new PirateShip({ hp: PIRATE_HP, maxHp: PIRATE_HP, shield: 45, maxShield: 45, shieldModel: "shield", faction: PIRATE_FACTION })
      : undefined,
  });
  destinations = new Map();
  approaches = new Map();
  pilots = new WeakMap();
  launchStartedAt = new WeakMap();
  recentGateExits = new WeakMap();
  meteoriteRespawns = new Map();
  noctilBrains = new WeakMap();
  noctilBrood = new Set();
  noctilBroodSequence = 0;
  iceImmuneUntil = new WeakMap();
  slimeTargets = new Map();
  slimeSequence = 0;
  lootSequence = 0;
  lootDrops = new Map();
  wildRespawns = new Map();
  meteoriteTurns = new Map();
  fieldContacts = new WeakMap();
  previousPositions = new WeakMap();
  nearbyRocks = [];
  fieldPilots = new Map([...ASTEROID_FIELDS, ...HUNTING_GROUNDS].map(({ id }) => [id, []]));
  anomalies = new MiningAnomalies(performance.now());
  fieldNavigators = new Map();
  advanceFieldFlight = createFieldFlight([]);
  fieldBumpReadyAt = new WeakMap();
  laserReadyAt = new Map();
  laserShots = [];
  damageEvents = createDamageEvents();
  missileTargets = new Map();
  missileSequence = 0;
  lastHitAt = new WeakMap();
  lastChatAt = new WeakMap();
  solarDamageAt = new WeakMap();
  pirateAngle = PIRATE_START_ANGLE;

  onBeforePatch() {
    if (!this.clients.length) return;
    this.contactIndex = contactIndex(this.state, this.contactIndex);
    for (const client of this.clients) updateView(this, client, this.contactIndex);
  }

  async onDispose() {
    await this.marketStore?.close();
  }

  async onCreate() {
    const stats = new TickStats();
    stats.bind(this);
    bindPorts(this, pool, activeLoadouts, getInventory);
    this.updateOrbit(performance.now());
    for (let index = 0; index < METEORITE_COUNT + FIELD_ASTEROID_SPAWNS.length; index++) {
      this.spawnMeteorite(String(index), false);
    }
    this.updateFieldNavigation();
    await bindAuction(this, pool, activeLoadouts, getInventory);
    this.frontier = createFrontier(this, ASTEROID_FIELDS, activeLoadouts, STARS, GATES);
    this.traders = new TraderFleet(this.state, (data) => new Player(data), (data) => new TradeQuote(data),
      (target) => this.dockPosition(target), performance.now());
    this.marketStore = await restoreMarket(pool, this.traders);
    this.onMessage("market:history", (client, message) => {
      const player = this.state.players.get(client.sessionId);
      const item = message?.item;
      if (player?.landing !== "landed" || typeof item !== "string" || !Object.hasOwn(ORE_VALUES, item)) return;
      const port = player.dockTarget;
      const key = port + ":" + item;
      const points = this.traders.market.has(key) ? this.marketStore.history(key) : [];
      client.send("market:history", { item, port, points });
    });
    this.clock.setInterval(() => {
      void this.marketStore.save().catch(error => console.error("Save market:", error.message));
      for (const client of this.clients) {
        const player = this.state.players.get(client.sessionId);
        if (!player?.online || player.landing || !player.hp) continue;
        const pilot = this.pilots.get(player);
        if (pilot.saving || activeLoadouts.get(pilot.characterId)?.players.size !== 1) continue;
        pilot.saving = this.persistPlayerPosition(player).finally(() => { pilot.saving = null; });
      }
    }, 15_000);
    this.miners = new MiningFleet(this.state, (data) => new Player(data), MINING_FIELDS, performance.now());
    this.raiders = new PirateFleet(this, (data) => new Player(data), nearestSystem);
    this.security = new SecurityFleet(this, (data) => new Player(data), nearestSystem);
    for (let index = 0; index < FIELD_NOCTIL_SPAWNS.length; index++) this.spawnWildNoctil(String(index));
    this.spawnNoctilMatriarch();
    this.spawnFrostHeart();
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
      this.broadcast("chat:message", { nickname: player.registered ? player.nickname : player.nickname + " · гость", text });
    });
    this.onMessage("party:action", (client, message) => this.parties.action(client.sessionId, message, performance.now()));
    this.onMessage("party:chat", (client, message) => this.parties.chat(client.sessionId, message, performance.now()));
    this.onMessage("pilot:transfer", async (client) => {
      const player = this.state.players.get(client.sessionId);
      const loadout = activeLoadouts.get(client.auth.characterId);
      if (client.auth.account || !player?.online || player.landing !== "landed" || loadout?.players.size !== 1 || loadout.dockAction) {
        client.send("pilot:code", { error: "Завершите операции, закройте другие сессии и приземлитесь." });
        return;
      }
      loadout.dockAction = issueTransfer(client.auth.characterId);
      try {
        client.send("pilot:code", { code: await loadout.dockAction, nickname: player.nickname });
      } catch {
        client.send("pilot:code", { error: "Запросить код не удалось." });
      } finally {
        loadout.dockAction = undefined;
      }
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
      loadout.dockAction = this.sendInventory(client, () => selectInventoryShip(characterId, message, player.dockTarget));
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
      if (!player?.online || player.landing !== "landed" || (destination && player.dockTarget !== factionOf(client.auth)[destination]) || !loadout || loadout.dockAction) {
        client.send("inventory:error", "Действие доступно только после посадки в пункте назначения.");
        return;
      }
      const port = player.dockTarget;
      loadout.dockAction = this.sendInventory(client, () => updateQuest(characterId, message,
        (inventory) => change(inventory, message, port, characterId)));
      try {
        await loadout.dockAction;
      } finally {
        loadout.dockAction = undefined;
      }
    };
    this.onMessage("storage:unload", dockInventoryAction(null, (inventory, _, port) => unloadToStation(inventory, port)));
    this.onMessage("market:trade", async (client, order) => {
      const reply = (error) => client.send("market:result", { error });
      const { characterId } = client.auth;
      const player = this.state.players.get(client.sessionId);
      const loadout = activeLoadouts.get(characterId);
      if (!player?.online || player.landing !== "landed" || !loadout || loadout.dockAction) {
        reply("Дождитесь посадки и завершения предыдущей операции.");
        return;
      }
      const workshop = ["craft", "train", "insure", "repair"].includes(order?.side);
      const batch = order?.side === "exchange";
      if (!Number.isInteger(order?.revision) || (!batch && (
          (!workshop && !["buy", "sell"].includes(order.side)) || typeof order.item !== "string" ||
          !Number.isInteger(order.quantity) || order.quantity < 1 || order.quantity > ORE_STOCK_LIMIT ||
          !Number.isInteger(order.total)))) {
        reply("Проверьте количество и цену.");
        return;
      }
      let inventory;
      const commitTrade = async (change) => {
        let error = "Трюм изменился. Проверьте остаток и повторите сделку.";
        inventory = await updateQuest(characterId, order, (state) => {
          error = change(state);
          return !error;
        });
        return error;
      };
      const lines = batch ? order.lines : [order];
      const sellsEquipment = !batch && Object.hasOwn(ITEMS, order.item) && ITEMS[order.item].price !== undefined;
      const action = workshop || sellsEquipment
        ? commitTrade((state) => workshop ? workshopOrder(state, order) : buyEquipment(state, order))
        : this.traders.trade(player.dockTarget, lines, () => commitTrade((state) => exchangeOre(state, lines)));
      loadout.dockAction = action;
      try {
        const error = await action;
        if (inventory) {
          updateLoadout(characterId, inventory);
          this.publishInventory(client, inventory);
        }
        reply(error);
      } catch (error) {
        console.error("Market trade:", error.message);
        reply("Биржа временно недоступна. Попробуйте ещё раз.");
      } finally {
        loadout.dockAction = undefined;
      }
    });
    this.onMessage("storage:deposit", dockInventoryAction(null, (inventory, message, port) =>
      depositAtStation(inventory, message?.source, port)));
    this.onMessage("storage:withdraw", dockInventoryAction(null, (inventory, message, port) =>
      typeof message?.item === "string" && withdrawFromStation(inventory, message.item, message.destination, port)));
    this.onMessage("quest:accept", dockInventoryAction("home", acceptFirstDelivery));
    this.onMessage("quest:deliver", dockInventoryAction("station", completeFirstDelivery));
    this.onMessage("quest:arid:accept", dockInventoryAction("station", acceptAridFlight));
    this.onMessage("quest:arid:complete", dockInventoryAction("second", completeAridFlight));
    this.onMessage("quest:fitment:accept", dockInventoryAction("second", acceptWeaponFitment));
    this.onMessage("quest:fitment:complete", dockInventoryAction("second", completeWeaponFitment));
    this.onMessage("quest:materials:accept", dockInventoryAction("second", acceptMaterialsQuest));
    this.onMessage("quest:materials:complete", dockInventoryAction("second", completeMaterialsQuest));
    this.onMessage("delivery:accept", dockInventoryAction(null, acceptDeliveryContract));
    this.onMessage("delivery:complete", dockInventoryAction(null, completeDeliveryContract));
    this.onMessage("delivery:cancel", dockInventoryAction(null, cancelDeliveryContract));
    this.onMessage("pirate:answer", async (client, message) => {
      const { characterId } = client.auth;
      const inventory = await this.raiders.calls.answer(this, client, message, change => payPirateToll(characterId, change));
      if (!inventory) return;
      updateLoadout(characterId, inventory);
      if (this.clients.getById(client.sessionId) === client) this.publishInventory(client, inventory);
    });
    this.onMessage("outpost:use", async (client, message) => {
      const site = OUTPOSTS.get(message?.id);
      const ship = this.state.players.get(client.sessionId);
      const reply = text => client.send("outpost:result", text);
      if (!inLinkRange(ship, site)) return reply("Подлетите ближе к объекту.");
      const pilot = this.pilots.get(ship);
      if (pilot.usingOutpost || pilot.pickup) return reply("Дождитесь завершения операции.");
      pilot.usingOutpost = true;
      try {
        let error = "Трюм изменился. Проверьте условия и повторите.";
        const inventory = await updateQuest(client.auth.characterId, message, state => {
          error = inLinkRange(ship, site) ? tradeAtOutpost(state, site, Date.now()) : "Связь потеряна.";
          return !error;
        });
        updateLoadout(client.auth.characterId, inventory);
        this.publishInventory(client, inventory);
        reply(error ?? `${site.name} · ${outpostReward(site)}`);
      } catch (error) {
        console.error("Outpost:", error.message);
        reply("Объект временно недоступен.");
      } finally {
        pilot.usingOutpost = false;
      }
    });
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
      const gate = GATES_BY_ID.get(gateId);
      if (!gate || !player?.online || !player.hp || (player.landing && player.landing !== "approach")) return;
      const sector = nearestSystem(player);
      const approach = systemGates(sector, gate.from);
      if (sector !== gate.from && !approach.length) {
        client.send("flight:notice", "Нет маршрута через врата.");
        return;
      }
      const [firstGate, ...remainingGates] = [...approach, gate];
      this.approachJumpGate(client, player, firstGate, remainingGates);
    });
    this.onMessage("system:travel", (client, systemId) => {
      const player = this.state.players.get(client.sessionId);
      if (!player?.online || !player.hp || (player.landing && player.landing !== "approach")) return;
      if (!SYSTEMS.some(({ id }) => id === systemId)) return;
      const sector = nearestSystem(player);
      const [firstGate, ...remainingGates] = systemGates(sector, systemId);
      if (firstGate) this.approachJumpGate(client, player, firstGate, remainingGates);
      else if (sector !== systemId) client.send("flight:notice", "Нет маршрута через врата.");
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
      const player = this.state.players.get(client.sessionId);
      if (!player?.online || !player.hp || (player.landing && player.landing !== "approach")) return;
      const offset = destination?.steering;
      if (offset !== undefined && (!Number.isFinite(offset?.x) || !Number.isFinite(offset?.y))) return;
      const x = offset ? Math.max(0, Math.min(WORLD_SIZE, player.x + offset.x)) : destination?.x;
      const y = offset ? Math.max(0, Math.min(WORLD_SIZE, player.y + offset.y)) : destination?.y;
      if (!Number.isFinite(x) || !Number.isFinite(y) ||
          x < 0 || x > WORLD_SIZE || y < 0 || y > WORLD_SIZE) return;

      this.setFlightDestination(client, player, { x, y }, destination.direct === true,
        {
          useGates: !offset && destination.useGates !== false,
          steering: Boolean(offset),
          route: offset?.x === 0 && offset.y === 0 ? [] : undefined,
        });
    });
    const beginApproach = (client, target) => {
      const player = this.state.players.get(client.sessionId);
      if (!player?.online || !player.hp || (player.landing && player.landing !== "approach")) return;
      if (player.dockTarget === target) return;
      this.beginDockApproach(client.sessionId, player, target, client);
    };
    const launch = async (client, target) => {
      const dockAction = activeLoadouts.get(client.auth.characterId)?.dockAction;
      if (dockAction) await dockAction.catch(() => {});
      const player = this.state.players.get(client.sessionId);
      if (!player?.online || player.landing !== "landed" || player.dockTarget !== target) return;
      this.launchShip(player, performance.now());
    };
    this.onMessage("planet:land", (client) => beginApproach(client, "planet"));
    this.onMessage("station:dock", (client, id = "freight-station") => {
      if (isStationDock(id)) beginApproach(client, id);
    });
    this.onMessage("arid:land", (client) => beginApproach(client, "arid"));
    this.onMessage("remote-planet:land", (client, id) => {
      if (this.remotePlanets.has(id)) beginApproach(client, id);
    });
    this.onMessage("planet:launch", (client) => launch(client, "planet"));
    this.onMessage("station:launch", (client, id = "freight-station") => {
      if (isStationDock(id)) return launch(client, id);
    });
    this.onMessage("arid:launch", (client) => launch(client, "arid"));
    this.onMessage("remote-planet:launch", (client, id) => {
      if (this.remotePlanets.has(id)) return launch(client, id);
    });

    this.setSimulationInterval((deltaMs) => {
      const started = performance.now();
      const { previousPositions } = this;
      if (this.state.pirate) snapshotPosition(previousPositions, this.state.pirate);
      for (const ship of this.state.players.values()) snapshotPosition(previousPositions, ship);
      const previousPlanet = this.planet;
      const previousDesert = this.desertPlanet;
      const previousRemotePlanets = this.remotePlanets;
      const seconds = Math.min(deltaMs, 100) / 1000;
      this.pirateAngle = (this.pirateAngle + PIRATE_ORBIT_SPEED * seconds) % (2 * Math.PI);
      const now = performance.now();
      this.updateOrbit(now);
      this.parties.expire(now);
      for (const player of this.state.players.values()) {
        if (player.frozenUntil && this.state.simulationMs >= player.frozenUntil) player.frozenUntil = 0;
        if (player.landing === "launching") this.advanceLaunch(player, now);
        this.rechargeShield(player, seconds, now);
      }
      if (this.state.pirate) this.rechargeShield(this.state.pirate, seconds, now);
      for (const [id, flight] of this.destinations) {
        const { route, direct, lootId, fieldFlight, jump, manual } = flight;
        const player = this.state.players.get(id);
        const client = this.clients.getById(id);
        if (lootId !== undefined) {
          const loot = this.state.spaceLoot.get(lootId);
          if (!loot || !client || Math.hypot(player.x - loot.x, player.y - loot.y) <= NOCTIL_PICKUP_RANGE) {
            this.destinations.delete(id);
            client?.send("flight:route", []);
            if (loot && client) void this.collectSpaceLoot(client, lootId);
            continue;
          }
        }
        const transit = jump && route.length === 1;
        if (transit && !alignForGateTransit(player, route[0], seconds)) continue;
        const fly = direct ? advanceFlight : fieldFlight ? this.advanceFieldFlight : advanceSafeFlight;
        const arrived = fly(player, route[0], this.frontier.boosted(player, now) ? seconds * 1.6 : seconds, WORLD_SIZE);
        if ((manual || transit) && this.crossJumpGate(id, player, previousPositions, client, flight)) continue;
        if (arrived) {
          route.shift();
          if (!route.length) {
            this.destinations.delete(id);
            if (lootId !== undefined && client) void this.collectSpaceLoot(client, lootId);
          }
          sendFlightRoute(client, route.length ? flight : undefined);
        }
      }
      this.updateMissiles(seconds, now);
      for (const client of this.clients) {
        const player = this.state.players.get(client.sessionId);
        if (player?.landing === "approach" && player.hp) {
          this.approachDock(client.sessionId, player, seconds, now, previousPositions, client);
        }
        if (player?.landing === "landing" || player?.landing === "landed") continue;
        if (player?.online && player.hp && this.applySolarDamage(player, client.sessionId, now, client)) continue;
        if (player?.online && player.hp && player.attackTarget) {
          this.updateAttack(client.sessionId, player, now);
        }
      }
      this.traders.update(now, this, seconds, previousPositions);
      this.miners.update(this, seconds, now);
      this.raiders.update(this, seconds, now, previousPositions);
      this.security.update(this, seconds, now, previousPositions);
      flushLaserShots(this);
      this.updateMeteorites(seconds, now, previousPositions, previousPlanet, previousDesert, previousRemotePlanets);
      for (const [id, readyAt] of this.wildRespawns) {
        if (now < readyAt) continue;
        this.wildRespawns.delete(id);
        if (id === NOCTIL_MATRIARCH) this.spawnNoctilMatriarch();
        else if (id === FROST_HEART) this.spawnFrostHeart();
        else this.spawnWildNoctil(id);
      }
      this.frontier.tick(now);
      this.updateSlimeCharges(seconds, now);
      this.updateNoctils(seconds, now);
      this.anomalies.update(this, now);
      for (const player of this.state.players.values()) {
        if (player.repairDroid) repairHull(player, now);
      }
      for (const [id, drop] of this.lootDrops) {
        if (!drop.collecting && now >= drop.expiresAt) this.removeSpaceLoot(id);
      }
      this.damageEvents.flush();
      stats.record(performance.now() - started);
    }, FLIGHT_TICK_MS);
  }

  approachJumpGate(client, player, gate, remainingGates = []) {
    const flight = buildGateFlight(this.prepareFlight, player, [gate, ...remainingGates]);
    if (!flight) {
      client.send("flight:notice", "Не удалось проложить курс к вратам.");
      return;
    }
    this.approaches.delete(client.sessionId);
    player.landing = "";
    player.dockTarget = "";
    player.attackTarget = "";
    this.destinations.set(client.sessionId, flight);
    sendFlightRoute(client, flight);
  }

  crossJumpGate(id, player, previousPositions, client, flight) {
    const start = previousPositions.get(player);
    const jump = flight.jump;
    const recentExit = this.recentGateExits.get(player);
    const stillAtExit = recentExit && Math.hypot(start.x - recentExit.x, start.y - recentExit.y) < GATE_RELEASE_DISTANCE;
    if (recentExit && !stillAtExit) this.recentGateExits.delete(player);
    // An aligned transit belongs to its planned gate. Free steering can use any aperture.
    const gates = jump ? [GATES_BY_ID.get(jump.sourceId)] : GATES;
    for (const gate of gates) {
      if (!jump && stillAtExit && gate === recentExit) continue;
      const crossing = jump ? jumpGateCrossing(gate, start, player) : jumpGateCapture(gate, start, player);
      if (!crossing) continue;
      const { lateral, side } = jump ? { lateral: 0, side: jump.side } : crossing;
      const exit = GATES_BY_ID.get(gate.exitId);
      const exitX = exit.exitX * side;
      const exitY = exit.exitY * side;
      const clearance = GATE_EXIT_CLEARANCE;
      const approach = this.approaches.get(id);
      player.x = exit.x + exitX * clearance - exit.exitY * lateral;
      player.y = exit.y + exitY * clearance + exit.exitX * lateral;
      player.heading = Math.atan2(exitX, -exitY);
      player.attackTarget = "";
      this.recentGateExits.set(player, exit);
      snapshotPosition(previousPositions, player);
      client?.send("gate:jump", { sourceId: gate.id, x: player.x, y: player.y });
      if (jump) {
        if (approach) this.approaches.set(id, { ...jump.onward, refreshAt: 0 });
        else this.destinations.set(id, jump.onward);
        sendFlightRoute(client, jump.onward);
      } else if (client) {
        this.setFlightDestination(client, player, {
          x: player.x + exitX * 125,
          y: player.y + exitY * 125,
        }, false);
      }
      return true;
    }
    return false;
  }

  setFlightDestination(client, player, destination, direct, { lootId, useGates, steering = false,
    route = planFlight(player, destination, WORLD_SIZE, direct) } = {}) {
    const prepared = this.prepareFlight(player, route, direct);
    const end = prepared.route.at(-1);
    const constrained = steering && (prepared.route.length !== 1 || end.x !== destination.x || end.y !== destination.y);
    const flight = { ...(useGates && !direct ? this.planDestinationFlight(player, destination, prepared) : prepared),
      direct, lootId, manual: direct || useGates === false, steering, constrained };
    if (useGates && !direct && !flight.route.length) {
      client.send("flight:notice", "Не удалось проложить маршрут.");
      return;
    }
    this.approaches.delete(client.sessionId);
    player.landing = "";
    player.dockTarget = "";
    player.attackTarget = "";
    if (flight.route.length) this.destinations.set(client.sessionId, flight);
    else this.destinations.delete(client.sessionId);
    sendFlightRoute(client, flight);
  }

  publishInventory(client, inventory) {
    const player = this.state.players.get(client.sessionId);
    const offers = player?.landing === "landed" ? deliveryOffers(inventory, client.auth.characterId, player.dockTarget) : [];
    client.send("inventory:state", { ...inventory, deliveryOffers: offers });
  }

  async sendInventory(client, read) {
    try {
      const inventory = await read();
      updateLoadout(client.auth.characterId, inventory);
      this.publishInventory(client, inventory);
    } catch (error) {
      console.error("Inventory request:", error.message);
      client.send("inventory:error", "Инвентарь временно недоступен. Попробуйте ещё раз.");
    }
  }

  spawnSpaceLoot(x, y, item, now, anomalyDuration) {
    const id = String(++this.lootSequence);
    const loot = new SpaceLoot({ x, y, item });
    if (anomalyDuration) loot.anomalyUntil = this.state.simulationMs + anomalyDuration;
    this.state.spaceLoot.set(id, loot);
    this.lootDrops.set(id, { expiresAt: now + (anomalyDuration ?? LOOT_LIFETIME_MS), collecting: false });
    return id;
  }

  removeSpaceLoot(id) {
    this.lootDrops.delete(id);
    this.state.spaceLoot.delete(id);
  }

  showLootPickup(id, loot, ship, pilotId) {
    this.removeSpaceLoot(id);
    sendNearby(this, "loot:beam", {
      id, item: loot.item, x: loot.x, y: loot.y, pilotId, shipX: ship.x, shipY: ship.y,
    });
  }

  collectMiningLoot(pilotId, ship, id, now) {
    const drop = this.lootDrops.get(id);
    const loot = this.state.spaceLoot.get(id);
    if (!loot || !drop || drop.collecting || now >= drop.expiresAt ||
        Math.hypot(ship.x - loot.x, ship.y - loot.y) > NOCTIL_PICKUP_RANGE) return;
    this.showLootPickup(id, loot, ship, pilotId);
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
      pilot.pickup = collectCargo(characterId, loot.item, Boolean(loot.anomalyUntil));
      const { collected, inventory } = await pilot.pickup;
      if (collected) this.showLootPickup(id, loot, ship, client.sessionId);
      updateLoadout(characterId, inventory);
      this.publishInventory(client, inventory);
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
    const { field, slot, kind, home } = FIELD_NOCTIL_SPAWNS[index];
    const ice = kind === CRYONITE;
    const inner = !ice && slot < Math.ceil(field.noctils / 3);
    const { x, y } = field;
    const spread = field.radius / ASTEROID_FIELD_RADIUS;
    const { radius, hp } = NOCTIL_VARIANTS[kind] ?? { radius: 24, hp: NOCTIL_HP };
    const neighbors = [...this.state.wildNoctils.values()].filter((other) => other.hp);
    for (let attempt = 0; attempt < 32; attempt++) {
      const direction = Math.random() * 2 * Math.PI;
      const distance = home ? attempt * 3 : spread * ((inner ? 540 : 1_680) + Math.random() * (inner ? 360 : 470));
      const px = (home?.x ?? x) + Math.cos(direction) * distance;
      const py = (home?.y ?? y) + Math.sin(direction) * distance;
      if (!ice && (distance > spread * (ASTEROID_FIELD_RADIUS - 600) || inIceClearing(px, py, radius))) continue;
      if (this.asteroidGrid.nearby({ x: px, y: py }, radius + 15, this.nearbyRocks).length) continue;
      if (neighbors.some((other) => Math.hypot(px - other.x, py - other.y) < 110)) continue;
      const noctil = new Noctil({ x: px, y: py, heading: direction, radius, hp, maxHp: hp, kind: kind ?? "" });
      this.state.wildNoctils.set(id, noctil);
      this.noctilBrains.set(noctil, createNoctilBrain(px, py, index, kind, field.id));
      return;
    }
    this.wildRespawns.set(id, performance.now() + 500);
  }

  spawnFrostHeart() {
    const { x, y } = HEART_HOME;
    const boss = new Noctil({ x, y, heading: 0, radius: FROST.radius, hp: FROST.hp, maxHp: FROST.hp, kind: FROST_HEART });
    this.state.wildNoctils.set(FROST_HEART, boss);
    this.noctilBrains.set(boss, createNoctilBrain(x, y, 0, FROST_HEART, FROST.sector));
  }

  spawnNoctilMatriarch() {
    const { radius, hp } = NOCTIL_VARIANTS[NOCTIL_MATRIARCH];
    const obstacles = [...this.state.meteorites.values(), ...this.state.players.values()];
    for (let i = 0; i <= 12; i++) {
      const heading = i * Math.PI / 6;
      const distance = i ? 170 : 0;
      const x = DEEP_RIFT.x + Math.sin(heading) * distance;
      const y = DEEP_RIFT.y - Math.cos(heading) * distance;
      if (obstacles.some((other) => other.hp &&
        Math.hypot(x - other.x, y - other.y) < radius + (other.radius ?? 21) + 22)) continue;
      const matriarch = new Noctil({ x, y, heading, radius, hp, maxHp: hp, kind: NOCTIL_MATRIARCH });
      this.state.wildNoctils.set(NOCTIL_MATRIARCH, matriarch);
      this.noctilBrains.set(matriarch, createNoctilBrain(x, y, 0, NOCTIL_MATRIARCH, DEEP_RIFT_ID));
      return;
    }
    this.wildRespawns.set(NOCTIL_MATRIARCH, performance.now() + 1_000);
  }

  disperseNoctilBrood() {
    for (const id of this.noctilBrood) this.state.wildNoctils.delete(id);
    this.noctilBrood.clear();
  }

  updateNoctilBrood(matriarch, brain, pilots, now) {
    if (!brain.target) {
      brain.hatchAt = undefined;
      matriarch.summoning = false;
      if (this.noctilBrood.size && now - brain.broodEngagedAt >= BROOD_DISPERSE_MS) this.disperseNoctilBrood();
      return;
    }
    brain.broodEngagedAt = now;
    if (now < (brain.broodReadyAt ?? 0) || this.noctilBrood.size >= BROOD_LIMIT) return;
    if (brain.hatchAt === undefined) {
      matriarch.summoning = true;
      brain.hatchAt = now + BROOD_WINDUP_MS;
      return;
    }
    if (now < brain.hatchAt) return;
    matriarch.summoning = false;
    brain.hatchAt = undefined;
    brain.broodReadyAt = now + (matriarch.hp <= matriarch.maxHp / 2 ? 5_000 : 8_000);
    this.hatchNoctils(matriarch, pilots);
  }

  hatchNoctils(matriarch, pilots) {
    const { radius, hp } = NOCTIL_VARIANTS[NOCTIL_HATCHLING];
    const count = Math.min(BROOD_SIZE, BROOD_LIMIT - this.noctilBrood.size);
    const distance = matriarch.radius + radius + 18;
    const obstacles = this.asteroidGrid.nearby(matriarch, distance + radius + 8);
    for (const { ship } of pilots) obstacles.push(ship);
    for (const id of this.noctilBrood) obstacles.push(this.state.wildNoctils.get(id));
    // Spread the brood out around the parent, skipping exits blocked by a ship or rock.
    let hatched = 0;
    for (let i = 0; i < 12 && hatched < count; i++) {
      const heading = matriarch.heading + i * Math.PI * 5 / 6;
      const x = matriarch.x + Math.sin(heading) * distance;
      const y = matriarch.y - Math.cos(heading) * distance;
      if (obstacles.some((other) => Math.hypot(x - other.x, y - other.y) <
        radius + (other.radius ?? 21) + 8)) continue;
      const index = ++this.noctilBroodSequence;
      const id = `brood:${index}`;
      const hatchling = new Noctil({ x, y, heading, radius, hp, maxHp: hp, kind: NOCTIL_HATCHLING,
        hatchedAt: this.state.simulationMs });
      this.state.wildNoctils.set(id, hatchling);
      this.noctilBrains.set(hatchling, createNoctilBrain(x, y, index, NOCTIL_HATCHLING, DEEP_RIFT_ID));
      this.noctilBrood.add(id);
      obstacles.push(hatchling);
      hatched++;
    }
  }

  updateNoctils(seconds, now) {
    // Noctils stay tethered to their home fields, far from sector boundaries.
    for (const pilots of this.fieldPilots.values()) pilots.length = 0;
    for (const client of this.clients) {
      const ship = this.state.players.get(client.sessionId);
      if (ship?.online && ship.hp && !this.frontier.hidden(ship, now) && (!ship.landing || ship.landing === "approach")) {
        this.fieldPilots.get(nearestSystem(ship))?.push({ ship, id: client.sessionId });
      }
    }
    for (const noctil of this.state.wildNoctils.values()) {
      if (!noctil.hp) continue;
      const brain = this.noctilBrains.get(noctil);
      const pilots = this.fieldPilots.get(brain.sector);
      const target = this.frontier.advance(noctil, brain, now, pilots, seconds);
      if (target) {
        this.fireSlimeCharge(noctil, now, target);
        if (VARIANTS[noctil.kind]?.species === "vespid") this.fireSlimeCharge(noctil, now, target);
      }
      if (noctil.kind === FROST_HEART) {
        updateFrostStrike(noctil, brain, pilots, this.state.simulationMs,
          ({ ship, id }) => this.hitPilot(ship, id, FROST.damage, true, now));
      }
      if (noctil.kind === NOCTIL_MATRIARCH) this.updateNoctilBrood(noctil, brain, pilots, now);
    }
  }

  hitPilot(ship, id, damage, ice, now) {
    if (this.damageShip({ ship, id }, damage, now)) {
      sendNearby(this, "ship:explosion", { x: ship.x, y: ship.y });
    } else if (ice && now >= (this.iceImmuneUntil.get(ship) ?? 0)) {
      ship.frozenUntil = this.state.simulationMs + ICE.duration;
      this.iceImmuneUntil.set(ship, now + ICE.duration + ICE.immunity);
    }
  }

  updateSlimeCharges(seconds, now) {
    for (const [id, { alien, targetId, expiresAt, damage }] of this.slimeTargets) {
      const charge = this.state.slimeCharges.get(id);
      const ship = this.state.players.get(targetId);
      if (ship?.online && ship.hp && (!ship.landing || ship.landing === "approach") && now < expiresAt) {
        const dx = ship.x - charge.x;
        const dy = ship.y - charge.y;
        const desired = Math.atan2(dy, dx);
        const turn = desired - charge.heading;
        const limit = charge.ice ? 0 : SLIME_TURN_SPEED * seconds;
        const heading = charge.heading + Math.max(-limit, Math.min(limit, Math.atan2(Math.sin(turn), Math.cos(turn))));
        const step = (charge.ice ? ICE.speed : SLIME_SPEED) * seconds;
        const next = { x: charge.x + Math.cos(heading) * step, y: charge.y + Math.sin(heading) * step, heading };
        const pilot = { x: ship.x, y: ship.y, radius: SLIME_HIT_RADIUS };
        const rocks = this.asteroidGrid.nearby(charge, step, this.nearbyRocks);
        const impact = firstMeteoriteImpact(charge, next, 0, [pilot, ...rocks]);
        if (!impact) {
          Object.assign(charge, next);
          continue;
        }
        sendNearby(this, "slime:impact", { id, ice: charge.ice, x: impact.x, y: impact.y, heading, simulationMs: this.state.simulationMs });
        if (impact.target === pilot) {
          this.frontier.impact(alien, ship, targetId, now);
          this.hitPilot(ship, targetId, damage, charge.ice, now);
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
    const ice = alien.kind === CRYONITE || alien.kind === FROST_HEART;
    this.state.slimeCharges.set(id, new SlimeCharge({ ice,
      x: alien.x, y: alien.y, heading,
      originX: alien.x, originY: alien.y, launchedAt: this.state.simulationMs,
    }));
    const damage = alien.kind === FROST_HEART || alien.kind === NOCTIL_MATRIARCH || VARIANTS[alien.kind]?.boss ? 4
      : VARIANTS[alien.kind]?.elite ? 3
      : ice ? ICE.damage : alien.kind === NOCTIL_HATCHLING ? 1 : SLIME_DAMAGE;
    this.slimeTargets.set(id, { alien, targetId, expiresAt: now + SLIME_LIFETIME_MS, damage });
  }

  spawnMeteorite(id, updateNavigation = true) {
    const index = Number(id) - METEORITE_COUNT;
    const spawn = FIELD_ASTEROID_SPAWNS[index];
    const rock = spawn ? this.findFieldAsteroidSpawn(spawn) : createMeteorite(METEORITE_CENTER);
    if (!rock) {
      this.meteoriteRespawns.set(id, performance.now() + 500);
      return;
    }
    const maxHp = rock.maxHp ?? meteoriteStrength(rock.radius);
    this.state.meteorites.set(id, new Meteorite({ ...rock, hp: maxHp, maxHp }));
    if (spawn && updateNavigation) this.updateFieldNavigation(spawn.field);
  }

  updateFieldNavigation(changedField) {
    const groups = new Map(ASTEROID_FIELDS.map((field) => [field, []]));
    for (const [id, rock] of this.state.meteorites) {
      const spawn = FIELD_ASTEROID_SPAWNS[Number(id) - METEORITE_COUNT];
      if (spawn) groups.get(spawn.field).push({ id, x: rock.x, y: rock.y, radius: rock.radius, maxHp: rock.maxHp });
    }
    for (const field of changedField ? [changedField] : ASTEROID_FIELDS) {
      this.fieldNavigators.set(field, createAsteroidNavigator(groups.get(field)));
    }
    const asteroids = [...groups.values()].flat();
    this.asteroidGrid = new AsteroidGrid(asteroids);
    this.advanceFieldFlight = createFieldFlight(asteroids);
  }

  prepareFlight = (start, route, direct = false) => {
    const fields = direct ? [] : ASTEROID_FIELDS.filter((field) => routeCrossesField(start, route, field, field.radius + 100));
    for (const field of fields) route = this.fieldNavigators.get(field)(start, route);
    return { route, fieldFlight: fields.length > 0 };
  };

  findFieldAsteroidSpawn({ field, slot }) {
    const neighbors = [...this.state.meteorites.values(), ...this.state.wildNoctils.values(), ...this.state.players.values()];
    const spread = field.radius === ASTEROID_FIELD_RADIUS ? 1 : .98 * field.radius / ASTEROID_FIELD_RADIUS;
    for (let attempt = 0; attempt < 32; attempt++) {
      const rock = createFieldAsteroid(field, slot, Math.random, spread);
      if (inIceClearing(rock.x, rock.y, rock.radius)) continue;
      if (neighbors.every(other => !other.hp || Math.hypot(rock.x - other.x, rock.y - other.y) >= rock.radius + (other.radius ?? 21) + 25)) {
        return rock;
      }
    }
  }

  breakMeteorite(id, rock, x, y, now, surface = false) {
    rock.hp = 0;
    this.state.meteorites.delete(id);
    const spawn = FIELD_ASTEROID_SPAWNS[Number(id) - METEORITE_COUNT];
    if (spawn) this.updateFieldNavigation(spawn.field);
    this.meteoriteTurns.delete(id);
    this.meteoriteRespawns.set(id, now + METEORITE_RESPAWN_MS);
    sendNearby(this, "meteorite:impact", {
      id, x, y, radius: rock.radius, vx: rock.vx, vy: rock.vy, surface, simulationMs: this.state.simulationMs,
    });
  }

  updateMeteorites(seconds, now, previousPositions, previousPlanet, previousDesert, previousRemotePlanets) {
    const targets = [
      { ...this.planet, previous: previousPlanet, radius: PLANET_RADIUS, surface: true },
      { ...this.desertPlanet, previous: previousDesert, radius: DESERT_PLANET_RADIUS, surface: true },
      {
        ...this.dockPosition("freight-station"),
        previous: freightStationPosition(previousPlanet, SUN),
        radius: FREIGHT_STATION_RADIUS,
        surface: true,
      },
      ...Array.from(this.remotePlanets, ([id, body]) => ({ ...body, previous: previousRemotePlanets.get(id), surface: true })),
      { ...PIRATE_STATION, previous: PIRATE_STATION, surface: true },
    ];
    const addShip = (ship, id) => {
      if (!ship?.hp || ship.online === false || ship.landing === "landing" || ship.landing === "landed") return;
      targets.push({ x: ship.x, y: ship.y, previous: previousPositions.get(ship),
        radius: ship.model === STARTER_HULL ? 13 : 21, ship, id });
    };
    addShip(this.state.pirate);
    for (const [id, player] of this.state.players) addShip(player, id);
    for (const id of MOVING_ROCK_IDS) {
      const rock = this.state.meteorites.get(id);
      if (!rock) continue;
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
          sendNearby(this, "ship:explosion", { x: target.x, y: target.y });
        }
      } else {
        Object.assign(rock, next);
      }
    }
    for (const target of targets) {
      if (target.ship) this.checkFieldAsteroidContact(target, now);
    }
    for (const [id, readyAt] of this.meteoriteRespawns) {
      if (now < readyAt) continue;
      this.meteoriteRespawns.delete(id);
      this.spawnMeteorite(id);
    }
  }

  checkFieldAsteroidContact(target, now) {
    const { ship } = target;
    // Include a full tick of travel before applying continuous collision detection.
    const nearby = this.asteroidGrid.nearby(target, target.radius + 60, this.nearbyRocks);
    const previous = this.fieldContacts.get(ship);
    let contacts;
    for (const rock of nearby) {
      if (!firstMeteoriteImpact(rock, rock, rock.radius, [target])) continue;
      contacts ??= new Set();
      contacts.add(rock.id);
      if (previous?.has(rock.id) || now < (this.fieldBumpReadyAt.get(ship) ?? 0)) continue;
      this.fieldBumpReadyAt.set(ship, now + FIELD_BUMP_COOLDOWN_MS);
      if (this.damageShip(target, Math.max(1, Math.round(rock.maxHp / 6)), now)) {
        sendNearby(this, "ship:explosion", { x: target.x, y: target.y });
      }
    }
    if (contacts) this.fieldContacts.set(ship, contacts);
    else if (previous) this.fieldContacts.delete(ship);
  }

  dockPosition(target) {
    if (target === PIRATE_STATION_ID) return { x: PIRATE_STATION.x, y: PIRATE_STATION.y };
    const remote = this.remotePlanets.get(target);
    if (remote) return { x: remote.x, y: remote.y };
    if (target === "arid") return this.desertPlanet;
    return target === "freight-station" ? freightStationPosition(this.planet, SUN) : this.planet;
  }

  launchShip(player, now) {
    this.launchStartedAt.set(player, now);
    player.landing = "launching";
    this.advanceLaunch(player, now);
  }

  advanceLaunch(player, now) {
    const atStation = isStationDock(player.dockTarget);
    const atPirateStation = player.dockTarget === PIRATE_STATION_ID;
    const dock = this.dockPosition(player.dockTarget);
    const remote = this.remotePlanets.get(player.dockTarget);
    const center = atPirateStation ? PIRATE_HARBOR : remote?.system ?? SUN;
    const dx = dock.x - center.x;
    const dy = dock.y - center.y;
    const distance = Math.hypot(dx, dy);
    const progress = Math.min(1, (now - this.launchStartedAt.get(player)) / LAUNCH_MS);
    const planetRadius = remote?.radius ?? (player.dockTarget === "arid" ? DESERT_PLANET_RADIUS : PLANET_RADIUS);
    const stationRadius = atPirateStation ? PIRATE_STATION.radius : FREIGHT_STATION_RADIUS;
    const launchPoint = atStation ? stationRadius : planetRadius * 0.42;
    const clearance = atStation ? stationRadius + 42 : Math.max(190, planetRadius + 42);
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

  planDestinationFlight(ship, destination, localFlight) {
    const from = nearestSystem(ship);
    const to = nearestSystem(destination);
    if (from === to) return localFlight ?? this.prepareFlight(ship, planFlight(ship, destination, WORLD_SIZE));
    const gates = systemGates(from, to);
    return buildGateFlight(this.prepareFlight, ship, gates, destination) ?? { route: [] };
  }

  beginDockApproach(id, player, target, client) {
    const planned = this.planDestinationFlight(player, this.dockPosition(target));
    if (!planned.route.length) {
      client?.send("flight:notice", "Не удалось проложить курс к порту.");
      return false;
    }
    this.destinations.delete(id);
    player.attackTarget = "";
    player.landing = "approach";
    player.dockTarget = target;
    this.approaches.set(id, { ...planned, refreshAt: 0 });
    sendFlightRoute(client, planned);
    return true;
  }

  approachDock(id, player, seconds, now, previousPositions, client) {
    const approach = this.approaches.get(id);
    if (!approach) return;
    const dock = this.dockPosition(player.dockTarget);
    const distance = Math.hypot(player.x - dock.x, player.y - dock.y);
    if (distance <= 10) {
      Object.assign(player, dock);
      player.frozenUntil = 0;
      player.landing = "landing";
      this.approaches.delete(id);
      client?.send("flight:route", []);
      this.clock.setTimeout(() => {
        if (player.landing !== "landing" || this.state.players.get(id) !== player) return;
        player.landing = "landed";
        if (this.traders.pilots.has(id)) {
          this.traders.dock(id, performance.now());
          return;
        }
        const pilot = this.pilots.get(player);
        pilot.lastBase = player.dockTarget;
        const loadout = activeLoadouts.get(pilot.characterId);
        const shipId = loadout.shipIds.get(player);
        const action = this.sendInventory(client, () => wearAfterFlight(pilot.characterId, shipId, player.hp < player.maxHp));
        loadout.dockAction = action;
        void action.finally(() => {
          if (loadout.dockAction === action) loadout.dockAction = undefined;
        });
        void saveLastBase(pilot.characterId, pilot.lastBase).catch((error) => {
          console.error("Last base:", error.message);
        });
      }, 1700);
      return;
    }
    if (!approach.jump && (!approach.route.length || now >= approach.refreshAt)) {
      Object.assign(approach, this.prepareFlight(player, planFlight(player, dock, WORLD_SIZE)));
      approach.refreshAt = now + (distance < 100 ? 250 : 700);
      client?.send("flight:route", approach.route);
    }
    const waypoint = approach.route[0];
    if (!waypoint) return;
    const transit = approach.jump && approach.route.length === 1;
    if (transit && !alignForGateTransit(player, waypoint, seconds)) return;
    const fly = approach.fieldFlight ? this.advanceFieldFlight : advanceSafeFlight;
    const arrived = fly(player, waypoint, seconds, WORLD_SIZE);
    if (transit && this.crossJumpGate(id, player, previousPositions, client, approach)) return;
    if (arrived) {
      approach.route.shift();
      sendFlightRoute(client, approach.route.length ? approach : undefined);
    }
  }

  // Collision detection still reads the previous tick's coordinates.
  orbitFrames = [createOrbitFrame(WORLD_SIZE), createOrbitFrame(WORLD_SIZE)];
  orbitIndex = 0;
  updateOrbit(now) {
    const elapsed = now - orbitStartedAt;
    this.state.simulationMs = Math.floor(elapsed);
    this.state.orbitSeconds = Math.floor(elapsed / 1000);
    const frame = this.orbitFrames[this.orbitIndex];
    this.orbitIndex = 1 - this.orbitIndex;
    frame.update(elapsed);
    this.planet = frame.planet;
    this.desertPlanet = frame.desert;
    this.remotePlanets = frame.docks;
    if (this.state.pirate) placePirate(this.state.pirate, this.pirateAngle, this.planet);
  }

  friendly(attackerId, targetId) {
    return this.parties.allies(attackerId, targetId) ||
      sameFaction(this.state.players.get(attackerId)?.faction, this.state.players.get(targetId)?.faction);
  }

  findAttackTarget(attackerId, targetId) {
    if (typeof targetId !== "string" || targetId === attackerId || this.friendly(attackerId, targetId)) return;
    if (targetId.startsWith("npc:noctil:")) {
      const wildId = targetId.slice("npc:noctil:".length);
      const ship = this.state.wildNoctils.get(wildId);
      return ship?.hp && !phased(ship.kind, this.state.simulationMs) ? { ship, alien: true, wildId, effectId: targetId } : undefined;
    }
    if (targetId.startsWith("meteorite:")) {
      const meteoriteId = targetId.slice("meteorite:".length);
      const ship = this.state.meteorites.get(meteoriteId);
      return ship?.hp ? { meteoriteId, ship, effectId: targetId } : undefined;
    }
    if (targetId.startsWith("missile:")) {
      const missileId = targetId.slice("missile:".length);
      const ship = this.state.missiles.get(missileId);
      return ship?.hp && ship.owner !== attackerId && !this.friendly(attackerId, ship.owner) ? { missileId, ship } : undefined;
    }
    if (targetId === "npc:pirate") {
      const ship = this.state.pirate;
      return ship?.hp ? { ship, effectId: targetId } : undefined;
    }
    const ship = this.state.players.get(targetId);
    if (ship?.online && ship.hp && ship.landing !== "landed" && ship.landing !== "landing") return { id: targetId, ship };
  }

  updateAttack(attackerId, player, now) {
    const target = this.findAttackTarget(attackerId, player.attackTarget);
    if (!target) {
      player.attackTarget = "";
      return;
    }

    const canLaunch = target.missileId === undefined && !target.alien &&
      WEAPON_MOUNTS.some(({ field }) => Object.hasOwn(MISSILE_MODELS, player[field]));
    const readyAt = this.laserReadyAt.get(attackerId) ?? WEAPON_MOUNTS.map(() => 0);
    if (canLaunch) {
      const launches = missileSalvos(player, target.ship, readyAt, now, WORLD_SIZE,
        MAX_MISSILES - this.state.missiles.size);
      if (launches.length) sendNearby(this, "missile:launch", { x: player.x, y: player.y });
      for (const launch of launches) {
        const id = String(this.missileSequence++);
        this.state.missiles.set(id, new Missile({
          ...launch, hp: MISSILE_MODEL.missileHp, owner: attackerId,
        }));
        this.missileTargets.set(id, { target, launchedAt: now });
        this.laserReadyAt.set(attackerId, readyAt);
      }
    }
    const hitRadius = target.alien || target.meteoriteId !== undefined ? target.ship.radius : target.missileId !== undefined ? 4 : undefined;
    const shots = fireLasers(player, target.ship, readyAt, now, WORLD_SIZE, hitRadius);
    if (!shots.length) return;

    this.laserReadyAt.set(attackerId, readyAt);
    for (const { damage, slotIndex, cooldown, ...shot } of shots) {
      readyAt[slotIndex] = now + cooldown;
      const destroyed = this.damageShip(target, damage, now, attackerId);
      this.laserShots.push({
        ...shot, shooterId: attackerId, slotIndex, hit: true, destroyed,
        explosion: destroyed && !target.alien && target.missileId === undefined && target.meteoriteId === undefined
          ? { x: target.ship.x, y: target.ship.y } : undefined,
      });
      if (destroyed) {
        player.attackTarget = "";
        break;
      }
    }
  }

  updateMissiles(seconds, now) {
    const impacts = [];
    for (const [id, { target, launchedAt }] of this.missileTargets) {
      const missile = this.state.missiles.get(id);
      const protectedTarget = target.ship.landing === "landing" || target.ship.landing === "landed" ||
        this.friendly(missile.owner, target.id ?? target.ship.owner);
      const result = protectedTarget ? "expired" : advanceMissile(missile, target.ship, (now - launchedAt) / 1000, seconds, WORLD_SIZE);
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
    if (impacts.length) sendNearby(this, "missile:impacts", impacts);
  }

  rechargeShield(ship, seconds, now) {
    if (!ship.hp || ship.shield >= ship.maxShield || now - (this.lastHitAt.get(ship) ?? -Infinity) < SHIELD_RECHARGE_DELAY) return;
    ship.shield = Math.min(ship.maxShield, ship.shield + SHIELD_RECHARGE_RATE * seconds);
  }

  applySolarDamage(ship, id, now, client) {
    if (!STARS.some((star) => Math.hypot(ship.x - star.x, ship.y - star.y) < star.heatRadius) ||
        now < (this.solarDamageAt.get(ship) ?? 0)) return false;
    this.solarDamageAt.set(ship, now + SOLAR_DAMAGE_INTERVAL);
    client?.send("solar:hit");
    if (!this.damageShip({ ship, id }, SOLAR_DAMAGE, now)) return false;
    sendNearby(this, "ship:explosion", { x: ship.x, y: ship.y });
    return true;
  }

  damageShip({ ship, id, missileId, meteoriteId, alien, wildId, effectId }, damage, now, attackerId) {
    if (!ship.hp) return false;
    if (alien) this.noctilBrains.get(ship).healAt = now + 4000;
    if (id && attackerId) {
      if (this.friendly(attackerId, id)) return false;
      this.security.report(this, attackerId, id, now);
      this.raiders.retaliate(id, attackerId, this, now);
    }

    const hasShield = !alien && missileId === undefined && meteoriteId === undefined;
    const absorbed = hasShield ? Math.min(ship.shield, damage) : 0;
    const hull = Math.min(ship.hp, Math.ceil(damage - absorbed));
    ship.hp -= hull;
    if (hasShield) {
      ship.shield -= absorbed;
      this.lastHitAt.set(ship, now);
    }
    const shooter = attackerId && attackerId !== id && this.clients.getById(attackerId);
    const victim = id && this.clients.getById(id);
    if (shooter || victim) {
      const hit = {
        target: id ?? effectId ?? `missile:${missileId}`,
        x: ship.x, y: ship.y, hull, shield: absorbed,
      };
      if (shooter) this.damageEvents.queue(shooter, hit);
      if (victim) this.damageEvents.queue(victim, { ...hit, incoming: true });
    }
    if (ship.hp) return false;

    const pilot = attackerId && this.clients.getById(attackerId);
    if (pilot) {
      const kind = alien ? (ship.kind === CRYONITE ? null : ship.kind === NOCTIL_HATCHLING || !ship.kind ? "noctil" : ship.kind)
        : ship.faction === PIRATE_FACTION ? "pirate"
        : (this.traders.pilots.has(id) || this.miners.pilots.has(id) || this.security.pilots.has(id)) ? "civilian" : null;
      if (kind) void this.sendInventory(pilot, () => saveEncounter(pilot.auth.characterId, kind, nearestSystem(ship)));
    }
    if (alien) {
      this.frontier.loot(ship, now, nearestSystem(ship));
      this.state.wildNoctils.delete(wildId);
      if (ship.kind === FROST_HEART) {
        this.wildRespawns.set(wildId, now + FROST.respawnMs);
        this.spawnSpaceLoot(ship.x - 42, ship.y, "iridiumOre", now);
        this.spawnSpaceLoot(ship.x + 42, ship.y, "alloy", now);
      } else if (ship.kind === NOCTIL_MATRIARCH) {
        this.disperseNoctilBrood();
        this.wildRespawns.set(wildId, now + MATRIARCH_RESPAWN_MS);
        this.spawnSpaceLoot(ship.x - 37, ship.y, "iridiumOre", now);
        this.spawnSpaceLoot(ship.x + 37, ship.y, "cobaltOre", now);
      } else if (!this.noctilBrood.delete(wildId)) {
        this.wildRespawns.set(wildId, now + (VARIANTS[ship.kind]?.boss ? 180000 : NOCTIL_RESPAWN_MS));
      }
      if (ship.kind === CRYONITE || ship.kind === FROST_HEART) {
        this.spawnSpaceLoot(ship.x, ship.y, "cobaltOre", now);
      } else if (!VARIANTS[ship.kind]) {
        this.spawnSpaceLoot(ship.x, ship.y, NOCTIL_SLIME, now);
        this.creditCombatQuest(attackerId, ship, "needsNoctils", saveQuestNoctil);
      }
      sendNearby(this, "noctil:death", { id: effectId, x: ship.x, y: ship.y, radius: ship.radius });
      return true;
    }

    if (meteoriteId !== undefined) {
      if (attackerId && Number(meteoriteId) >= METEORITE_COUNT) {
        this.creditCombatQuest(attackerId, ship, "needsFieldAsteroid", saveQuestAsteroid);
        const spawn = FIELD_ASTEROID_SPAWNS[Number(meteoriteId) - METEORITE_COUNT];
        const drops = fieldLoot(ship, spawn.field);
        if (this.frontier.active("vein", spawn.field.id)) drops.push({ x: ship.x + 40, y: ship.y, item: "iridiumOre" });
        const lootIds = drops.map(({ x, y, item }) => this.spawnSpaceLoot(x, y, item, now));
        this.miners.mined(attackerId, meteoriteId, lootIds[0], now);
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
      ship.frozenUntil = 0;
      ship.landing = "";
      ship.dockTarget = "";
      ship.attackTarget = "";
      if (this.traders.pilots.has(id)) {
        this.recentGateExits.delete(ship);
        this.clock.setTimeout(() => this.traders.respawn(id, this, performance.now()), RESPAWN_MS);
      } else if (this.raiders.pilots.has(id)) {
        this.laserReadyAt.delete(id);
        this.recentGateExits.delete(ship);
        this.clock.setTimeout(() => this.raiders.respawn(id, this, performance.now()), RESPAWN_MS);
      } else if (this.security.pilots.has(id)) {
        this.laserReadyAt.delete(id);
        this.clock.setTimeout(() => this.security.respawn(id, this), RESPAWN_MS);
      } else if (this.miners.pilots.has(id)) {
        this.laserReadyAt.delete(id);
        this.clock.setTimeout(() => this.miners.respawn(id, performance.now()), RESPAWN_MS);
      } else {
        this.security.warrants.delete(id);
        this.respawnPilot(id, ship);
      }
      return true;
    }
    this.clock.setTimeout(() => {
      ship.hp = ship.maxHp;
      ship.shield = ship.maxShield;
    }, RESPAWN_MS);
    return true;
  }

  creditCombatQuest(attackerId, target, objective, save) {
    if (!attackerId) return;
    const credited = new Set();
    for (const id of new Set([attackerId, ...this.parties.teammates(attackerId)])) {
      const client = this.clients.getById(id);
      if (!client) continue;
      const { characterId } = client.auth;
      if (credited.has(characterId) || !activeLoadouts.get(characterId)?.[objective]) continue;
      if (id !== attackerId) {
        const player = this.state.players.get(id);
        if (!player?.online || !player.hp || player.landing ||
            Math.hypot(player.x - target.x, player.y - target.y) > 900) continue;
      }
      credited.add(characterId);
      void this.sendInventory(client, () => save(characterId));
    }
  }

  respawnPilot(id, ship) {
    void this.persistPlayerPosition(ship);
    const pilot = this.pilots.get(ship);
    const { characterId } = pilot;
    const shipId = activeLoadouts.get(characterId).shipIds.get(ship);
    const clearCargo = async () => {
      await pilot.pickup?.catch(() => {});
      try {
        const inventory = await loseCargoOnDeath(characterId, shipId);
        updateLoadout(characterId, inventory);
        const client = this.clients.getById(id);
        if (client) this.publishInventory(client, inventory);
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

  static async onAuth(_token, options, context) {
    const nickname = typeof options.nickname === "string" ? options.nickname.trim() : "";
    if (!nickname || nickname.length > 24) {
      throw new ServerError(ErrorCode.AUTH_FAILED, "Nickname must be 1–24 characters.");
    }
    const pilot = options.mode ? await authenticate(pool, nickname, options, context) : await resolvePilot(options.inventoryToken, options.transferCode, nickname, activeLoadouts);
    return { ...await loadCharacter(pilot.characterId, nickname), ...pilot, damageBatches: options.damageBatches === true };
  }

  async onJoin(client, _options, auth) {
    if (!auth.account) await verifySeat(auth);
    const { nickname, characterId, shipModel, lastBase, flightPosition } = auth;
    const dockTarget = isStationDock(lastBase) || lastBase === "arid" || this.remotePlanets.has(lastBase) ? lastBase : "planet";
    const hp = hullHp(shipModel);
    const inFlight = flightPosition && [flightPosition.x, flightPosition.y, flightPosition.heading].every(Number.isFinite);
    const spawn = inFlight ? flightPosition : { ...this.dockPosition(dockTarget), heading: 0 };
    const player = new Player({
      nickname, registered: Boolean(auth.account), faction: auth.faction, ...spawn, online: true, attackTarget: "", landing: inFlight ? "" : "landed", dockTarget: inFlight ? "" : dockTarget,
      hp, maxHp: hp, shield: 0, maxShield: 0, model: shipModel ?? "",
    });
    this.pilots.set(player, { characterId, piratePassUntil: auth.piratePassUntil, lastBase: dockTarget });
    if (!activeLoadouts.has(characterId)) {
      activeLoadouts.set(characterId, { revision: -1, players: new Set(), shipIds: new WeakMap() });
    }
    activeLoadouts.get(characterId).players.add(player);
    updateLoadout(characterId, auth);
    player.shield = player.maxShield;
    this.state.players.set(client.sessionId, player);
    this.state.roster.set(client.sessionId, nickname);
    this.state.rosterFactions.set(client.sessionId, player.faction);
    updateView(this, client);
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
    this.state.roster.delete(client.sessionId);
    this.state.rosterFactions.delete(client.sessionId);
    this.destinations.delete(client.sessionId);
    this.approaches.delete(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    if (player) {
      void this.persistPlayerPosition(player);
      player.online = false;
      resetHullRepair(player);
      player.attackTarget = "";
      if (player.landing === "approach") {
        player.landing = "";
        player.dockTarget = "";
      }
    }
    const party = this.parties.members.get(client.sessionId);
    if (party) this.parties.publish(party);
    this.allowReconnection(client, 120);
  }

  onReconnect(client) {
    const player = this.state.players.get(client.sessionId);
    if (player) {
      player.online = true;
      this.state.roster.set(client.sessionId, player.nickname);
      this.state.rosterFactions.set(client.sessionId, player.faction);
      updateView(this, client);
    }
    const party = this.parties.members.get(client.sessionId);
    if (party) this.parties.publish(party);
  }

  async onLeave(client) {
    this.state.roster.delete(client.sessionId);
    this.state.rosterFactions.delete(client.sessionId);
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
    this.parties.disconnect(client.sessionId);
    this.state.players.delete(client.sessionId);
    await saved;
  }
}

const server = defineServer({
  express(app) {
    app.get("/healthz", async (_req, res) => {
      try {
        await pool.query("SELECT 1");
        res.sendStatus(200);
      } catch {
        res.sendStatus(503);
      }
    });
  },
  transport: new WebSocketTransport(),
  rooms: { world: defineRoom(WorldRoom) },
});

await initializeInventoryStore();
await initializePorts(pool);
await initializeTransfers();
await initializeAccounts(pool);
await server.listen(Number(process.env.PORT ?? 2567), process.env.MMO_HOST);
