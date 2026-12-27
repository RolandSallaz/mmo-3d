import { setupFrontier, drawShell } from "./frontier.js";
import { VARIANTS, phased } from "../shared/frontier.js";
import { cryoniteSites, CRYONITE, ICE, FROST, FROST_HEART } from "../shared/cryonite.js";
import { drawFrostStrike, drawFrozenHull, drawIceBolt, drawIceBurst, drawIceWindup } from "./ice-effects.js";
import { setupPirateCall } from "./pirate-call.js";
import { LINK_RANGE, OUTPOSTS, outpostReward } from "../shared/outposts.js";
import { drawOutpost, setupOutposts } from "./outposts.js";
import { FACTIONS, sameFaction, rivalFaction } from "../shared/factions.js";
import { bindNetwork } from "./port-network.js";
import { joinAccount, showAccount, accountError, setupAccountFlight } from "./accounts.js";
import { showReconnect, hideReconnect, reconnectFailed } from "./reconnect.js";
import { monitorConnection } from "./network-stats.js";
import { paintResource } from "./resource-sprites.js";
import { drawAnomalySignal } from "./anomaly-effect.js";
import { ITEMS, NOCTIL_LOOT_RADIUS, NOCTIL_SLIME, NOCTIL_NAME, repairDroidDeployed } from "../shared/inventory.js";
import { NOCTIL_HATCHLING, NOCTIL_MATRIARCH, NOCTIL_VARIANTS } from "../shared/noctils.js";
import { drawMapBackground } from "./map-background.js";
import { drawCryoniteMarker, drawGalaxyMap, setupMapWindow } from "./minimap-window.js";
import { createLiveSpace } from "./live-space.js";
import { createStarLayers } from "./starfield.js";
import { createSpaceBackdrop } from "./space-backdrop.js";
import { PLANET_FILL } from "./space-textures.js";
import lumenaBackdrop from "./lumena-backdrop.webp";
import nivalBackdrop from "./nival-backdrop.webp";
import saffronBackdrop from "./saffron-backdrop.webp";
import { setupChat } from "./chat.js";
import { PARTY_COLOR, PARTY_RALLY, setupParty } from "./party.js";
import { Client, CloseCode } from "@colyseus/sdk";
import { LASER_MODELS, MISSILE_MODEL, MISSILE_MODELS, SHIELD_MODELS, WEAPON_MODELS, WEAPON_MOUNTS } from "../shared/equipment.js";
import { createNicknameCache } from "./nickname-cache.js";
import { drawShieldShell } from "./shield-effect.js";
import {
  PATROL_HULL, SHIP_SPRITE_SIZE as SHIP_SIZE, laserAim, projectShipPoint,
} from "../shared/ship-geometry.js";
import { drawLaserShots, receiveLaserShots } from "./laser-effect.js";
import { setBattleDetail, drawRepairBeams } from "./battle-detail.js";
import { addImpact, drawMissiles, syncMissiles } from "./missile-effect.js";
import { interpolateMotion, MOTION_BUFFER_MS, sampleMotion } from "./motion.js";
import { advanceRepairDroidFlight, resetRepairDroidFlight } from "./repair-droid-flight.js";
import { drawMeteoriteBreakups, drawMeteoriteWake } from "./meteorite-effect.js";
import { setupInventory } from "./inventory.js";
import { drawPilotProfile, preloadShipProfile } from "./ship-profile.js";
import { setupPlanetMarket } from "./planet-market.js";
import { setupQuests } from "./quests.js";
import { addDamageNumber, drawDamageNumbers } from "./damage-numbers.js";
import { createGameAudio } from "./game-audio.js";
import { setupGraphicsSettings, setupSettings } from "./settings.js";
import { createGraphics } from "./graphics.js";
import { createEngineTrails } from "./engine-trails.js";
import { advanceFlight, estimateRouteSeconds, FLIGHT_TICK_MS } from "../shared/flight.js";
import { estimateMovingArrival, planFlight } from "../shared/solar-navigation.js";
import { DELIVERY_PORTS } from "../shared/delivery-contracts.js";
import {
  DESERT_ORBIT_RADIUS, DESERT_PLANET_RADIUS, FREIGHT_STATION_RADIUS,
  JUMP_GATE_APERTURE_RADIUS, JUMP_GATE_RADIUS, PLANET_ORBIT_RADIUS, PLANET_RADIUS, SUN_HEAT_RADIUS, SUN_RADIUS, WORLD_SIZE,
  closestSystem, createOrbitFrame, isStationDock, jumpGates, miningSystems, PIRATE_FACTION, PIRATE_STATION_ID,
  pirateStationPosition, pirateSystem, planetPosition,
  remotePlanets, sunPosition, systemRoute, travelSystems,
} from "../shared/world.js";
import { circleVisible, holdModelRegion, segmentVisible } from "./camera.js";
import { SUN_GLOW_SCALE, createSunRenderer } from "./sun.js";
import planetUrl from "./spawn-planet.webp";
import freightStationUrl from "./lumena-freight-station.webp";
import pirateStationUrl from "./pirate-station.webp";
import { ATMOSPHERE_SCALE, RING_SCALE, ringAxes, createPlanetRenderer } from "./planet.js";
import { createNoctilBurst, drawNoctilBursts } from "./noctil-death.js";
import { drawLootPickup, LOOT_PICKUP_MS } from "./loot-pickup.js";

const HOSTILE_NAME_COLOR = "#ff505f";
const MATRIARCH_COLOR = "#ff7569";
const NOCTIL_HATCH_MS = 620;
const GATE_TILT = Math.PI / 3;
const JUMP_TRANSITION_MS = 520;
const PORTAL_VIEW_SIZE = 144;
const portalViews = new Map();

const menu = document.querySelector("#menu");
const nicknameInput = document.querySelector("#nickname");
const button = document.querySelector("#join");
const status = document.querySelector("#status");
const world = document.querySelector("#world");
const inventoryDialog = document.querySelector("#inventory");
const MODAL_FRAME_MS = 1000 / 30;
const recovery = document.querySelector("#pilot-recovery");
const landingTransition = document.querySelector("#landing-transition");
const planetSurface = document.querySelector("#planet-surface");
const planetTitle = document.querySelector("#planet-title");
const remotePlanetNames = new Map(remotePlanets(WORLD_SIZE, 0).map(({ id, label }) => [id, label]));
const launchButton = document.querySelector("#dock-launch");
const stationDock = document.querySelector("#station-dock");
const objectTooltip = document.querySelector("#object-tooltip");
const objectName = document.querySelector("#object-name");
const objectHealth = document.querySelector("#object-health");
const targetStatus = document.querySelector("#target-status");
const flightEta = document.querySelector("#flight-eta");
const lootNotice = document.querySelector("#loot-notice");
const fullscreenButton = document.querySelector("#fullscreen");
const combatHud = document.querySelector("#combat-hud");
const combatFire = document.querySelector("#combat-fire");
const combatNext = document.querySelector("#combat-next");
const combatClear = document.querySelector("#combat-clear");
const combatFireLabel = document.querySelector("#combat-fire-label");
const combatTarget = document.querySelector("#combat-target");
const combatState = document.querySelector("#combat-state");
const combatVitals = document.querySelector("#combat-vitals");
const combatHull = document.querySelector("#combat-hull");
const combatShield = document.querySelector("#combat-shield");
const combatDistance = document.querySelector("#combat-distance");
const landscapePrompt = document.querySelector("#landscape-prompt");
const landscapeFullscreen = document.querySelector("#landscape-fullscreen");
const mobileInput = matchMedia("(pointer: coarse)");
const mobilePortrait = matchMedia("(pointer: coarse) and (orientation: portrait)");
const settingsDialog = document.querySelector("#settings");
const displayControls = document.querySelector("#display-controls");
const gameAudio = createGameAudio();
const graphics = createGraphics();
const frameMetrics = document.querySelector("#frame-metrics");
const modelMetrics = document.querySelector("#model-metrics");
const engineTrails = createEngineTrails();
setupGraphicsSettings(settingsDialog, graphics, () => {
  for (const map of maps) map.cache.lastDraw = -Infinity;
  if (!world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
});
document.addEventListener("visibilitychange", graphics.reset);
setupSettings(settingsDialog, document.querySelector("#settings-open"), gameAudio, () => {
  stopSteering();
  clearHover();
});
const SHIP_HIT_RADIUS = 32;

async function toggleFullscreen() {
  if (document.fullscreenElement) {
    await document.exitFullscreen();
    return;
  }

  await document.documentElement.requestFullscreen();
  if (mobileInput.matches && document.fullscreenElement && screen.orientation?.lock) {
    try {
      await screen.orientation.lock("landscape");
    } catch {
      // The rotate prompt remains available when the browser cannot lock orientation.
    }
  }
}

const controlsHome = displayControls.parentElement;
const inventoryHeader = inventoryDialog.querySelector(".inventory-header");
new MutationObserver(() => {
  (inventoryDialog.open ? inventoryHeader : controlsHome).append(displayControls);
}).observe(inventoryDialog, { attributes: true, attributeFilter: ["open"] });

if (document.fullscreenEnabled) {
  fullscreenButton.hidden = false;
  const requestFullscreenChange = () => toggleFullscreen().catch(console.warn);
  fullscreenButton.addEventListener("click", requestFullscreenChange);
  landscapeFullscreen.hidden = false;
  landscapeFullscreen.addEventListener("click", requestFullscreenChange);
  document.addEventListener("keydown", (event) => {
    if (!settingsDialog.open && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey && event.code === "KeyF" &&
        !event.target.closest?.("input, textarea, select, [contenteditable]")) requestFullscreenChange();
  });
  document.addEventListener("fullscreenchange", () => {
    const fullscreen = Boolean(document.fullscreenElement);
    const label = fullscreen ? "Выйти из полноэкранного режима" : "На весь экран";
    fullscreenButton.setAttribute("aria-label", label);
    fullscreenButton.title = label + " (F)";
    landscapeFullscreen.hidden = fullscreen;
    if (!fullscreen && mobileInput.matches) screen.orientation?.unlock?.();
  });
}
const context = world.getContext("2d", { alpha: false });
const labelCanvas = document.querySelector("#world-labels");
const labelContext = labelCanvas.getContext("2d");
let labels = context;
let labelScale = 1;
const nicknames = createNicknameCache();

// Only use a separate transparent surface when the scene is undersampled.
function prepareLabels(width, height, deviceRatio) {
  const density = Math.min(2, devicePixelRatio);
  const separate = deviceRatio < density - .01;
  if (labelCanvas.hidden === separate) {
    labelCanvas.hidden = !separate;
    if (!separate) labelCanvas.width = labelCanvas.height = 1;
  }
  labels = separate ? labelContext : context;
  labelScale = (separate ? density : deviceRatio) * cameraZoom;
  if (separate) {
    const w = Math.round(width * density), h = Math.round(height * density);
    if (labelCanvas.width !== w || labelCanvas.height !== h) {
      labelCanvas.width = w;
      labelCanvas.height = h;
    }
    labels.resetTransform();
    labels.clearRect(0, 0, w, h);
    const scale = density * cameraZoom;
    labels.setTransform(scale, 0, 0, scale, 0, 0);
  }
  labels.font = "13px system-ui";
  labels.textAlign = "center";
}
const minimap = createMap("#map-hud", "#minimap", "#minimap-open", { initiallyOpen: !mobileInput.matches });
const worldMap = createMap("#world-map-hud", "#world-map", "#world-map-open",
  { initiallyOpen: false, range: 36000, maxWidth: 760, startQuestTravel });
const maps = [minimap, worldMap];
const planet = new Image();
planet.addEventListener("load", () => {
  if (!world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
});
planet.src = planetUrl;
const freightStationImage = new Image();
freightStationImage.src = freightStationUrl;
const pirateStationImage = new Image();
pirateStationImage.addEventListener("load", () => {
  if (!world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
});
pirateStationImage.src = pirateStationUrl;
const liveSpace = createLiveSpace();
const liveSpaceToggle = document.querySelector("#settings-space");
setupAccountFlight(liveSpaceToggle);
let starLayers;
const illustratedSystems = { nival: nivalBackdrop, saffron: saffronBackdrop };
const initialGates = jumpGates(WORLD_SIZE);
const drawSpaceBackdrop = createSpaceBackdrop({
  regions: [
    { ...planetPosition(WORLD_SIZE, 0), url: lumenaBackdrop },
    ...Object.entries(illustratedSystems).map(([id, url]) => {
      const { x, y } = initialGates.find(({ from }) => from === id);
      return { x, y, url };
    }),
    { ...pirateSystem(WORLD_SIZE), empty: true },
  ],
  onReady: () => {
    if (!world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
  },
});
let activeRoom;
let frame = 0;
let renderPlanet;
let renderDesertPlanet;
let renderShipModels;

const WEBGL_LOST = "3D-рендеринг остановлен. Ожидаем восстановления WebGL.";

async function prepareWorldRenderers() {
  if (renderShipModels) return true;
  const { createShipRenderer } = await import("./ship-model.js");
  renderShipModels = await createShipRenderer(SHIP_SIZE, {
    includeWorldModels: true,
    onReady: () => {
      if (!world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
    },
    onContextLost: () => {
      if (activeRoom) status.textContent = WEBGL_LOST;
    },
    onContextRestored: () => {
      if (status.textContent === WEBGL_LOST) status.textContent = "";
    },
  });
  if (!renderShipModels) return false;
  starLayers = createStarLayers(context);
  // Link the shared backdrop programs while the connection is opening.
  if (window.requestIdleCallback) window.requestIdleCallback(liveSpace.hasSky, { timeout: 900 });
  else setTimeout(liveSpace.hasSky, 0);
  createPlanetRenderer().then((renderer) => {
    renderPlanet = renderer;
    if (renderer && !world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
  }).catch(console.warn);
  return true;
}
const visiblePlayers = new Map();
let localSprite;
let worldSize;
let topology;
let topologySize;
let orbitSeconds = 0;
let orbitSampleAt = 0;
let serverClockOffset;
let previousFrame;
let renderSun;
let renderGate;
const remotePlanetInputs = new Map();
// Signed rotation periods in milliseconds, independent of orbital motion.
const spinPeriods = {
  "planet:nival:0": 72000, "planet:nival:1": -104000,
  "planet:saffron:0": -63000, "planet:saffron:1": 128000,
};
let jumpTransition;

function orbitTime(time) {
  return serverClockOffset === undefined
    ? orbitSeconds * 1000 + Math.max(0, time - orbitSampleAt)
    : Math.max(0, time - serverClockOffset - MOTION_BUFFER_MS);
}

function currentPlanet(time) {
  return planetPosition(worldSize, orbitTime(time));
}
const chat = setupChat();
const party = setupParty(() => {
  const time = performance.now();
  for (const map of maps) {
    map.cache.lastDraw = -Infinity;
    if (world.hidden && localSprite) drawMap(map, 0, 0, celestialTargets(time), 0, time);
  }
  if (!world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
}, (id) => worldMap.window.showPlanet(id));
document.querySelector("#inventory-party").addEventListener("click", () => {
  inventoryDialog.close();
  party.open();
});
const market = setupPlanetMarket(
  () => activeRoom?.send("inventory:get"),
  (order) => activeRoom?.send("market:trade", order),
  item => activeRoom?.send("market:history", { item }),
);
const quests = setupQuests(
  (type, message) => activeRoom?.send(type, message),
  (item, button) => inventoryPanel.inspectItem(item, button),
  {
    showTarget(target) {
      inventoryDialog.close();
      worldMap.window.showPlanet(target.id, target);
    },
    targetChanged(target) {
      worldMap.window.updateQuestTarget(target);
      for (const map of maps) map.redraw();
    },
    showNotice: showFlightNotice,
  },
);
const pirateCall = setupPirateCall(document.querySelector("#pirate-call"),
  (...args) => activeRoom?.send(...args), showFlightNotice);
const outposts = setupOutposts(() => localSprite, (...args) => activeRoom?.send(...args),
  site => startTravel(site.id, site.name, site.sector));
const mapOutpost = document.querySelector("#map-outpost");
mapOutpost.onclick = () => openOutpost(mapOutpost.dataset.id);

function openOutpost(id) {
  if (!worldMap.window.hidden) worldMap.window.toggle();
  outposts.open(OUTPOSTS.get(id));
}

const frontier = setupFrontier(() => selectionId, () => localSprite, stopSteering);
const inventoryPanel = setupInventory(() => {
  stopSteering();
  clearHover();
}, (snapshot) => {
  frontier.update(snapshot);
  market.update(snapshot);
  quests.update(snapshot);
  outposts.update(snapshot);
  pirateCall.update(snapshot);
}, (message) => {
  market.showError(message);
  quests.showError(message);
}, () => quests.openJournal());
for (const button of document.querySelectorAll(".port-services-open")) {
  button.addEventListener("click", inventoryPanel.reopenServices);
}
let flightRoute = [];
let galaxyDestination;
let pendingTravelTarget;
let lastEtaAt = -Infinity;
let lastEtaRoute;
let lastEtaDockTarget;
let solarHitAt = -Infinity;
const damageNumbers = [];
const laserEffects = [];
const missileSprites = new Map();
const meteoriteSprites = new Map();
const meteoriteImpacts = [];
const missileImpacts = [];
let pirateShip;
const wildNoctils = new Map();
const previewHeart = import.meta.env.DEV && new URLSearchParams(location.search).get("preview") === FROST_HEART;
const previewCryonite = import.meta.env.DEV && new URLSearchParams(location.search).get("preview") === "cryonite";
let spaceLoot;
const lootPickups = new Map();
let lootNoticeTimer;

function showFlightNotice(message) {
  lootNotice.textContent = message;
  lootNotice.hidden = false;
  clearTimeout(lootNoticeTimer);
  lootNoticeTimer = setTimeout(() => { lootNotice.hidden = true; }, 3000);
}
const slimeCharges = new Map();
const slimeImpacts = [];
const noctilBursts = [];
let hoverPointer;
let selectionId;
let cameraZoom = 1;
let targetCameraZoom = 1;

new ResizeObserver(() => {
  if (!world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
}).observe(world);

function shipAt(x, y) {
  let nearest = SHIP_HIT_RADIUS;
  let target;
  for (const sprite of [pirateShip, ...visiblePlayers.values()]) {
    if (!sprite?.hp) continue;
    const distance = Math.hypot(sprite.x - x, sprite.y - y);
    if (distance < nearest) {
      nearest = distance;
      target = sprite;
    }
  }
  for (const missile of missileSprites.values()) {
    const distance = Math.hypot(missile.x - x, missile.y - y);
    if (distance < Math.min(nearest, 10)) {
      nearest = distance;
      target = missile;
    }
  }
  return target;
}

function worldTopology() {
  if (topology && topologySize === worldSize) return topology;
  const gates = jumpGates(worldSize).map((gate) => ({
    ...gate, radius: JUMP_GATE_RADIUS, description: "Пролетите сквозь проём или нажмите ЛКМ",
  }));
  const systems = travelSystems(worldSize);
  const orbits = createOrbitFrame(worldSize);
  Object.assign(orbits.planet, { id: "planet", radius: PLANET_RADIUS, label: "Люмена" });
  Object.assign(orbits.sun, { id: "sun", radius: SUN_RADIUS, label: "Веспар", description: "Опасная зона · тепловой урон" });
  Object.assign(orbits.freight, { id: "freight-station", radius: FREIGHT_STATION_RADIUS, label: "Грузовая станция Люмены" });
  Object.assign(orbits.desert, { id: "arid", radius: DESERT_PLANET_RADIUS, label: "Арид" });
  for (const body of orbits.bodies) if (body.system) body.description = "Космопорт · Нажмите для посадки";
  const pirateStation = { ...pirateStationPosition(worldSize), description: "Пиратская станция · Нажмите для стыковки" };
  topology = {
    gates, orbits, pirateStation,
    targets: [orbits.planet, orbits.sun, orbits.freight, orbits.desert,
      ...gates, ...orbits.bodies, ...orbits.stations, pirateStation],
    stations: [orbits.freight, ...orbits.stations, pirateStation],
    gateById: new Map(gates.map((gate) => [gate.id, gate])),
    systems,
    stars: systems.filter((system) => system.heatRadius),
    iceSites: new Map(cryoniteSites(miningSystems(worldSize)).map(site => [site.id, site])),
    zones: systems.filter(system => system.fieldId).map((system) => ({ ...system, id: system.fieldId })),
  };
  topologySize = worldSize;
  return topology;
}

function celestialTargets(time) {
  const { orbits, targets } = worldTopology();
  orbits.update(orbitTime(time));
  return targets;
}

function syncMeteorites(state, time) {
  for (const sprite of meteoriteSprites.values()) {
    if (!state.has(sprite.key) && sprite.removeAt === undefined) meteoriteSprites.delete(sprite.key);
  }
  for (const [id, rock] of state) {
    let sprite = meteoriteSprites.get(id);
    if (sprite && sprite.removeAt === undefined && !rock.vx && !rock.vy && !sprite.vx && !sprite.vy &&
        sprite.targetX === rock.x && sprite.targetY === rock.y && sprite.radius === rock.radius &&
        sprite.hp === rock.hp && sprite.maxHp === rock.maxHp) continue;
    if (!sprite || sprite.removeAt !== undefined || (sprite.targetX - rock.x) ** 2 + (sprite.targetY - rock.y) ** 2 > 100 ** 2) {
      sprite = {
        id: `meteorite:${id}`, key: id, x: rock.x, y: rock.y, meteorite: true,
        nickname: "Метеорит",
      };
      meteoriteSprites.set(id, sprite);
    }
    if (rock.vx || rock.vy) sampleMotion(sprite, rock, time);
    else {
      sprite.x = sprite.targetX = rock.x;
      sprite.y = sprite.targetY = rock.y;
    }
    sprite.radius = rock.radius;
    sprite.hp = rock.hp;
    sprite.maxHp = rock.maxHp;
    sprite.vx = rock.vx;
    sprite.vy = rock.vy;
  }
}

function syncSlimeCharges(state, time) {
  for (const [id, sprite] of slimeCharges) {
    if (!state.has(id)) sprite.removeAt ??= time;
  }
  for (const [id, charge] of state) {
    let sprite = slimeCharges.get(id);
    if (!sprite) {
      const { originX, originY, launchedAt, heading } = charge;
      sprite = { launchedAt: launchedAt ?? time, ice: charge.ice };
      sampleMotion(sprite, { x: originX ?? charge.x, y: originY ?? charge.y, heading }, sprite.launchedAt);
      slimeCharges.set(id, sprite);
    }
    if (sprite.removeAt === undefined) sampleMotion(sprite, charge, time);
  }
}

function targetAt(x, y, bodies) {
  const ship = shipAt(x, y) ?? [...meteoriteSprites.values()].find((rock) =>
    rock.hp && Math.hypot(x - rock.x, y - rock.y) <= rock.radius);
  if (ship) return shipTarget(ship);
  for (const alien of wildNoctils.values()) {
    if (alien?.hp && Math.hypot(x - alien.x, y - alien.y) <= alien.radius) return shipTarget(alien);
  }
  for (const [id, loot] of spaceLoot ?? []) {
    if (Math.hypot(x - loot.x, y - loot.y) <= NOCTIL_LOOT_RADIUS) return spaceLootTarget(id, loot);
  }
  for (const site of OUTPOSTS.values()) {
    if (Math.hypot(x - site.x, y - site.y) <= site.radius) return site;
  }
  return bodies.find((body) => {
    const dx = x - body.x;
    const dy = y - body.y;
    if (body.exitX === undefined) return Math.hypot(dx, dy) <= body.radius;
    const depth = dx * body.exitX + dy * body.exitY;
    const lateral = dy * body.exitX - dx * body.exitY;
    return Math.hypot(depth / Math.cos(GATE_TILT), lateral) <= body.radius;
  });
}

function spaceLootTarget(id, { x, y, item, anomalyUntil }) {
  const name = ITEMS[item].name;
  const label = anomalyUntil
    ? `${name} · Аномалия · ${Math.max(0, Math.ceil((anomalyUntil - orbitTime(performance.now())) / 1000))} с`
    : name;
  return { id: `loot:${id}`, lootId: id, x, y, radius: NOCTIL_LOOT_RADIUS, label };
}

function shipTarget(ship) {
  return {
    id: ship.id, x: ship.x, y: ship.y, ship,
    radius: ship.meteorite || ship.alien ? ship.radius : ship.missile ? 10 : SHIP_HIT_RADIUS,
    label: ship.hoverLabel ?? ship.nickname,
  };
}

function selectedTarget(bodies) {
  if (!selectionId) return;
  if (OUTPOSTS.has(selectionId)) return OUTPOSTS.get(selectionId);
  if (worldTopology().iceSites.has(selectionId)) return worldTopology().iceSites.get(selectionId);
  if (selectionId.startsWith("loot:")) {
    const id = selectionId.slice("loot:".length);
    const loot = spaceLoot?.get(id);
    return loot && spaceLootTarget(id, loot);
  }
  const body = bodies.find(({ id }) => id === selectionId);
  if (body) return body;
  const zone = frontierTargets().find(({ id }) => id === selectionId);
  if (zone) return zone;
  const selected = combatEntity(selectionId);
  if (selected?.hp) return shipTarget(selected);
}

function combatEntity(id) {
  return id?.startsWith("npc:noctil:") ? wildNoctils.get(id)
    : id === "npc:pirate" ? pirateShip
    : id?.startsWith("missile:") ? missileSprites.get(id.slice(8))
    : id?.startsWith("meteorite:") ? meteoriteSprites.get(id.slice("meteorite:".length))
    : visiblePlayers.get(id);
}

function friendlyContact(id) {
  return party.isAlly(id) || visiblePlayers.get(id)?.friendly;
}

function isCombatTarget(target) {
  return Boolean(target?.ship && !target.ship.local && target.ship.owner !== activeRoom?.sessionId &&
    !friendlyContact(target.id) && !friendlyContact(target.ship.owner));
}

function showDockPhase(phase, destination) {
  const landed = phase === "landed";
  const landing = phase === "landing";
  const launching = phase === "launching";
  const atStation = isStationDock(destination);
  const atPirateStation = destination === PIRATE_STATION_ID;
  const stationName = atPirateStation ? pirateStationPosition(worldSize).label : atStation ? DELIVERY_PORTS[destination]?.name : undefined;
  const atArid = destination === "arid";
  const remoteName = remotePlanetNames.get(destination);
  const planetName = remoteName ?? (atArid ? "Арид" : "Люмена");
  const panel = atStation ? stationDock : planetSurface;
  const opening = landed && panel.hidden;
  const leavingDock = !landed && (!planetSurface.hidden || !stationDock.hidden);
  landingTransition.classList.toggle("station-approach", atStation);
  landingTransition.classList.toggle("pirate-dock", atPirateStation);
  stationDock.classList.toggle("pirate-dock", atPirateStation);
  landingTransition.classList.toggle("arid-surface", atArid);
  landingTransition.dataset.remotePlanet = remoteName ? destination : "";
  planetSurface.dataset.remotePlanet = remoteName ? destination : "";
  if (landing && landingTransition.hidden) {
    landingTransition.querySelector("p").textContent =
      atPirateStation ? `Стыковка · ${stationName}`
        : atStation ? "Стыковка с грузовой станцией" : `Вход в атмосферу · ${planetName}`;
  }
  landingTransition.hidden = !landing;
  planetSurface.hidden = !landed || atStation;
  if (landed && !atStation) {
    planetTitle.textContent = planetName;
    planetSurface.classList.toggle("arid-surface", atArid);
  }
  stationDock.hidden = !landed || !atStation;
  if (landed && atStation) stationDock.querySelector("#station-title").textContent = stationName ?? "Грузовая станция Люмены";
  world.hidden = landed;
  world.classList.toggle("landing-zoom", landing);
  minimap.window.setAvailable(!landing && !landed);
  worldMap.window.setAvailable(!landing);
  if (landing || landed || launching) {
    stopSteering();
    clearHover();
    targetStatus.hidden = true;
    flightEta.hidden = true;
    combatHud.hidden = true;
  }
  if (landed) {
    graphics.reset();
    cancelAnimationFrame(frame);
    frame = 0;
    gameAudio.setThrust(false);
  }
  quests.setLocation(landed ? destination : undefined);
  quests.setTrackerAvailable(!landing);
  if (opening) {
    launchButton.disabled = false;
    inventoryPanel.openServices(destination, stationName ?? remoteName);
  }
  if (leavingDock) inventoryPanel.close();
  if (!phase && pendingTravelTarget) {
    const target = pendingTravelTarget;
    pendingTravelTarget = undefined;
    const site = OUTPOSTS.get(target) ?? worldTopology().iceSites.get(target);
    if (site) startTravel(site.id, site.name ?? site.label, site.sector);
    else startQuestTravel(target);
  }
}

function launchFromDock() {
  if (!activeRoom || localSprite?.landing !== "landed" || launchButton.disabled) return false;
  launchButton.disabled = true;
  const { dockTarget } = localSprite;
  if (remotePlanetNames.has(dockTarget)) activeRoom.send("remote-planet:launch", dockTarget);
  else if (isStationDock(dockTarget)) activeRoom.send("station:launch", dockTarget);
  else activeRoom.send(dockTarget === "arid" ? "arid:launch" : "planet:launch");
  return true;
}

launchButton.addEventListener("click", launchFromDock);

function selectTarget(id) {
  if (selectionId === id) return;
  if (selectionId) activeRoom?.send("attack", "");
  selectionId = id;
  if (id) gameAudio.play("select");
  if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
}

function viewOffset(pointer) {
  const bounds = world.getBoundingClientRect();
  return {
    x: (pointer.x - bounds.left - bounds.width / 2) / cameraZoom,
    y: (pointer.y - bounds.top - bounds.height / 2) / cameraZoom,
  };
}

function viewToWorld(pointer) {
  const { x, y } = viewOffset(pointer);
  return { x: localSprite.x + x, y: localSprite.y + y };
}

world.addEventListener("contextmenu", (event) => event.preventDefault());
world.addEventListener("wheel", (event) => {
  if (!activeRoom || !localSprite || world.hidden || localSprite.landing === "landing") return;
  event.preventDefault();
  const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? world.clientHeight : 1;
  zoomCamera(targetCameraZoom * Math.exp(-event.deltaY * units * 0.0014));
}, { passive: false });

document.addEventListener("keydown", (event) => {
  if (!activeRoom || settingsDialog.open || event.defaultPrevented || event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
      event.target.closest?.("input, textarea, select, [contenteditable]")) return;
  if (event.code === "KeyJ") {
    event.preventDefault();
    inventoryPanel.toggleQuests();
    return;
  }
  if (event.code === "KeyM" && !document.querySelector("dialog[open]")) {
    event.preventDefault();
    worldMap.window.toggle();
    return;
  }
  if (world.hidden || !localSprite?.hp || localSprite.landing || document.querySelector("dialog[open]") ||
      mobilePortrait.matches) return;
  if (event.code === "Escape" && (selectionId || localSprite.attackTarget)) {
    event.preventDefault();
    clearCombatTarget();
    return;
  }
  if (event.code === "KeyT") {
    event.preventDefault();
    nextCombatTarget(true);
  } else if (event.code === "Space" && !event.target.closest?.("button")) {
    event.preventDefault();
    toggleCombatFire();
  }
});

function hasCombatWeapon() {
  return WEAPON_MOUNTS.some(({ field }) => Object.hasOwn(WEAPON_MODELS, localSprite[field]));
}

function combatAvailable() {
  return Boolean(activeRoom && localSprite?.hp && !localSprite.landing && !world.hidden && !mobilePortrait.matches);
}

function nextCombatTarget(cycle) {
  if (!combatAvailable()) return;
  const halfWidth = world.clientWidth / (2 * cameraZoom);
  const halfHeight = world.clientHeight / (2 * cameraZoom);
  const candidates = [];
  function consider(ship, priority) {
    if (!ship?.hp || ship.removeAt !== undefined) return;
    const dx = ship.x - localSprite.x;
    const dy = ship.y - localSprite.y;
    if (Math.abs(dx) > halfWidth || Math.abs(dy) > halfHeight) return;
    const target = shipTarget(ship);
    if (isCombatTarget(target)) candidates.push({ target, priority, distance: dx * dx + dy * dy });
  }
  consider(pirateShip, 0);
  for (const player of visiblePlayers.values()) if (player.hostile) consider(player, 0);
  for (const missile of missileSprites.values()) consider(missile, 0);
  for (const alien of wildNoctils.values()) consider(alien, 1);
  for (const rock of meteoriteSprites.values()) consider(rock, 2);
  candidates.sort((a, b) => a.priority - b.priority || a.distance - b.distance);
  if (!candidates.length) {
    showFlightNotice("В кадре нет целей");
    return;
  }
  const current = cycle ? candidates.findIndex(({ target }) => target.id === selectionId) : -1;
  const { target } = candidates[(current + 1) % candidates.length];
  selectTarget(target.id);
  return target;
}

function toggleCombatFire() {
  if (!combatAvailable()) return;
  if (localSprite.attackTarget) {
    activeRoom.send("attack", "");
    return;
  }
  if (!hasCombatWeapon()) {
    showFlightNotice("Нет оружия для стрельбы");
    return;
  }
  const selected = selectedTarget(celestialTargets(performance.now()));
  const target = selected?.ship ? selected : nextCombatTarget(false);
  if (isCombatTarget(target)) activeRoom.send("attack", target.id);
}

function updateCombatHud(selected) {
  const approach = localSprite.landing === "approach" && Boolean(selected) && canNavigate() &&
    !world.hidden && !mobilePortrait.matches;
  combatHud.hidden = !approach && !combatAvailable();
  if (combatHud.hidden) return;
  combatHud.classList.toggle("approaching", approach);
  const firing = Boolean(localSprite.attackTarget);
  const target = selected;
  const ship = target?.ship;
  const ally = ship && (friendlyContact(target.id) || friendlyContact(ship.owner));
  const armed = hasCombatWeapon();
  const state = approach ? "" : firing ? "Автоогонь" : !ship ? "" : ally ? "Союзник" :
    !armed ? "Оружие не установлено" : ship?.hostile ? "Противник" :
    ship?.meteorite ? "Добыча" : "";
  const name = target?.label ?? target?.name ?? "";
  if (combatTarget.textContent !== name) combatTarget.textContent = name;
  if (combatState.textContent !== state) combatState.textContent = state;
  combatHud.classList.toggle("is-firing", firing);
  combatHud.classList.toggle("has-target", Boolean(target));
  combatFire.disabled = !firing && (!armed || Boolean(ship && !isCombatTarget(target)));
  const fireHint = !firing && !armed ? "Оружие не установлено" : "Атака или остановка (Пробел)";
  if (combatFire.title !== fireHint) combatFire.title = fireHint;
  combatClear.disabled = !selectionId && !firing;
  const fireLabel = firing ? "Стоп" : "Огонь";
  if (combatFireLabel.textContent !== fireLabel) combatFireLabel.textContent = fireLabel;
  if (combatFire.getAttribute("aria-pressed") !== String(firing)) {
    combatFire.setAttribute("aria-pressed", String(firing));
  }
  combatDistance.hidden = !target;
  combatVitals.hidden = !ship;
  if (!target) return;
  const distance = `${Math.round(Math.hypot(target.x - localSprite.x, target.y - localSprite.y))} ед.`;
  if (combatDistance.textContent !== distance) combatDistance.textContent = distance;
  if (!ship) return;
  const maxHp = ship.maxHp ?? (ship.missile ? MISSILE_MODEL.missileHp : ship.hp);
  if (combatHull.max !== Math.max(1, maxHp)) combatHull.max = Math.max(1, maxHp);
  if (combatHull.value !== ship.hp) combatHull.value = ship.hp;
  combatShield.hidden = !ship.maxShield;
  if (!combatShield.hidden) {
    if (combatShield.max !== ship.maxShield) combatShield.max = ship.maxShield;
    if (combatShield.value !== ship.shield) combatShield.value = ship.shield;
  }
}

combatFire.addEventListener("click", toggleCombatFire);
combatNext.addEventListener("click", () => nextCombatTarget(true));
function clearCombatTarget() {
  if (selectionId) selectTarget(undefined);
  else if (localSprite?.attackTarget) activeRoom?.send("attack", "");
}
combatClear.addEventListener("click", clearCombatTarget);

const MIN_CAMERA_ZOOM = 0.55;
const MAX_CAMERA_ZOOM = 1.85;

function zoomCamera(zoom) {
  targetCameraZoom = Math.max(MIN_CAMERA_ZOOM, Math.min(MAX_CAMERA_ZOOM, zoom));
  if (!frame) frame = requestAnimationFrame(drawWorld);
}

function canNavigate() {
  return activeRoom && localSprite?.hp && (!localSprite.landing || localSprite.landing === "approach");
}

function startQuestTravel(id) {
  const target = quests.mapTarget;
  if (target?.id !== id || !target.canTravel || !activeRoom || !localSprite?.hp) return;
  const { systems } = worldTopology();
  const destination = DELIVERY_PORTS[id]?.system ?? systems.find(({ fieldId }) => fieldId === id)?.id;
  if (destination) startTravel(id, target.name, destination);
}

function startTravel(id, name, destination) {
  if (!activeRoom || !localSprite?.hp) return false;
  const origin = closestSystem(worldTopology().systems, localSprite).id;
  if (origin !== destination && !systemRoute(origin, destination).length) {
    showFlightNotice("Нет маршрута через врата.");
    return false;
  }
  if (localSprite.landing === "landed") {
    if (!launchFromDock()) return false;
    pendingTravelTarget = id;
    showFlightNotice(`Взлёт · ${name}`);
    return true;
  }
  if (!canNavigate()) return false;
  stopSteering();
  const site = OUTPOSTS.get(id);
  if (site) {
    selectTarget(id);
    setDestination(site.x, site.y + 90);
  } else selectNavigationTarget(id);
  if (origin !== destination) galaxyDestination = destination;
  showFlightNotice(`Курс · ${name}`);
  return true;
}

function selectNavigationTarget(id) {
  if (OUTPOSTS.has(id)) return openOutpost(id);
  selectTarget(id);
  const habitat = worldTopology().iceSites.get(id);
  if (habitat) {
    setDestination(habitat.x + (habitat.kind === FROST_HEART ? 280 : 0), habitat.y);
    return;
  }
  if (id === PARTY_RALLY) {
    const point = party.rallyPoint;
    if (point) setDestination(point.x, point.y);
    return;
  }
  if (id.startsWith("gate:")) {
    galaxyDestination = undefined;
    activeRoom.send("gate:approach", id);
    showFlightNotice("Курс к вратам");
    return;
  }
  if (id.startsWith("loot:")) {
    galaxyDestination = undefined;
    activeRoom.send("loot:collect", id.slice("loot:".length));
    return;
  }
  if (id === "planet" || id === "arid" || isStationDock(id)) {
    galaxyDestination = undefined;
    if (isStationDock(id)) activeRoom.send("station:dock", id);
    else activeRoom.send(`${id}:land`);
    return;
  }
  if (remotePlanetNames.has(id)) {
    galaxyDestination = undefined;
    activeRoom.send("remote-planet:land", id);
    return;
  }
  const zone = frontierTargets().find((target) => target.id === id);
  if (zone) setDestination(zone.x, zone.y);
}

function frontierTargets() {
  return worldTopology().zones;
}

function setDestination(x, y, direct = false, steering) {
  galaxyDestination = undefined;
  activeRoom.send("move", {
    x: Math.max(0, Math.min(worldSize, x)),
    y: Math.max(0, Math.min(worldSize, y)),
    direct,
    useGates: !steering,
    steering,
  });
}

let flightPointer;
let steeringTimer;
const touchPointers = new Map();
let pinch;

function pinchDistance() {
  const [first, second] = touchPointers.values();
  return Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
}
const STEERING_HOLD_MS = 300;
const STEERING_DRAG_PX = 6;

function steeringOffset() {
  const offset = viewOffset(flightPointer);
  return Math.hypot(offset.x, offset.y) * cameraZoom < STEERING_DRAG_PX ? { x: 0, y: 0 } : offset;
}

function startSteering() {
  if (!flightPointer || flightPointer.steering || !canNavigate()) return;
  clearTimeout(steeringTimer);
  flightPointer.steering = true;
  steerTowardPointer();
  steeringTimer = setInterval(steerTowardPointer, 65);
  if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
}

function steerTowardPointer() {
  if (!canNavigate() || !flightPointer?.steering) return;

  const offset = steeringOffset();
  const centered = offset.x === 0 && offset.y === 0;
  if (centered && flightPointer.centered) return;
  flightPointer.centered = centered;
  setDestination(localSprite.x + offset.x, localSprite.y + offset.y, flightPointer.direct, offset);
}

function displayedFlightRoute() {
  if (!flightPointer?.steering) return flightRoute;
  const offset = steeringOffset();
  if (offset.x === 0 && offset.y === 0) return [];
  if (flightPointer.constrained) return flightRoute;
  const target = {
    x: Math.max(0, Math.min(worldSize, localSprite.x + offset.x)),
    y: Math.max(0, Math.min(worldSize, localSprite.y + offset.y)),
  };
  return planFlight(localSprite, target, worldSize, flightPointer.direct);
}

function stopSteering() {
  clearInterval(steeringTimer);
  flightPointer = undefined;
}

function syncMobileOrientation() {
  const blocked = mobilePortrait.matches;
  if (blocked && settingsDialog.open) settingsDialog.close();
  landscapePrompt.hidden = !blocked;
  if (blocked) landscapeFullscreen.hidden = !document.fullscreenEnabled ||
    Boolean(document.fullscreenElement || document.querySelector("dialog[open]"));
  document.querySelector("main").inert = blocked;
  for (const dialog of document.querySelectorAll("dialog")) dialog.inert = blocked;
  if (blocked) {
    touchPointers.clear();
    pinch = undefined;
    stopSteering();
    cancelAnimationFrame(frame);
    frame = 0;
  } else if (localSprite && !world.hidden && !frame) {
    frame = requestAnimationFrame(drawWorld);
  }
}
mobilePortrait.addEventListener("change", syncMobileOrientation);
syncMobileOrientation();

world.addEventListener("pointerdown", (event) => {
  if (!canNavigate() || event.button !== 0) return;
  const touch = event.pointerType === "touch";
  if (touch) {
    world.setPointerCapture(event.pointerId);
    touchPointers.set(event.pointerId, event);
    if (touchPointers.size === 2) {
      stopSteering();
      pinch = { distance: Math.max(1, pinchDistance()), zoom: targetCameraZoom };
    }
    if (touchPointers.size > 1 || !event.isPrimary) return;
  } else if (!event.isPrimary || flightPointer) return;
  const point = viewToWorld({ x: event.clientX, y: event.clientY });
  const target = targetAt(point.x, point.y, celestialTargets(performance.now()));
  if (target && !event.shiftKey && !touch) {
    selectNavigationTarget(target.id);
    return;
  }

  flightPointer = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX,
    startY: event.clientY, direct: event.shiftKey, point, targetId: touch ? target?.id : undefined };
  if (!touch) world.setPointerCapture(event.pointerId);
  if (!flightPointer.targetId) steeringTimer = setTimeout(startSteering, STEERING_HOLD_MS);
});

world.addEventListener("pointermove", (event) => {
  if (event.pointerType === "mouse") {
    hoverPointer = { x: event.clientX, y: event.clientY };
    const nearRight = event.clientX + 200 > world.clientWidth;
    const nearBottom = event.clientY + 92 > world.clientHeight;
    objectTooltip.style.left = `${event.clientX + (nearRight ? -14 : 14)}px`;
    objectTooltip.style.top = `${event.clientY + (nearBottom ? -14 : 14)}px`;
    objectTooltip.style.transform = `translate(${nearRight ? "-100%" : "0"}, ${nearBottom ? "-100%" : "0"})`;
    if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
  }

  if (touchPointers.has(event.pointerId)) {
    touchPointers.set(event.pointerId, event);
    if (pinch && touchPointers.size >= 2) {
      zoomCamera(pinch.zoom * pinchDistance() / pinch.distance);
      return;
    }
  }
  if (event.pointerId !== flightPointer?.id) return;
  flightPointer.x = event.clientX;
  flightPointer.y = event.clientY;
  if (Math.hypot(event.clientX - flightPointer.startX, event.clientY - flightPointer.startY) >= STEERING_DRAG_PX) {
    startSteering();
  }
});

for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  world.addEventListener(type, (event) => {
    if (touchPointers.delete(event.pointerId) && pinch) {
      pinch = touchPointers.size >= 2
        ? { distance: Math.max(1, pinchDistance()), zoom: targetCameraZoom } : undefined;
    }
    if (event.pointerId !== flightPointer?.id) return;
    const { steering, direct, point, targetId } = flightPointer;
    stopSteering();
    if (type !== "pointerup" || steering || !canNavigate()) return;
    if (targetId) selectNavigationTarget(targetId);
    else setDestination(point.x, point.y, direct);
  });
}
function clearHover() {
  hoverPointer = undefined;
  objectTooltip.hidden = true;
  if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
}

world.addEventListener("pointerleave", clearHover);
window.addEventListener("blur", () => {
  touchPointers.clear();
  pinch = undefined;
  stopSteering();
  clearHover();
});
for (const type of ["pointerdown", "keydown"]) {
  document.addEventListener(type, (event) => {
    if (event.isTrusted && activeRoom && !world.hidden) gameAudio.unlock();
  }, { capture: true });
}
function createMap(panelSelector, canvasSelector, buttonSelector, options) {
  const panel = document.querySelector(panelSelector);
  const canvas = document.querySelector(canvasSelector);
  const openButton = document.querySelector(buttonSelector);
  const cache = { lastDraw: -Infinity };
  function redraw() {
    cache.lastDraw = -Infinity;
    if (!localSprite) return;
    if (world.hidden) {
      const time = performance.now();
      drawMap(map, 0, 0, celestialTargets(time), 0, time);
    } else if (!frame) {
      frame = requestAnimationFrame(drawWorld);
    }
  }
  const mapWindow = setupMapWindow(panel, canvas, openButton, redraw, options);
  canvas.addEventListener("click", (event) => {
    if (!activeRoom || event.button !== 0 || mapWindow.hidden) return;
    const targetId = mapWindow.selectMarkerAt(event.clientX, event.clientY);
    if (mapWindow.mode === "galaxy") {
      const sector = worldTopology().systems.find(({ id }) => id === targetId);
      if (sector) mapWindow.inspectSystem(sector.id, sector.label);
      return;
    }
    if (OUTPOSTS.has(targetId)) return openOutpost(targetId);
    const habitat = worldTopology().iceSites.get(targetId);
    if (habitat) return startTravel(habitat.id, habitat.label, habitat.sector);
    if (targetId && targetId === mapWindow.questTargetId) return;
    if (!canNavigate() || !cache.bounds) return;
    const inspectedSector = mapWindow.inspectedSystemId;
    const topology = worldTopology();
    const currentSector = closestSystem(topology.systems, localSprite).id;
    if (inspectedSector && inspectedSector !== currentSector && !systemRoute(currentSector, inspectedSector).length) {
      showFlightNotice("Нет маршрута через врата.");
      return;
    }
    const direct = event.shiftKey && !inspectedSector;
    const star = targetId === "sun" || targetId?.startsWith("star:");
    stopSteering();
    if (!direct && targetId && !(inspectedSector && star)) {
      selectNavigationTarget(targetId);
    } else {
      const { left, top, width, height } = canvas.getBoundingClientRect();
      const { left: worldLeft, top: worldTop, range } = cache.bounds;
      setDestination(worldLeft + (event.clientX - left) * range / width,
        worldTop + (event.clientY - top) * range / height, direct);
    }
    const finalSector = topology.gateById.get(targetId)?.to ?? inspectedSector;
    if (!direct && finalSector && currentSector !== finalSector) galaxyDestination = finalSector;
  });
  const map = { canvas, context: canvas.getContext("2d"), window: mapWindow, cache, redraw };
  return map;
}

function drawMap(map, viewWidth, viewHeight, bodies, missileRange, time, route = flightRoute) {
  const { window: mapWindow, canvas, context: mapContext, cache } = map;
  if (mapWindow.hidden) return;
  const galaxy = mapWindow.mode === "galaxy";
  const showContacts = map === minimap;
  if (!galaxy && cache.bounds && cache.zoom === cameraZoom && cache.missileRange === missileRange) {
    const elapsed = time - cache.lastDraw;
    if (elapsed < graphics.preset.mapMs) return;
    // Offset periodic minimap work by one frame when sky and map tick
    // together. Explicit invalidations and target/zoom changes bypass this.
    if (showContacts && elapsed < graphics.preset.mapMs + 12 &&
        Math.abs(time - liveSpace.refreshedAt) < .01 && renderLists.detail.crowded) return;
  }
  const { systems, zones } = worldTopology();
  const currentSystem = closestSystem(systems, localSprite);
  if (galaxy) {
    if (cache.lastDraw !== -Infinity && cache.systemId === currentSystem.id && cache.galaxyDestination === galaxyDestination) return;
  }
  const size = canvas.clientWidth;
  if (!size) return;
  const refreshContacts = cache.lastDraw === -Infinity || time - (cache.contactsAt ?? -Infinity) >= 100;
  if (refreshContacts) cache.contactsAt = time;
  cache.lastDraw = time;
  const pixels = Math.max(1, Math.round(size * Math.min(devicePixelRatio, Math.max(1, graphics.preset.pixelRatio))));
  if (canvas.width !== pixels || canvas.height !== pixels) canvas.width = canvas.height = pixels;
  mapContext.setTransform(pixels / size, 0, 0, pixels / size, 0, 0);
  if (galaxy) {
    cache.bounds = undefined;
    cache.systemId = currentSystem.id;
    cache.galaxyDestination = galaxyDestination;
    mapWindow.setGalaxyView(drawGalaxyMap(mapContext, size, systems, {
      range: mapWindow.zoom, offset: mapWindow.galaxyOffset, currentId: currentSystem.id, destinationId: galaxyDestination,
    }));
    return;
  }
  cache.zoom = cameraZoom;
  cache.missileRange = missileRange;
  if (!showContacts) mapWindow.fitSector(currentSystem.id);
  const range = Math.min(mapWindow.zoom, worldSize);
  const [planet, sun, station, desert, ...extras] = bodies;
  const rally = party.rallyPoint;
  const focusedPlanet = bodies.find(({ id }) => id === mapWindow.focusedPlanet) ??
    zones.find(({ id }) => id === mapWindow.focusedPlanet) ??
    (mapWindow.focusedPlanet === PARTY_RALLY ? rally : undefined);
  const inspected = mapWindow.inspectedSystemId
    ? systems.find(({ id }) => id === mapWindow.inspectedSystemId) : undefined;
  const questTarget = quests.mapTarget?.id;
  const center = inspected ?? (showContacts ? focusedPlanet ?? localSprite
    : focusedPlanet ? closestSystem(systems, focusedPlanet) : currentSystem);
  const left = Math.max(0, Math.min(worldSize - range, center.x - range / 2));
  const top = Math.max(0, Math.min(worldSize - range, center.y - range / 2));
  const scale = size / range;
  cache.bounds = { left, top, range };
  const markers = [];
  const mark = (entity, radius, label = entity.label ?? entity.nickname, caption) => {
    const x = (entity.x - left) * scale;
    const y = (entity.y - top) * scale;
    if (x >= 0 && x < size && y >= 0 && y < size) {
      const tooltip = entity.id === questTarget ? `${label} · Цель задания` : label;
      markers.push({ id: entity.id, x, y, radius: Math.max(7, radius), label: tooltip, hostile: entity.hostile, ...caption });
    }
  };

  mapContext.clearRect(0, 0, size, size);
  drawMapBackground(mapContext, cache, { size, pixels, left, top, range, topology: worldTopology(),
    stars: starLayers, layers: graphics.preset.stars, opacity: showContacts ? .42 : .55, sun, extras });
  mapContext.lineWidth = 1;
  mapContext.strokeStyle = "#8ea8d466";
  mapContext.strokeRect(
    (localSprite.x - viewWidth / 2 - left) * scale,
    (localSprite.y - viewHeight / 2 - top) * scale,
    viewWidth * scale,
    viewHeight * scale,
  );
  mark(sun, SUN_RADIUS * scale, "Веспар · Звезда");
  mapContext.fillStyle = "#ad84da";
  mapContext.beginPath();
  mapContext.arc((planet.x - left) * scale, (planet.y - top) * scale, Math.max(2, planet.radius * scale), 0, Math.PI * 2);
  mapContext.fill();
  mark(planet, planet.radius * scale, "Люмена · Планета");
  mapContext.fillStyle = "#dca379";
  mapContext.beginPath();
  mapContext.arc((desert.x - left) * scale, (desert.y - top) * scale, Math.max(2, desert.radius * scale), 0, Math.PI * 2);
  mapContext.fill();
  mark(desert, desert.radius * scale);
  for (const body of extras) {
    if (body.id === PIRATE_STATION_ID || body.station) {
      const x = (body.x - left) * scale;
      const y = (body.y - top) * scale;
      mapContext.fillStyle = body.color;
      mapContext.fillRect(x - 4, y - 4, 8, 8);
      mark(body, Math.max(8, body.radius * scale), body.station ? body.label : `${body.label} · Пиратская станция`);
      continue;
    }
    if (body.exitId) {
      mark(body, 8);
      continue;
    }
    if (!body.heatRadius) {
      mapContext.fillStyle = body.color;
      mapContext.beginPath();
      mapContext.arc((body.x - left) * scale, (body.y - top) * scale, Math.max(2, body.radius * scale), 0, Math.PI * 2);
      mapContext.fill();
    }
    mark(body, body.radius * scale);
  }
  for (const zone of zones) {
    const x = (zone.x - left) * scale;
    const y = (zone.y - top) * scale;
    const radius = Math.max(6, zone.radius * scale);
    if (x < -radius - 2 || y < -radius - 2 || x > size + radius + 2 || y > size + radius + 2) continue;
    if (questTarget === zone.id) {
      mapContext.save();
      mapContext.strokeStyle = "#ffe58a";
      mapContext.beginPath();
      mapContext.arc(x, y, radius, 0, Math.PI * 2);
      mapContext.fillStyle = "#ffdc6950";
      mapContext.fill();
      mapContext.lineWidth = 2.5;
      mapContext.stroke();
      mapContext.restore();
    }
    const label = `${zone.label} · ${zone.description}`;
    mark(zone, 9, label);
    markers.push({ x, y, radius, label, hoverOnly: true });
  }
  mapContext.fillStyle = "#71e4ff";
  mapContext.fillRect((station.x - left) * scale - 3, (station.y - top) * scale - 3, 6, 6);
  mark(station, 7);
  for (const [id, loot] of spaceLoot ?? []) {
    if (!circleVisible((loot.x - left) * scale, (loot.y - top) * scale, 8, size, size)) continue;
    const target = spaceLootTarget(id, loot);
    mapContext.fillStyle = loot.item === NOCTIL_SLIME ? "#9be8e1" : ITEMS[loot.item]?.oreColor ?? "#e5ba8f";
    if (loot.anomalyUntil) drawAnomalySignal(mapContext, (loot.x - left) * scale, (loot.y - top) * scale, time, true);
    else mapContext.fillRect((loot.x - left) * scale - 2, (loot.y - top) * scale - 2, 4, 4);
    mark(target, 7);
  }

  if (!showContacts) {
    const site = OUTPOSTS.get("outpost:" + (inspected ?? closestSystem(systems, center)).id);
    if (mapOutpost.dataset.id !== site.id) {
      mapOutpost.dataset.id = site.id;
      mapOutpost.textContent = "⬡ " + site.name + " · Условия и награда";
    }
  }
  for (const site of OUTPOSTS.values()) {
    const x = (site.x - left) * scale;
    const y = (site.y - top) * scale;
    if (x < 0 || y < 0 || x >= size || y >= size) continue;
    drawOutpost(mapContext, site, x, y, time, true);
    mark(site, 10, site.name + " · " + outpostReward(site));
  }
  const questDestination = bodies.find(({ id }) => id === questTarget);
  if (questDestination) {
    const x = (questDestination.x - left) * scale;
    const y = (questDestination.y - top) * scale;
    mapContext.save();
    mapContext.strokeStyle = "#ffe58a";
    mapContext.lineWidth = 2;
    mapContext.beginPath();
    mapContext.arc(x, y, Math.max(8, (questDestination.radius ?? 0) * scale + 4), 0, Math.PI * 2);
    mapContext.stroke();
    mapContext.restore();
  }

  if (missileRange) {
    mapContext.save();
    mapContext.strokeStyle = MISSILE_MODEL.color;
    mapContext.setLineDash([3, 3]);
    mapContext.beginPath();
    mapContext.arc((localSprite.x - left) * scale, (localSprite.y - top) * scale, missileRange * scale, 0, Math.PI * 2);
    mapContext.stroke();
    mapContext.restore();
  }

  if (route.length) {
    mapContext.save();
    mapContext.strokeStyle = "#8ee9ffd9";
    mapContext.lineWidth = 1.2;
    mapContext.setLineDash([3, 4]);
    mapContext.beginPath();
    mapContext.moveTo((localSprite.x - left) * scale, (localSprite.y - top) * scale);
    for (const point of route) {
      const x = (point.x - left) * scale;
      const y = (point.y - top) * scale;
      if (point.jumpExit) mapContext.moveTo(x, y);
      else mapContext.lineTo(x, y);
    }
    mapContext.stroke();
    mapContext.setLineDash([]);
    const destination = route.at(-1);
    mapContext.beginPath();
    mapContext.arc((destination.x - left) * scale, (destination.y - top) * scale, 3, 0, 2 * Math.PI);
    mapContext.stroke();
    mapContext.restore();
  }

  if (rally) {
    const x = (rally.x - left) * scale;
    const y = (rally.y - top) * scale;
    mapContext.strokeStyle = PARTY_COLOR;
    mapContext.strokeRect(x - 5, y - 5, 10, 10);
    mark(rally, 9);
  }
  const snapshots = cache.contacts ??= new WeakMap();
  const contacts = pirateShip ? [pirateShip, ...visiblePlayers.values()] : visiblePlayers.values();
  for (const player of contacts) {
    const ally = party.isAlly(player.id);
    if (!player.hp || (!showContacts && !player.local && !ally)) continue;
    // Keep the pilot, party and selected target live. Sample distant
    // contacts in world coordinates so panning never detaches their hitboxes.
    let contact = player;
    if (showContacts && !player.local && !ally && player.id !== selectionId &&
        (Math.abs(player.x - localSprite.x) > viewWidth / 2 || Math.abs(player.y - localSprite.y) > viewHeight / 2)) {
      contact = snapshots.get(player);
      if (!contact) {
        contact = {};
        snapshots.set(player, contact);
      }
      if (contact.at !== cache.contactsAt) {
        contact.at = cache.contactsAt;
        contact.x = player.x;
        contact.y = player.y;
        contact.id = player.id;
        contact.hostile = player.hostile;
      }
    }
    const x = (contact.x - left) * scale;
    const y = (contact.y - top) * scale;
    if (x < -3 || y < -3 || x > size + 3 || y > size + 3) continue;
    mapContext.fillStyle = player.hostile ? HOSTILE_NAME_COLOR : ally ? PARTY_COLOR
      : player.local ? "#7ee8ff" : player.labelColor ?? "#fff";
    const side = ally ? 6 : 4;
    mapContext.fillRect(x - side / 2, y - side / 2, side, side);
    mark(contact, 7, ally ? `${player.nickname} · группа` : player.hoverLabel ?? player.nickname);
  }
  if (showContacts) {
    for (const alien of wildNoctils.values()) {
      if (!alien.hp || (alien.kind !== CRYONITE && alien.kind !== FROST_HEART && !VARIANTS[alien.kind]?.boss)) continue;
      const x = (alien.x - left) * scale, y = (alien.y - top) * scale;
      if (x < -8 || y < -8 || x > size + 8 || y > size + 8) continue;
      if (VARIANTS[alien.kind]?.boss) {
        mapContext.fillStyle = VARIANTS[alien.kind].color;
        mapContext.fillRect(x - 4, y - 4, 8, 8);
      } else drawCryoniteMarker(mapContext, x, y, alien.kind === FROST_HEART, null, true);
      mark(alien, 7);
    }
  } else {
    for (const site of worldTopology().iceSites.values()) {
      if (site.sector !== (inspected ?? currentSystem).id) continue;
      const boss = site.kind === FROST_HEART;
      const x = (site.x - left) * scale, y = (site.y - top) * scale;
      const compact = scale < .028;
      const label = compact ? null : boss ? site.label : "Криониты ×2";
      const caption = drawCryoniteMarker(mapContext, x, y, boss, label, compact);
      mark(site, boss ? 11 : 8, boss ? "Сердце Инея · Логово босса" : "Криониты · Место обитания пары", caption);
    }
  }
  const boss = wildNoctils.get(`npc:noctil:${NOCTIL_MATRIARCH}`);
  if (showContacts && boss?.hp) {
    const x = (boss.x - left) * scale;
    const y = (boss.y - top) * scale;
    mapContext.strokeStyle = MATRIARCH_COLOR;
    mapContext.strokeRect(x - 4, y - 4, 8, 8);
    mark(boss, 9, boss.nickname);
  }
  const selection = selectionId && markers.find(({ id }) => id === selectionId);
  if (selection) {
    mapContext.save();
    mapContext.lineWidth = 1.4;
    mapContext.strokeStyle = selectionColor(selection.hostile, localSprite.attackTarget === selectionId);
    mapContext.beginPath();
    mapContext.arc(selection.x, selection.y, selection.radius + 2, 0, 2 * Math.PI);
    mapContext.stroke();
    mapContext.restore();
  }
  const highlight = focusedPlanet && markers.find(({ id }) => id === focusedPlanet.id);
  if (highlight) {
    const radius = highlight.radius + 6;
    mapContext.save();
    mapContext.strokeStyle = mapContext.fillStyle = "#ffdf82";
    mapContext.lineWidth = 2;
    mapContext.beginPath();
    mapContext.arc(highlight.x, highlight.y, radius, 0, 2 * Math.PI);
    mapContext.stroke();
    mapContext.font = "600 12px system-ui";
    mapContext.textAlign = "center";
    mapContext.fillText(focusedPlanet.label, highlight.x, highlight.y + radius + 16);
    mapContext.restore();
  }
  mapWindow.setMarkers(markers);
}
function interpolateShip(player, time, motionTime) {
  if (interpolateMotion(player, motionTime)) player.thrustUntil = time + 70;
  return time < (player.thrustUntil ?? 0);
}

const starTransform = new DOMMatrix();
function drawStarLayers(target, width, height, x, y, opacity = 1) {
  target.save();
  target.globalAlpha = opacity;
  for (let i = 0; i < graphics.preset.stars; i++) {
    const { pattern, speed, size } = starLayers[i];
    starTransform.e = (width / 2 - x * speed) % size;
    starTransform.f = (height / 2 - y * speed) % size;
    pattern.setTransform(starTransform);
    target.fillStyle = pattern;
    target.fillRect(0, 0, width, height);
  }
  target.restore();
}

let lastRenderFailure;
function drawWorld(time) {
  // A thrown draw call must not leave the consumed animation request marked as pending.
  frame = 0;
  if (mobilePortrait.matches || world.hidden || !localSprite) return;
  try {
    drawWorldFrame(time);
    lastRenderFailure = undefined;
  } catch (error) {
    if (!lastRenderFailure) console.error("World rendering failed", error);
    lastRenderFailure = error;
    // A layer can fail after clearRect but before both the hull and the name are drawn.
    // Keep the background and retry the complete scene on the next state update.
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    if (!localSprite.hp) return;
    const scale = world.width / Math.max(1, world.clientWidth) * cameraZoom;
    context.setTransform(scale, 0, 0, scale, world.width / 2, world.height / 2);
    drawPilotProfile(context, localSprite, 0, 0);
    context.font = "13px system-ui";
    context.textAlign = "center";
    context.fillStyle = "#7ee8ff";
    context.fillText(localSprite.nickname, 0, 42, 108);
  }
}

let busyUntil = -Infinity;
let busyEffects = false;
function drawWorldFrame(time) {
  const mapOpen = !worldMap.window.hidden;
  if ((inventoryDialog.open || mapOpen) && previousFrame !== undefined && time - previousFrame < MODAL_FRAME_MS - 1) {
    frame = requestAnimationFrame(drawWorld);
    return;
  }
  const elapsed = Math.max(0, Math.min(64, time - (previousFrame ?? time - 16)));
  previousFrame = time;
  cameraZoom += (targetCameraZoom - cameraZoom) * -Math.expm1(-elapsed / 56);
  if (Math.abs(targetCameraZoom - cameraZoom) < .001) cameraZoom = targetCameraZoom;
  const viewWidth = world.clientWidth;
  const viewHeight = world.clientHeight;
  const width = viewWidth / cameraZoom;
  const height = viewHeight / cameraZoom;
  const stats = graphics.sample(time, mapOpen || inventoryDialog.open || settingsDialog.open || document.hidden, renderLists.detail.crowded);
  const deviceRatio = graphics.pixelRatio(viewWidth, viewHeight, devicePixelRatio);
  const ratio = deviceRatio * cameraZoom;
  const pixelWidth = Math.round(viewWidth * deviceRatio);
  const pixelHeight = Math.round(viewHeight * deviceRatio);
  if (world.width !== pixelWidth || world.height !== pixelHeight) {
    world.width = pixelWidth;
    world.height = pixelHeight;
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);

  const motionTime = time - (serverClockOffset ?? 0) - MOTION_BUFFER_MS;
  let animating = cameraZoom !== targetCameraZoom || Boolean(flightPointer?.steering);
  if (pirateShip && interpolateShip(pirateShip, time, motionTime)) animating = true;
  for (const player of visiblePlayers.values()) {
    if (interpolateShip(player, time, motionTime)) animating = true;
  }
  for (const rock of meteoriteSprites.values()) {
    if (motionTime >= (rock.removeAt ?? Infinity)) meteoriteSprites.delete(rock.key);
    else if (rock.vx || rock.vy || rock.removeAt !== undefined) interpolateMotion(rock, motionTime);
  }
  for (const missile of missileSprites.values()) interpolateMotion(missile, motionTime);
  for (const [id, charge] of slimeCharges) {
    if (motionTime >= (charge.removeAt ?? Infinity)) slimeCharges.delete(id);
    else {
      interpolateMotion(charge, motionTime);
      charge.age = motionTime - charge.launchedAt;
    }
  }
  for (const noctil of wildNoctils.values()) {
    if (interpolateMotion(noctil, motionTime)) animating = true;
  }
  gameAudio.setThrust(Boolean(localSprite.hp && time < (localSprite.thrustUntil ?? 0)));
  const centerX = width / 2;
  const centerY = height / 2;
  // Hold the lower texture budget across short gaps between volleys.
  if (missileSprites.size + missileImpacts.length * 4 + laserEffects.length >= 48) busyUntil = time + 800;
  busyEffects = mapOpen || (graphics.mode !== "ultra" && time < busyUntil);
  const gpuSky = liveSpace.hasSky();
  const opacity = drawSpaceBackdrop(context, width, height, localSprite.x, localSprite.y,
    gpuSky ? undefined : drawStarLayers, liveSpaceToggle.checked);

  if (liveSpaceToggle.checked) {
    const sector = closestSystem(worldTopology().systems, localSprite);
    liveSpace(context, width, height, localSprite.x, localSprite.y, time, sector.id,
      busyEffects && (graphics.preset.id === "high" || graphics.preset.id === "ultra") ? "medium" : graphics.preset.id,
      starLayers, graphics.preset.stars, opacity, busyEffects);
    animating = true;
  } else if (gpuSky) {
    liveSpace.stars(context, width, height, localSprite.x, localSprite.y, starLayers, graphics.preset.stars, opacity);
  }
  const bodies = celestialTargets(time);
  const [planetTarget, sun, , desert] = bodies;
  const sunX = centerX + sun.x - localSprite.x;
  const sunY = centerY + sun.y - localSprite.y;
  const glowRadius = SUN_RADIUS * SUN_GLOW_SCALE;
  const sunVisible = circleVisible(sunX, sunY, glowRadius, width, height);
  if (sunVisible) {
    renderSun ??= createSunRenderer();
    renderSun(context, sunX, sunY, SUN_RADIUS, time, graphics.lowDetail || busyEffects, width, height);
    animating = true;
  }

  const { x: planetX, y: planetY } = planetTarget;
  const planetLeft = centerX + planetX - localSprite.x - PLANET_RADIUS;
  const planetTop = centerY + planetY - localSprite.y - PLANET_RADIUS;
  const diameter = PLANET_RADIUS * 2;
  const halo = PLANET_RADIUS * (ATMOSPHERE_SCALE - 1);
  if (circleVisible(planetLeft + PLANET_RADIUS, planetTop + PLANET_RADIUS, PLANET_RADIUS + halo, width, height)) {
    const rotatingPlanet = renderPlanet?.(time, (sun.x - planetX) / PLANET_ORBIT_RADIUS,
      (planetY - sun.y) / PLANET_ORBIT_RADIUS, graphics.lowDetail || busyEffects, diameter * ATMOSPHERE_SCALE * ratio, null,
      { x: planetLeft + PLANET_RADIUS, y: planetTop + PLANET_RADIUS, extent: PLANET_RADIUS + halo, width, height });
    if (rotatingPlanet || planet.naturalWidth) {
      const padding = rotatingPlanet ? halo : 0;
      context.drawImage(rotatingPlanet ?? planet, planetLeft - padding, planetTop - padding,
        diameter + padding * 2, diameter + padding * 2);
      animating = true;
    }
  }
  if (drawDesertPlanet(desert, sun, centerX, centerY, width, height, time)) animating = true;
  const { gates, orbits, stations } = worldTopology();
  if (drawRemoteBodies(context, orbits.bodies, localSprite, width, height, 1, time)) animating = true;
  if (drawJumpGates(gates, centerX, centerY, width, height, time)) animating = true;
  for (const site of OUTPOSTS.values()) {
    const x = centerX + site.x - localSprite.x;
    const y = centerY + site.y - localSprite.y;
    if (x < -110 || x > width + 110 || y < -90 || y > height + 90) continue;
    drawOutpost(context, site, x, y, time);
    animating = true;
    if (selectionId === site.id && Math.hypot(site.x - localSprite.x, site.y - localSprite.y) <= LINK_RANGE) {
      selectionId = undefined;
      openOutpost(site.id);
    }
  }
  const target = localSprite.landing === "landing" ? undefined : selectedTarget(bodies);
  const showRanges = isCombatTarget(target);
  updateCombatHud(target);
  const missileRange = showRanges && !target.ship.missile && !target.ship.alien &&
    WEAPON_MOUNTS.some(({ field }) => Object.hasOwn(MISSILE_MODELS, localSprite[field])) ? MISSILE_MODEL.range : 0;
  const route = displayedFlightRoute();
  for (const map of maps) drawMap(map, width, height, bodies, missileRange, time, route);
  if (showRanges) drawWeaponRanges(centerX, centerY, missileRange);
  prepareLabels(viewWidth, viewHeight, deviceRatio);
  if (drawShips(time, width, height, ratio, stations)) animating = true;
  if (stats && !frameMetrics.parentElement.hidden) {
    frameMetrics.textContent = `${stats.fps} FPS · ${stats.frameMs.toFixed(1)} мс · 1% low ${graphics.lowFps() ?? "…"}`;
    const calls = renderShipModels.calls ?? 0;
    const triangles = (renderShipModels.triangles ?? 0).toLocaleString("ru-RU");
    modelMetrics.textContent = `${graphics.preset.label} · ${pixelWidth}×${pixelHeight} · 3D ${calls} выз. · ${triangles} треуг.`;
  }
  drawFlightPath(centerX, centerY, route);
  updateFlightEta(time);
  if (!target) selectionId = undefined;
  targetStatus.hidden = !target || (!target.lootId && !combatHud.hidden);
  if (target) {
    const attacking = localSprite.attackTarget === target.id;
    const label = target.lootId ? `${target.label} · ${mobileInput.matches ? "Коснитесь, чтобы подобрать" : "ЛКМ — подобрать"}` : `${attacking ? "Атака" : "Цель"} · ${target.label}`;
    if (targetStatus.textContent !== label) targetStatus.textContent = label;
    if (!target.description) drawSelection(target, centerX, centerY, attacking);
  }
  drawObjectHover(centerX, centerY, bodies);
  if (drawSolarHeat(time, width, height, worldTopology().stars)) animating = true;
  if (drawDamageNumbers(labels, damageNumbers, centerX - localSprite.x, centerY - localSprite.y,
    width, height, time)) animating = true;
  if (drawJumpTransition(width, height, time)) animating = true;
  if (animating && !frame) frame = requestAnimationFrame(drawWorld);
}

function drawJumpTransition(width, height, time) {
  if (!jumpTransition) return false;
  const { image, receivedAt, startedAt, centerX, centerY, roll } = jumpTransition;
  if (startedAt === undefined) {
    if (time - receivedAt > 1800) jumpTransition = undefined;
    return Boolean(jumpTransition);
  }
  const progress = Math.max(0, (time - startedAt) / JUMP_TRANSITION_MS);
  if (progress >= 1) {
    jumpTransition = undefined;
    return false;
  }
  const x = width * (centerX + (.5 - centerX) * progress);
  const y = height * (centerY + (.5 - centerY) * progress);
  const radius = JUMP_GATE_APERTURE_RADIUS + Math.hypot(width, height) * progress ** 1.5;
  context.save();
  context.beginPath();
  context.rect(0, 0, width, height);
  const edge = radius * Math.cos(GATE_TILT);
  context.moveTo(x + edge * Math.cos(roll), y + edge * Math.sin(roll));
  gateEllipse(x, y, radius, roll);
  context.clip("evenodd");
  context.drawImage(image, 0, 0, width, height);
  context.restore();
  if (liveSpaceToggle.checked) liveSpace.tunnel(context, x, y, width, height, progress);
  return true;
}

function drawPirateStation(target, station, center, width, height, scale = 1) {
  if (!pirateStationImage.naturalWidth) return;
  const x = width / 2 + (station.x - center.x) * scale;
  const y = height / 2 + (station.y - center.y) * scale;
  const radius = station.radius * scale;
  if (x + radius < 0 || x - radius > width || y + radius < 0 || y - radius > height) return;
  const imageScale = radius * 2 / Math.max(pirateStationImage.naturalWidth, pirateStationImage.naturalHeight);
  const drawWidth = pirateStationImage.naturalWidth * imageScale;
  const drawHeight = pirateStationImage.naturalHeight * imageScale;
  target.drawImage(pirateStationImage, x - drawWidth / 2, y - drawHeight / 2, drawWidth, drawHeight);
}

function drawRemoteBodies(target, bodies, center, width, height, scale, time) {
  let visible = false;
  for (const body of bodies) {
    const x = width / 2 + (body.x - center.x) * scale;
    const y = height / 2 + (body.y - center.y) * scale;
    const radius = body.radius * scale;
    const rings = ringAxes[body.id];
    const outer = radius * (body.heatRadius ? SUN_GLOW_SCALE : rings ? RING_SCALE : ATMOSPHERE_SCALE);
    if (!circleVisible(x, y, outer, width, height)) continue;
    visible = true;
    target.save();
    if (body.heatRadius) {
      renderSun ??= createSunRenderer();
      renderSun(target, x, y, radius, time, graphics.lowDetail || busyEffects, width, height, body.id === "star:nival");
    } else {
      if (!remotePlanetInputs.has(body.id)) {
        const color = body.color.slice(1).match(/../g).map((channel) => Number.parseInt(channel, 16));
        const seed = [...body.id].reduce((value, char) => Math.imul(value, 31) + char.charCodeAt(0), 0);
        remotePlanetInputs.set(body.id, {
          seed, color, rings, tint: color.map(value => value / 255),
          period: spinPeriods[body.id] ?? 96000,
        });
      }
      const angle = Math.atan2(body.system.y - body.y, body.system.x - body.x);
      const planet = remotePlanetInputs.get(body.id);
      const { a, b } = target.getTransform();
      const density = Math.hypot(a, b);
      const image = renderPlanet?.(time, Math.cos(angle), -Math.sin(angle),
        graphics.lowDetail || busyEffects, outer * 2 * density, planet, { x, y, extent: outer, width, height });
      if (image) {
        target.drawImage(image, x - outer, y - outer, outer * 2, outer * 2);
      } else {
        const extent = radius / PLANET_FILL;
        const fallback = drawSpaceBackdrop.planet(body.id, planet.seed, planet.color, extent * 2 * density);
        target.translate(x, y);
        target.rotate(angle - Math.atan2(-.49, -.79));
        target.drawImage(fallback, -extent, -extent, extent * 2, extent * 2);
      }
    }
    target.restore();
  }
  return visible;
}

function drawJumpGates(gates, centerX, centerY, width, height, time) {
  let visible = false;
  for (const gate of gates) {
    const x = centerX + gate.x - localSprite.x;
    const y = centerY + gate.y - localSprite.y;
    const radius = gate.radius;
    if (!circleVisible(x, y, radius, width, height)) continue;
    visible = true;
    if (renderGate === undefined) {
      renderGate = null;
      import("./jump-gate-model.js").then(({ createJumpGateRenderer }) => createJumpGateRenderer(GATE_TILT))
        .then((render) => { renderGate = render; }).catch(console.warn);
    }
    if (!gate.warmed) {
      const { systems, iceSites } = worldTopology();
      renderShipModels.prewarmSector(systems.find(s => s.id === gate.to), iceSites);
      gate.warmed = true;
    }
    const exit = gates.find(({ id }) => id === gate.exitId);
    const aperture = JUMP_GATE_APERTURE_RADIUS;
    const roll = Math.atan2(gate.exitY, gate.exitX);
    const side = (localSprite.x - gate.x) * gate.exitX + (localSprite.y - gate.y) * gate.exitY < 0 ? -1 : 1;
    if (circleVisible(x, y, aperture, width, height)) drawGateDestination(x, y, aperture, roll, exit, side, time);
    const gateImage = renderGate?.(roll, graphics.lowDetail);
    if (gateImage) {
      context.drawImage(gateImage, x - radius, y - radius, radius * 2, radius * 2);
    } else {
      context.save();
      context.strokeStyle = "#56667c";
      context.lineWidth = radius * .14;
      context.beginPath();
      gateEllipse(x, y, aperture + radius * .065, roll);
      context.stroke();
      context.restore();
    }
    context.save();
    context.strokeStyle = "#8deaff";
    context.lineWidth = 1.3;
    if (!graphics.lowDetail) context.shadowBlur = 11;
    context.shadowColor = "#4bcaff";
    context.beginPath();
    gateEllipse(x, y, aperture - 1, roll, time / 900, time / 900 + 1.1);
    context.stroke();
    context.restore();
  }
  return visible;
}

function gateEllipse(x, y, radius, roll, start = 0, end = Math.PI * 2) {
  context.ellipse(x, y, radius * Math.cos(GATE_TILT), radius, roll, start, end);
}

function drawGateDestination(x, y, aperture, roll, exit, side, time) {
  let view = portalViews.get(exit.id);
  if (!view) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = PORTAL_VIEW_SIZE;
    view = { canvas, paint: canvas.getContext("2d"), lastFrame: -Infinity };
    portalViews.set(exit.id, view);
  }
  if (side !== view.side || time - view.lastFrame >= (graphics.lowDetail ? 125 : 50)) {
    updatePortalView(view.paint, exit, side, time);
    view.side = side;
    view.lastFrame = time;
  }
  context.save();
  context.beginPath();
  gateEllipse(x, y, aperture, roll);
  context.clip();
  const size = aperture * 2;
  context.drawImage(view.canvas, x - aperture, y - aperture, size, size);
  context.restore();
}

function updatePortalView(context, exit, side, time) {
  const remoteX = exit.x + exit.exitX * side * 100;
  const remoteY = exit.y + exit.exitY * side * 100;
  const size = PORTAL_VIEW_SIZE;
  const aperture = size / 2;
  const scale = aperture / 730;
  context.save();
  drawSpaceBackdrop(context, size, size, remoteX, remoteY, drawStarLayers);
  drawRemoteBodies(context, worldTopology().orbits.bodies,
    { x: remoteX, y: remoteY }, size, size, scale, time);
  drawPirateStation(context, pirateStationPosition(worldSize), { x: remoteX, y: remoteY }, size, size, scale);
  context.translate(aperture, aperture);
  for (const rock of meteoriteSprites.values()) {
    const id = rock.key;
    if (!rock.hp) continue;
    const rx = (rock.x - remoteX) * scale;
    const ry = (rock.y - remoteY) * scale;
    const radius = rock.radius * scale;
    if (Math.hypot(rx, ry) > aperture + radius) continue;
    const rotation = !rock.vx && !rock.vy ? beltAsteroidRotation(id, time) : [0, 0, Number(id) * 1.9];
    drawPortalAsteroid(context, { x: rx, y: ry, radius, rotation }, time);
  }
  for (const sprite of visiblePlayers.values()) {
    if (!sprite.hp || sprite.local) continue;
    const sx = (sprite.x - remoteX) * scale;
    const sy = (sprite.y - remoteY) * scale;
    if (Math.hypot(sx, sy) > aperture + 4) continue;
    context.save();
    context.translate(sx, sy);
    context.rotate(sprite.heading);
    context.fillStyle = "#d6efff";
    context.beginPath();
    context.moveTo(0, -3.5);
    context.lineTo(2.5, 2.5);
    context.lineTo(-2.5, 2.5);
    context.closePath();
    context.fill();
    context.restore();
  }
  for (const { x: mx, y: my } of missileSprites.values()) {
    const x = (mx - remoteX) * scale, y = (my - remoteY) * scale;
    if (x * x + y * y > (aperture + 3) ** 2) continue;
    context.fillStyle = "#ffb278";
    context.fillRect(x, y, 1.7, 1.7);
  }
  for (const shot of laserEffects) {
    const opacity = Math.max(0, 1 - (time - shot.time) / shot.model.lifetime);
    if (!opacity || !segmentVisible(aperture + (shot.x - remoteX) * scale, aperture + (shot.y - remoteY) * scale,
      aperture + (shot.endX - remoteX) * scale, aperture + (shot.endY - remoteY) * scale, 1, size, size)) continue;
    context.globalAlpha = Math.min(1, opacity);
    context.strokeStyle = shot.model.color;
    context.lineWidth = .85;
    context.beginPath();
    context.moveTo((shot.x - remoteX) * scale, (shot.y - remoteY) * scale);
    context.lineTo((shot.endX - remoteX) * scale, (shot.endY - remoteY) * scale);
    context.stroke();
  }
  context.globalAlpha = 1;
  const glow = context.createRadialGradient(0, 0, aperture * .45, 0, 0, aperture);
  glow.addColorStop(0, "#13496622");
  glow.addColorStop(.87, "#2f99c643");
  glow.addColorStop(1, "#96e8ff9e");
  context.fillStyle = glow;
  context.fillRect(-aperture, -aperture, size, size);
  context.restore();
}

function drawDesertPlanet(desert, sun, centerX, centerY, width, height, time) {
  const { radius } = desert;
  const x = centerX + desert.x - localSprite.x;
  const y = centerY + desert.y - localSprite.y;
  const extent = radius * ATMOSPHERE_SCALE;
  if (!circleVisible(x, y, extent, width, height)) return false;
  if (renderDesertPlanet === undefined) {
    renderDesertPlanet = null;
    createPlanetRenderer({ desert: true }).then((renderer) => {
      renderDesertPlanet = renderer;
      if (renderer && !world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
    }).catch(console.warn);
  }
  const lightX = (sun.x - desert.x) / DESERT_ORBIT_RADIUS;
  const lightY = (desert.y - sun.y) / DESERT_ORBIT_RADIUS;
  const image = renderDesertPlanet?.(time, lightX, lightY, graphics.lowDetail,
    2 * extent * context.getTransform().a, null, { x, y, extent, width, height });
  if (image) {
    context.drawImage(image, x - extent, y - extent, extent * 2, extent * 2);
    return true;
  }
  const light = context.createRadialGradient(x + lightX * radius * .5, y - lightY * radius * .5, 0,
    x, y, radius * 1.08);
  light.addColorStop(0, "#edb275");
  light.addColorStop(.48, "#a95d38");
  light.addColorStop(1, "#3d221e");
  context.fillStyle = light;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
  return false;
}

function drawWeaponRanges(centerX, centerY, missileRange) {
  const drawn = new Set();
  const edge = Math.hypot(centerX, centerY);
  context.save();
  context.globalAlpha = 0.64;
  context.lineWidth = 1.5 / cameraZoom;
  context.setLineDash([8 / cameraZoom, 7 / cameraZoom]);
  for (const { field } of WEAPON_MOUNTS) {
    const weapon = WEAPON_MODELS[localSprite[field]];
    if (weapon?.salvo && !missileRange) continue;
    if (!weapon || weapon.range > edge || drawn.has(weapon.range)) continue;
    drawn.add(weapon.range);
    context.strokeStyle = weapon.color;
    context.beginPath();
    context.arc(centerX, centerY, weapon.range, 0, Math.PI * 2);
    context.stroke();
  }
  context.restore();
}

function selectionColor(hostile, attacking) {
  if (hostile) return HOSTILE_NAME_COLOR;
  return attacking ? "#ff7587" : "#7fe7ff";
}

function drawSelection(target, centerX, centerY, attacking) {
  context.strokeStyle = selectionColor(target.ship?.hostile, attacking);
  context.lineWidth = 1.8 / cameraZoom;
  const x = centerX + target.x - localSprite.x;
  const y = centerY + target.y - localSprite.y;
  const radius = target.radius + (target.ship?.missile ? 3 : 8) / cameraZoom;
  const halfArc = Math.min(.46, 22 / (radius * cameraZoom));
  context.beginPath();
  for (let i = 0; i < 4; i++) {
    const angle = Math.PI * (.25 + i / 2);
    context.moveTo(x + radius * Math.cos(angle - halfArc), y + radius * Math.sin(angle - halfArc));
    context.arc(x, y, radius, angle - halfArc, angle + halfArc);
  }
  context.stroke();
}

function drawSolarHeat(time, width, height, stars) {
  const depth = localSprite.hp ? stars.reduce((highest, star) =>
    Math.max(highest, 1 - Math.hypot(localSprite.x - star.x, localSprite.y - star.y) / (star.heatRadius ?? SUN_HEAT_RADIUS)), 0) : 0;
  const flash = Math.max(0, 1 - (time - solarHitAt) / 340) ** 2;
  if (!depth && !flash) return false;

  const x = width / 2;
  const y = height / 2;
  const glow = context.createRadialGradient(x, y, Math.min(x, y) * 0.35, x, y, Math.hypot(x, y));
  glow.addColorStop(0, "#f44d0d00");
  glow.addColorStop(0.57, "#f44d0d20");
  glow.addColorStop(1, "#ff4e10dc");
  context.save();
  context.globalAlpha = (depth ? 0.22 + depth * 0.21 : 0) + flash * 0.55;
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);
  context.restore();
  return true;
}

function updateFlightEta(time) {
  const { landing, dockTarget } = localSprite;
  if (!localSprite.hp || flightPointer?.steering || !flightRoute.length || (landing && landing !== "approach")) {
    flightEta.hidden = true;
    return;
  }
  if (!flightEta.hidden && flightRoute === lastEtaRoute && dockTarget === lastEtaDockTarget && time - lastEtaAt < 250) return;
  lastEtaAt = time;
  lastEtaRoute = flightRoute;
  lastEtaDockTarget = dockTarget;

  const elapsed = orbitTime(time);
  const topology = worldTopology();
  const seconds = landing === "approach" && !flightRoute.some((point) => point.jumpExit)
    ? estimateMovingArrival(localSprite, (offset) => {
      if (dockTarget === PIRATE_STATION_ID) return topology.pirateStation;
      const forecast = topology.forecast ??= createOrbitFrame(worldSize);
      forecast.update(elapsed + offset * 1000);
      if (dockTarget === "arid") return forecast.desert;
      if (dockTarget === "freight-station") return forecast.freight;
      return forecast.docks.get(dockTarget) ?? forecast.planet;
    }, worldSize)
    : estimatePointArrival();
  const remaining = Math.ceil(seconds);
  const minutes = Math.floor(remaining / 60);
  const label = `До прибытия ≈ ${minutes ? `${minutes} мин ` : ""}${remaining % 60} с`;
  if (flightEta.textContent !== label) flightEta.textContent = label;
  flightEta.hidden = false;
}

function estimatePointArrival() {
  let ship = localSprite;
  let start = 0;
  let seconds = 0;
  for (const [index, point] of flightRoute.entries()) {
    if (!point.jumpExit) continue;
    seconds += estimateRouteSeconds(ship, flightRoute.slice(start, index));
    ship = { ...localSprite, ...point };
    start = index + 1;
  }
  return seconds + estimateRouteSeconds(ship, flightRoute.slice(start));
}

function drawFlightPath(centerX, centerY, route) {
  const waypoint = route[0];
  if (!waypoint) return;
  const jump = route.findIndex((point) => point.jumpExit);
  const visibleRoute = jump === -1 ? route : route.slice(0, jump);
  const destination = visibleRoute.at(-1);

  const path = {
    x: localSprite.x, y: localSprite.y, heading: localSprite.heading,
    engineModel: localSprite.engineModel, secondaryEngineModel: localSprite.secondaryEngineModel, model: localSprite.model,
  };
  const originX = centerX - path.x;
  const originY = centerY - path.y;
  context.save();
  context.strokeStyle = "#8ee9ffd9";
  context.lineWidth = 1.5;
  context.lineCap = "round";
  context.setLineDash([2, 7]);
  context.beginPath();
  context.moveTo(centerX, centerY);
  const freezeMs = (localSprite.frozenUntil || 0) - orbitTime(performance.now());
  for (let i = 0; i < 60; i++) {
    path.frozenUntil = freezeMs > i * FLIGHT_TICK_MS ? localSprite.frozenUntil : 0;
    const arrived = advanceFlight(path, waypoint, FLIGHT_TICK_MS / 1000, worldSize);
    if (arrived || i % 2 === 0) context.lineTo(originX + path.x, originY + path.y);
    if (arrived) break;
  }
  for (const point of visibleRoute) context.lineTo(originX + point.x, originY + point.y);
  context.stroke();
  context.setLineDash([]);
  context.beginPath();
  context.arc(originX + destination.x, originY + destination.y, 5, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}

function drawObjectHover(centerX, centerY, bodies) {
  let target;
  if (hoverPointer) {
    const point = viewToWorld(hoverPointer);
    target = targetAt(point.x, point.y, bodies);
  }

  objectTooltip.hidden = !target;
  if (!target) return;
  if (objectName.textContent !== target.label) objectName.textContent = target.label;
  objectName.style.color = target.ship?.hostile ? HOSTILE_NAME_COLOR : target.ship?.labelColor ?? "";
  objectHealth.hidden = !target.ship && !target.description;
  if (target.description) objectHealth.textContent = target.description;
  if (target.ship) {
    const stats = target.ship.meteorite || target.ship.alien ? `Прочность ${target.ship.hp}/${target.ship.maxHp}`
      : target.ship.missile ? `Прочность ${target.ship.hp}/${MISSILE_MODEL.missileHp}` : `Прочность ${target.ship.hp}/${target.ship.maxHp}
Щит ${Math.ceil(target.ship.shield)}/${target.ship.maxShield}`;
    if (objectHealth.textContent !== stats) objectHealth.textContent = stats;
  }
  if (target.description || target.id === selectionId) return;

  context.save();
  context.strokeStyle = "#9ee7ff";
  context.lineWidth = 1.5;
  context.shadowColor = "#4ac6ff";
  context.shadowBlur = 8;
  context.beginPath();
  context.arc(centerX + target.x - localSprite.x, centerY + target.y - localSprite.y, target.radius + 4, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}

function copyHull(sprite, ship) {
  sprite.hp = ship.hp;
  sprite.maxHp = ship.maxHp;
  sprite.shield = ship.shield;
  sprite.maxShield = ship.maxShield;
  sprite.shieldModel = ship.shieldModel;
  for (const { field } of WEAPON_MOUNTS) sprite[field] = ship[field];
}

function modelRegion(width, height, ratio, ships, missiles, meteors, stations, aliens, wakes) {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  const include = ({ x, y }, radius) => {
    left = Math.min(left, x - radius);
    right = Math.max(right, x + radius);
    top = Math.min(top, y - radius);
    bottom = Math.max(bottom, y + radius);
  };

  for (const ship of ships) {
    include(ship, 64);
    if (ship.droid) include(ship.droid, 30);
  }
  for (const missile of missiles) include(missile, 36);
  for (const meteor of meteors) include(meteor, meteor.radius * 3);
  for (const station of stations) include(station, station.radius * 1.5);
  for (const alien of aliens) include(alien, alien.radius * 1.5);

  if (wakes) {
    left = Math.min(left, wakes.left);
    top = Math.min(top, wakes.top);
    right = Math.max(right, wakes.right);
    bottom = Math.max(bottom, wakes.bottom);
  }
  // A single centered ship needs no extra tile padding for camera movement.
  if (ships.length === 1 && ships[0].sprite.local && !ships[0].droid &&
      !missiles.length && !meteors.length && !stations.length && !aliens.length &&
      right - left <= 128 && bottom - top <= 128) {
    return { left, right, top, bottom };
  }
  // Round to physical pixel tiles so moving objects don't reallocate the canvas each frame.
  const tile = 128 / ratio;
  left = Math.max(0, Math.floor(left / tile) * tile);
  right = Math.min(width, Math.ceil(right / tile) * tile);
  top = Math.max(0, Math.floor(top / tile) * tile);
  bottom = Math.min(height, Math.ceil(bottom / tile) * tile);
  if (left >= right || top >= bottom) return;
  return { left, right, top, bottom };
}

// drawShips and its consumers finish synchronously. Pool the frequently
// used lists and let per-ship records go when a sprite leaves the view.
const altitudeOffset = projectShipPoint(0, 1, 0, 0).y;
const renderLists = {
  entries: [], trails: [], projectiles: [], meteors: [], aliens: [], visibleStations: [], modelStations: [],
  firingAt: new Map(), ships: new WeakMap(), detail: {}, region: {},
};

function drawShips(time, width, height, ratio, stations) {
  const view = { width, height, particleStep: busyEffects ? Math.max(2, graphics.particleStep) : graphics.particleStep };
  if (slimeImpacts.length || noctilBursts.length || missileImpacts.length || missileSprites.size || laserEffects.length ||
      wildNoctils.get(`npc:noctil:${FROST_HEART}`)?.strikeAt) {
    view.bursts = liveSpace.beginBursts(context, busyEffects ? .75 : 1);
  }
  const { entries, firingAt, projectiles, meteors, aliens, visibleStations, modelStations } = renderLists;
  const trailShips = graphics.preset.trails ? renderLists.trails : null;
  entries.length = renderLists.trails.length = projectiles.length = meteors.length = 0;
  aliens.length = visibleStations.length = modelStations.length = 0;
  firingAt.clear();
  for (const shot of laserEffects) {
    if (time - shot.time < 120) firingAt.set(shot.shooterId, shot);
  }
  const addVisibleShip = (sprite) => {
    if (!sprite.hp) return;
    const x = width / 2 + (sprite.x - localSprite.x);
    const y = height / 2 + (sprite.y - localSprite.y);
    if (!sprite.local && !circleVisible(x, y, sprite.repairDroid || trailShips ? 320 : 92, width, height)) return;
    trailShips?.push(sprite);
    const compactEscort = !sprite.local && (selectionId == null || sprite.id !== selectionId) &&
      (x - width / 2) ** 2 + (y - height / 2) ** 2 > 495 ** 2;
    const flight = sprite.repairDroid && advanceRepairDroidFlight(sprite, time, compactEscort);
    let entry = renderLists.ships.get(sprite);
    if (!entry) {
      entry = { sprite, aim: [], escort: {}, cachedAim: [] };
      renderLists.ships.set(sprite, entry);
    }
    let droid;
    if (flight) {
      const { altitude } = flight;
      const droidX = width / 2 + (flight.x - localSprite.x);
      const droidY = height / 2 + (flight.y - localSprite.y);
      const drawY = droidY + altitude * altitudeOffset;
      if (droidX >= -24 && drawY >= -24 && droidX <= width + 24 && drawY <= height + 24) {
        droid = entry.escort;
        droid.x = droidX;
        droid.y = droidY;
        droid.drawY = drawY;
        droid.flight = flight;
      }
    }
    if (droid || (x >= -64 && y >= -64 && x <= width + 64 && y <= height + 64)) {
      entry.frame = time;
      entry.x = x;
      entry.y = y;
      entry.droid = droid;
      const shot = firingAt.get(sprite.id);
      const target = !shot && sprite.attackTarget && combatEntity(sprite.attackTarget);
      // The renderer defaults to zero yaw without a target. Don't project
      // the muzzle of every idle weapon every frame.
      entry.aim.length = 0;
      if (shot || target) {
        entry.targetX = shot ? shot.targetX : target.x;
        entry.targetY = shot ? shot.targetY : target.y;
        const dx = entry.targetX - sprite.x;
        const dy = entry.targetY - sprite.y;
        for (let slot = 0; slot < WEAPON_MOUNTS.length; slot++) {
          const model = sprite[WEAPON_MOUNTS[slot].field];
          if (Object.hasOwn(LASER_MODELS, model)) {
            entry.aim[slot] = entry.cachedAim[slot] = laserAim(sprite.heading, slot, model, dx, dy,
              sprite.model, entry.cachedAim[slot]);
          }
        }
      }
      entries.push(entry);
    }
  };

  if (pirateShip) addVisibleShip(pirateShip);
  for (const player of visiblePlayers.values()) addVisibleShip(player);
  for (const missile of missileSprites.values()) {
    const x = width / 2 + missile.x - localSprite.x;
    const y = height / 2 + missile.y - localSprite.y;
    if (circleVisible(x, y, 36, width, height)) {
      const entry = missile.renderEntry ??= {};
      entry.x = x;
      entry.y = y;
      entry.heading = missile.heading;
      entry.focus = missile.id === selectionId;
      projectiles.push(entry);
    }
  }
  for (const rock of meteoriteSprites.values()) {
    const id = rock.key;
    const x = width / 2 + rock.x - localSprite.x;
    const y = height / 2 + rock.y - localSprite.y;
    const r = rock.radius * 1.3;
    if ((rock.vx || rock.vy) && circleVisible(x, y, r + 18 + .22 * Math.hypot(rock.vx, rock.vy), width, height)) {
      drawMeteoriteWake(context, rock, id, x, y, time, view.particleStep);
    }
    if (circleVisible(x, y, r, width, height)) {
      const entry = rock.renderEntry ??= { id };
      entry.x = x;
      entry.y = y;
      entry.radius = rock.radius;
      entry.rotation = rock.vx || rock.vy ? undefined : beltAsteroidRotation(id, time, entry.rotation);
      meteors.push(entry);
    }
  }
  const rockBreaking = drawMeteoriteBreakups(context, meteoriteImpacts, meteors, width, height,
    width / 2 - localSprite.x, height / 2 - localSprite.y, time, view.particleStep);
  for (const station of stations) {
    const x = width / 2 + station.x - localSprite.x;
    const y = height / 2 + station.y - localSprite.y;
    const padding = station.radius * 1.5;
    if (circleVisible(x, y, padding, width, height)) visibleStations.push({ ...station, x, y });
  }
  if (previewHeart) {
    const phase = time / 2500 % 1;
    aliens.push({ heart: true, cryonite: true, phase, radius: FROST.radius, angle: 0,
      nickname: NOCTIL_VARIANTS[FROST_HEART].name, hp: FROST.hp, maxHp: FROST.hp,
      x: width / 2 + Math.min(width * .25, 165), y: height / 2 - 45 + 9 * Math.sin(phase * Math.PI * 2) });
  }
  const demoTime = previewCryonite ? time % ((ICE.windup + ICE.recovery) * 1000) : 0;
  if (previewCryonite) {
    for (let i = 0; i < 2; i++) {
      // A quick upward stroke followed by a slower, buoyant glide.
      const phase = (time / 2500 + i * .43) % 1;
      const t = phase < .36 ? phase / .36 : (1 - phase) / .64;
      const stroke = t * t * (3 - 2 * t);
      const side = Math.sin(phase * Math.PI * 2);
      const radius = i ? 19 : 26;
      aliens.push({ cryonite: true, phase, charging: i === 0 && demoTime < ICE.windup * 1000, nickname: NOCTIL_VARIANTS[CRYONITE].name, radius,
        x: width / 2 + Math.min(108, width * .26) + i * 38 + 6 * side,
        y: height / 2 + (i ? 68 : -39) - radius * .86 * stroke, angle: .12 * side });
    }
  }
  const simulationTime = time - (serverClockOffset ?? 0) - MOTION_BUFFER_MS;
  drawFrostStrike(context, wildNoctils.get(`npc:noctil:${FROST_HEART}`), simulationTime,
    width / 2 - localSprite.x, height / 2 - localSprite.y, view);
  for (const alien of wildNoctils.values()) {
    if (!alien?.hp) continue;
    const x = width / 2 + alien.x - localSprite.x;
    const y = height / 2 + alien.y - localSprite.y;
    const radius = alien.radius;
    const padding = radius * 1.5 + 18;
    if (x >= -padding && y >= -padding && x <= width + padding && y <= height + padding) {
      const hatch = alien.kind === NOCTIL_HATCHLING
        ? Math.max(0, Math.min(1, (simulationTime - alien.hatchedAt) / NOCTIL_HATCH_MS)) : 1;
      const heart = alien.kind === FROST_HEART;
      const cryonite = heart || alien.kind === CRYONITE;
      const phase = cryonite ? (simulationTime / 2500 + alien.phaseOffset) % 1 : 0;
      aliens.push({ phaseOffset: alien.phaseOffset, variant: VARIANTS[alien.kind], phased: phased(alien.kind, simulationTime), x, y, radius, heart, cryonite, phase, angle: -alien.heading + .08 * Math.sin(time / 600),
        nickname: alien.nickname, charging: alien.charging, hatch, summoning: alien.summoning,
        matriarch: alien.kind === NOCTIL_MATRIARCH, hp: alien.hp, maxHp: alien.maxHp });
    }
  }
  // Large stations can stretch the shared 3D buffer across most of the screen.
  for (const station of visibleStations) {
    const image = station.id === PIRATE_STATION_ID ? pirateStationImage : freightStationImage;
    if (graphics.preset.id !== "performance" || !image.naturalWidth) {
      modelStations.push(station);
      continue;
    }
    const scale = station.radius * 2 / Math.max(image.naturalWidth, image.naturalHeight);
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
    context.drawImage(image, station.x - w / 2, station.y - h / 2, w, h);
  }
  const welding = setBattleDetail(entries, width, height, selectionId, graphics.pressure, renderLists.detail);
  if (welding && !view.bursts) view.bursts = liveSpace.beginBursts(context, busyEffects ? .75 : 1);
  const wakes = trailShips && liveSpace.hasSky() ? renderShipModels.beginWakes() : undefined;
  if (trailShips) engineTrails(context, trailShips, localSprite, width, height, time, wakes, selectionId);
  const bounds = modelRegion(width, height, ratio, entries, projectiles, meteors, modelStations, aliens, wakes);
  const region = holdModelRegion(renderLists.region, bounds, width, height, ratio, time);
  const star = closestSystem(worldTopology().stars, localSprite);
  const models = region && renderShipModels(entries, width, height, ratio, time, projectiles, meteors, modelStations,
    region, aliens, graphics.preset, star, localSprite, graphics.pressure, graphics.modelScale);
  if (models && renderShipModels.calls) {
    renderLists.detail.triangles = renderShipModels.triangles;
    renderLists.detail.calls = renderShipModels.calls;
  }
  if (models) context.drawImage(models, region.left, region.top, region.right - region.left, region.bottom - region.top);
  if (!models || !renderShipModels.hasLocalHull) drawPilotProfile(context, localSprite, width / 2, height / 2);
  for (const station of visibleStations) {
    const { x, y, radius, label } = station;
    labels.fillStyle = station.color ?? "#a8ebff";
    labels.fillText(label, x, y + radius + 15);
  }

  for (const alien of aliens) {
    if (alien.charging) {
      const { x, y, radius, angle } = alien;
      const heading = -angle - Math.PI / 2;
      context.save();
      if (alien.cryonite) drawIceWindup(context, alien, time);
      context.strokeStyle = alien.cryonite ? "#92ebff" : "#a0ffbd";
      context.globalAlpha = .7 + .25 * Math.sin(time / 55);
      context.lineWidth = 2;
      context.beginPath();
      context.arc(x, y, radius + 5, heading - .65, heading + .65);
      context.stroke();
      context.restore();
    }
    if (alien.variant && (!models || !alien.hasModel)) drawShell(context, alien, time);
    drawNoctilStatus(alien, time);
  }

  // Preview only: never change a live player's speed, health or freeze deadline.
  if (previewCryonite && !localSprite.frozenUntil && localSprite.hp) {
    const dx = width / 2 - aliens[0].x;
    const dy = height / 2 - aliens[0].y;
    const age = demoTime - ICE.windup * 1000;
    const travel = Math.hypot(dx, dy) * 1000 / ICE.speed;
    if (age >= 0 && age < travel) {
      drawIceBolt(context, aliens[0].x + dx * age / travel, aliens[0].y + dy * age / travel, Math.atan2(dy, dx), age);
    } else if (age >= travel) {
      const elapsed = age - travel;
      if (elapsed < 480) drawIceBurst(context, width / 2, height / 2, elapsed / 480);
      drawFrozenHull(context, localSprite, width / 2, height / 2, ICE.duration - elapsed, true);
    }
  }
  const slimeVisible = drawSlimeCharges(width / 2 - localSprite.x, height / 2 - localSprite.y, time, view);
  const noctilBurstVisible = drawNoctilBursts(context, noctilBursts, width / 2 - localSprite.x, height / 2 - localSprite.y, time, view);
  frontier.drawMine(context, width / 2 - localSprite.x, height / 2 - localSprite.y, time);
  const lootVisible = drawSpaceLoot(width / 2 - localSprite.x, height / 2 - localSprite.y, width, height, time);
  if (welding) drawRepairBeams(context, entries, view.bursts?.combat, time);
  const lasersVisible = drawLaserShots(context, laserEffects, width / 2 - localSprite.x,
    height / 2 - localSprite.y, time, (shot) => {
      const shooter = visiblePlayers.get(shot.shooterId);
      if (!shooter?.hp) return shot;
      const entry = renderLists.ships.get(shooter);
      const cached = entry?.frame === time && entry.targetX === shot.targetX && entry.targetY === shot.targetY &&
        shooter[WEAPON_MOUNTS[shot.slotIndex].field] === shot.modelId && entry.aim[shot.slotIndex];
      const { muzzle } = cached || (shot.aim = laserAim(shooter.heading, shot.slotIndex, shot.modelId,
        shot.targetX - shooter.x, shot.targetY - shooter.y, shooter.model, shot.aim));
      const point = shot.point ??= {};
      point.x = shooter.x + muzzle.x;
      point.y = shooter.y + muzzle.y;
      return point;
    }, view);

  const missilesVisible = drawMissiles(context, missileSprites, missileImpacts,
    width / 2 - localSprite.x, height / 2 - localSprite.y, time, view);

  let showShield = false;
  for (const { sprite, x, y } of entries) {
    const shield = SHIELD_MODELS[sprite.shieldModel];
    if (!shield || sprite.shield <= 0) continue;
    drawShieldShell(context, shield, x, y, time, entries.length >= 8 ? view.bursts?.shields : undefined);
    showShield = true;
  }
  view.bursts?.flush(context, width, height, view.particleStep);

  for (const { sprite, x, y } of entries) {
    if (sprite.frozenUntil) drawFrozenHull(context, sprite, x, y, sprite.frozenUntil - simulationTime);
    const color = party.isAlly(sprite.id) ? PARTY_COLOR :
      sprite.hostile ? HOSTILE_NAME_COLOR : sprite.labelColor ?? (sprite.local ? "#7ee8ff" : "#fff");
    const shield = SHIELD_MODELS[sprite.shieldModel];
    const textY = y + (shield && sprite.shield > 0 ? shield.radius + 15 : 42);
    if (entries.length >= 12 && entries.length <= 128 && labelScale <= 2 &&
        !sprite.local && sprite.id !== selectionId) {
      nicknames.draw(labels, sprite.nickname, color, x, textY, labelScale);
    } else {
      labels.fillStyle = color;
      labels.fillText(sprite.nickname, x, textY, 108);
    }
    if (sprite.hp < sprite.maxHp) {
      labels.fillStyle = "#0a1224";
      labels.fillRect(x - 19, textY + 4, 38, 3);
      labels.fillStyle = "#ff7587";
      labels.fillRect(x - 19, textY + 4, 38 * sprite.hp / sprite.maxHp, 3);
    }
  }
  return visibleStations.length > 0 || aliens.length > 0 || meteors.length > 0 || rockBreaking || showShield || slimeVisible ||
    noctilBurstVisible || lootVisible || lasersVisible || missilesVisible ||
    entries.some(({ sprite }) => sprite.model !== "pirate");
}

function drawHeartStatus(ctx, { x, y, radius, hp, maxHp, nickname }, frenzy) {
  const color = frenzy ? "#e1aeff" : "#a6efff";
  ctx.save();
  ctx.translate(x, y + radius + 13);
  ctx.fillStyle = "#071428ee";
  ctx.beginPath();
  ctx.roundRect(-97, -14, 194, 35, 7);
  ctx.fill();
  ctx.font = "600 12px system-ui";
  ctx.fillStyle = color;
  ctx.fillText(`${nickname} · ${frenzy ? "ЯРОСТЬ" : "БОСС"}`, 0, -1);
  ctx.fillStyle = "#293b56";
  ctx.fillRect(-87, 7, 119, 5);
  ctx.fillStyle = color;
  ctx.fillRect(-87, 7, 119 * hp / maxHp, 5);
  ctx.font = "10px system-ui";
  ctx.fillText(`${hp} / ${maxHp}`, 61, 13);
  ctx.restore();
}

function drawNoctilStatus(alien, time) {
  const { x, y, radius, hatch, matriarch, summoning } = alien;
  if (summoning || hatch < 1) {
    const progress = summoning ? (time % 630) / 630 : hatch;
    context.save();
    context.strokeStyle = MATRIARCH_COLOR;
    context.globalAlpha = (1 - progress) * .78;
    context.lineWidth = summoning ? 2.5 : 1.5;
    context.beginPath();
    context.arc(x, y, radius * (summoning ? 1 : .55) + (radius * .42 + 8) * progress, 0, Math.PI * 2);
    context.stroke();
    context.restore();
  }
  if (alien.heart) {
    const frenzy = alien.hp <= alien.maxHp / 2;
    drawHeartStatus(labels, alien, frenzy);
    return;
  }
  const labelY = y + radius + 14;
  labels.fillStyle = alien.variant ? alien.variant.color : alien.cryonite ? "#9fddff" : matriarch ? MATRIARCH_COLOR : HOSTILE_NAME_COLOR;
  labels.fillText(alien.nickname, x, labelY);
  if (!matriarch && !alien.variant?.boss) return;
  labels.fillStyle = "#231a2b";
  labels.fillRect(x - 49, labelY + 6, 98, 4);
  labels.fillStyle = MATRIARCH_COLOR;
  labels.fillRect(x - 49, labelY + 6, 98 * alien.hp / alien.maxHp, 4);
  if (summoning) {
    labels.fillStyle = "#ffc2b2";
    labels.fillText("Призывает выводок", x, y - radius - 14);
  }
}

function drawSpaceLoot(originX, originY, width, height, time) {
  let visible = false;
  for (const [id, { x, y, item, anomalyUntil }] of spaceLoot ?? []) {
    if (lootPickups.has(id)) continue;
    const screenX = originX + x;
    const screenY = originY + y;
    if (screenX < -22 || screenY < -22 || screenX > width + 22 || screenY > height + 22) continue;
    visible = true;
    const phase = time / 950 + x;
    if (anomalyUntil) drawAnomalySignal(context, screenX, screenY, time);
    context.save();
    context.translate(screenX, screenY + .45 * Math.sin(phase));
    paintResource(item, context, phase);
    context.restore();
  }
  for (const [id, effect] of lootPickups) {
    const age = Math.max(0, time - effect.startedAt);
    if (age >= LOOT_PICKUP_MS) {
      lootPickups.delete(id);
      continue;
    }
    const ship = visiblePlayers.get(effect.pilotId);
    const x = originX + effect.x;
    const y = originY + effect.y;
    const shipX = originX + (ship?.x ?? effect.shipX);
    const shipY = originY + (ship?.y ?? effect.shipY);
    if (!segmentVisible(x, y, shipX, shipY, 36, width, height)) continue;
    const paint = (ctx, phase) => paintResource(effect.item, ctx, phase);
    drawLootPickup(context, x, y, shipX, shipY, age, time / 950 + effect.x, paint);
    visible = true;
  }
  return visible;
}

function drawSlimeCharges(originX, originY, time, view) {
  let visible = false;
  if (!slimeCharges.size && !slimeImpacts.length) return false;
  context.save();
  for (const { x, y, heading, age, ice } of slimeCharges.values()) {
    if (age < 0 || !circleVisible(x + originX, y + originY, ice ? 48 : 32, view.width, view.height)) continue;
    visible = true;
    if (ice) {
      drawIceBolt(context, x + originX, y + originY, heading, age);
      continue;
    }
    const launch = Math.min(1, age / 90);
    context.save();
    context.translate(originX + x, originY + y);
    context.rotate(heading);
    context.globalAlpha = launch;
    context.scale(.56 + .44 * launch, .78 + .22 * launch);
    const wobble = Math.sin(age / 110) * .65;
    const body = context.createRadialGradient(2, -2, 0, -2, 1, 15);
    body.addColorStop(0, "#b2f2edc9");
    body.addColorStop(.27, "#5cbebdc9");
    body.addColorStop(.58, "#237789e0");
    body.addColorStop(1, "#134e6300");
    context.fillStyle = body;
    context.beginPath();
    context.moveTo(-16, wobble);
    context.bezierCurveTo(-9, -1, -8, -5 + wobble, -1, -5.5);
    context.bezierCurveTo(5, -7, 9, -3, 8, 1);
    context.bezierCurveTo(8, 6, 1, 7, -4, 5 - wobble);
    context.quadraticCurveTo(-9, 2, -16, wobble);
    context.fill();
    context.strokeStyle = "#6bc9c982";
    context.lineWidth = .8;
    context.stroke();
    context.strokeStyle = "#d5fff5bc";
    context.beginPath();
    context.moveTo(-1, -3.5);
    context.quadraticCurveTo(3, -5, 5, -2.5);
    context.stroke();
    for (let drop = 0; drop < 3; drop++) {
      context.fillStyle = drop === 0 ? "#69bbc0a8" : "#438c9b73";
      context.beginPath();
      context.ellipse(-19 - drop * 4, Math.sin(time / 88 + drop * 2.1) * (2 + drop),
        1.8 - drop * .35, 1.1 - drop * .2, 0, 0, 2 * Math.PI);
      context.fill();
    }
    context.restore();
  }
  for (let i = slimeImpacts.length - 1; i >= 0; i--) {
    const { x, y, heading, startedAt } = slimeImpacts[i];
    if (time < startedAt) continue;
    const progress = Math.max(0, (time - startedAt) / 480);
    if (progress >= 1) {
      slimeImpacts.splice(i, 1);
      continue;
    }
    if (!circleVisible(x + originX, y + originY, 52, view.width, view.height)) continue;
    visible = true;
    if (slimeImpacts[i].ice) {
      drawIceBurst(context, x + originX, y + originY, progress, view.particleStep, view.bursts);
      continue;
    }
    const spread = 1 - (1 - progress) ** 2;
    context.save();
    context.translate(originX + x, originY + y);
    context.rotate(heading);
    context.globalAlpha = (1 - progress) ** 1.3;
    context.scale(.5 + spread, .5 + spread);
    context.fillStyle = "#348b9988";
    context.strokeStyle = "#80cfd197";
    context.lineWidth = .8;
    context.beginPath();
    context.moveTo(-6, -3);
    context.bezierCurveTo(-12, -7, -2, -6, 2, -5);
    context.bezierCurveTo(9, -7, 11, -1, 6, 2);
    context.bezierCurveTo(6, 7, 1, 5, -3, 4);
    context.bezierCurveTo(-9, 5, -10, 0, -6, -3);
    context.fill();
    context.stroke();
    context.restore();
    context.globalAlpha = (1 - progress) ** 1.4;
    for (let index = 0; index < 11; index += view.particleStep) {
      const angle = heading + (index - 5) * .36;
      const distance = 4 + spread * (7 + (index * 13) % 23);
      const dropX = originX + x + Math.cos(angle) * distance;
      const dropY = originY + y + Math.sin(angle) * distance + 8 * progress ** 2;
      context.fillStyle = index % 2 ? "#458e9c" : "#78c6c7";
      context.beginPath();
      context.ellipse(dropX, dropY, (1.4 + (index % 3) * .65) * (1 - progress / 2),
        (1 + (index % 2) * .4) * (1 - progress / 2), angle, 0, 2 * Math.PI);
      context.fill();
    }
  }
  context.restore();
  return visible;
}

function beltAsteroidRotation(id, time, out = []) {
  const seed = Number(id);
  const phase = seed * 1.9;
  const speed = .00013 + (seed % 7) * .000012;
  const spin = time * speed * (seed % 2 ? -1 : 1);
  const wobble = phase + time * speed * 1.4;
  out[0] = .24 + .22 * Math.sin(wobble);
  out[1] = phase + spin;
  out[2] = -.23 + .22 * Math.cos(wobble);
  return out;
}

function drawPortalAsteroid(paint, { x, y, radius, rotation }, time) {
  paint.save();
  paint.translate(x, y);
  paint.rotate(rotation?.[2] ?? time / 4600);
  paint.scale(radius, radius);
  const shade = paint.createLinearGradient(-.55, -.8, .73, .62);
  shade.addColorStop(0, "#a19888");
  shade.addColorStop(.55, "#62584d");
  shade.addColorStop(1, "#32302f");
  paint.fillStyle = shade;
  paint.beginPath();
  paint.moveTo(-.81, -.39);
  paint.lineTo(-.33, -.86);
  paint.lineTo(.45, -.73);
  paint.lineTo(.95, -.14);
  paint.lineTo(.67, .62);
  paint.lineTo(-.14, .77);
  paint.lineTo(-.94, .35);
  paint.closePath();
  paint.fill();
  paint.restore();
}

window.render_game_to_text = () => JSON.stringify({
  mode: !stationDock.hidden ? "station" : !planetSurface.hidden ? "planet" : world.hidden ? "menu" : "world",
  coordinates: "Origin at top left, x right, y down",
  worldSize,
  sun: worldSize ? sunPosition(worldSize) : undefined,
  planet: worldSize ? currentPlanet(performance.now()) : undefined,
  freightStation: worldSize ? celestialTargets(performance.now())[2] : undefined,
  meteorites: [...meteoriteSprites.values()],
  flightDestination: flightRoute.at(-1),
  flightRoute,
  selectionId,
  cameraZoom,
  damageNumbers,
  pirateShip,
  noctils: [...wildNoctils.values()],
  missiles: [...missileSprites.values()],
  players: [...visiblePlayers.values()],
});
const serverUrl = import.meta.env.VITE_COLYSEUS_URL;
const endpoint = serverUrl ? new URL(serverUrl, window.location.origin).href :
  (import.meta.env.DEV ? "http://localhost:2567" : "");

const sessionKey = `mmo-session:${endpoint}`;
const pilotKey = `mmo-pilot:${endpoint}`;

async function restoreRoom(token) {
  if (!token) return null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await client.reconnect(token);
    } catch {
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 220));
    }
  }
  return null;
}
const client = endpoint ? new Client(endpoint) : null;

if (!client) {
  button.disabled = true;
  status.textContent = "Адрес игрового сервера пока не настроен.";
}

nicknameInput.addEventListener("input", () => nicknameInput.setCustomValidity(""));

menu.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (button.disabled) return;

  const nickname = nicknameInput.value.trim();
  if (!nickname) {
    nicknameInput.setCustomValidity("Введите ник.");
    nicknameInput.reportValidity();
    return;
  }

  gameAudio.unlock();
  await connect(nickname);
});

function offerReconnect(nickname, token) {
  reconnectFailed(() => connect(nickname, token), () => {
    sessionStorage.removeItem(sessionKey);
    sessionStorage.removeItem(pilotKey);
    hideReconnect();
    nicknameInput.focus();
  });
}

async function connect(nickname, reconnectionToken) {
  if (reconnectionToken) showReconnect();
  const restoring = Boolean(reconnectionToken || nickname === sessionStorage.getItem(pilotKey));
  button.disabled = true;
  nicknameInput.disabled = true;
  status.textContent = restoring ? "Восстанавливаем сессию…" : "Подключение…";

  try {
    if (!await prepareWorldRenderers()) {
      hideReconnect();
      status.textContent = "Для игры нужен WebGL 2.0. Включите аппаратное ускорение браузера и попробуйте снова.";
      nicknameInput.disabled = false;
      button.disabled = false;
      return;
    }
    const restored = await restoreRoom(reconnectionToken);
    const room = restored ?? (!reconnectionToken && nickname && await joinAccount(client, nickname));
    if (!room) throw new Error("No character to restore.");
    if (nickname) sessionStorage.setItem(pilotKey, nickname);
    const saveToken = () => sessionStorage.setItem(sessionKey, room.reconnectionToken);
    saveToken();
    room.reconnection.minUptime = 0;
    room.onReconnect(() => {
      if (activeRoom !== room) return;
      // Colyseus updates its token just after dispatching onReconnect.
      queueMicrotask(saveToken);
      market.tradeResult("");
      hideReconnect();
    });
    room.onMessage("market:history", market.history);
    room.onMessage("market:result", ({ error }) => {
      if (activeRoom === room) market.tradeResult(error);
    });
    room.onMessage("laser:shots", (shots) => {
      if (activeRoom !== room) return;
      receiveLaserShots(laserEffects, shots, performance.now());
      for (const shot of shots) {
        gameAudio.play(shot.model === "ion" ? "prism" : "laser", shot, localSprite);
        if (shot.explosion) gameAudio.play("explosion", shot.explosion, localSprite);
      }
      if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("missile:launch", (position) => {
      if (activeRoom === room) gameAudio.play("launch", position, localSprite);
    });
    room.onMessage("missile:impacts", (impacts) => {
      if (activeRoom !== room) return;
      const time = performance.now();
      for (const impact of impacts) {
        addImpact(missileImpacts, impact, time);
        gameAudio.play(impact.explosion ? "explosion" : "impact", impact.explosion ?? impact, localSprite);
      }
      if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("ship:explosion", (explosion) => {
      if (activeRoom !== room) return;
      addImpact(missileImpacts, explosion, performance.now(), explosion);
      gameAudio.play("explosion", explosion, localSprite);
    });
    room.onMessage("noctil:death", (position) => {
      if (activeRoom !== room || world.hidden) return;
      wildNoctils.delete(position.id);
      noctilBursts.push(createNoctilBurst(position, performance.now()));
      gameAudio.play("explosion", position, localSprite);
      if (!frame) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("meteorite:impact", (impact) => {
      if (activeRoom !== room || world.hidden) return;
      const received = performance.now();
      const rock = meteoriteSprites.get(impact.id);
      const hasServerTime = serverClockOffset !== undefined && Number.isFinite(impact.simulationMs);
      if (rock && hasServerTime) {
        sampleMotion(rock, impact, impact.simulationMs);
        rock.removeAt = impact.simulationMs;
      }
      const time = hasServerTime ? Math.max(received, impact.simulationMs + serverClockOffset + MOTION_BUFFER_MS) : received;
      meteoriteImpacts.push({ ...impact, radius: rock?.radius ?? impact.radius, time });
      gameAudio.play("impact", impact, localSprite);
      if (!frame) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("solar:hit", () => {
      if (activeRoom !== room) return;
      solarHitAt = performance.now();
      gameAudio.play("heat");
      if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("slime:impact", (impact) => {
      if (activeRoom !== room) return;
      const now = performance.now();
      const useServerTime = serverClockOffset !== undefined && Number.isFinite(impact.simulationMs);
      const charge = slimeCharges.get(impact.id);
      if (charge && useServerTime) {
        sampleMotion(charge, impact, impact.simulationMs);
        charge.removeAt = impact.simulationMs;
      } else {
        slimeCharges.delete(impact.id);
      }
      const startedAt = useServerTime ? Math.max(now, impact.simulationMs + serverClockOffset + MOTION_BUFFER_MS) : now;
      slimeImpacts.push({ ...impact, startedAt });
      if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("loot:beam", (effect) => {
      if (activeRoom !== room || world.hidden) return;
      lootPickups.set(effect.id, { ...effect, startedAt: performance.now() });
      if (!frame) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("pirate:call", message => {
      if (activeRoom === room) pirateCall.open(message);
    });
    room.onMessage("pirate:error", message => {
      if (activeRoom === room) pirateCall.error(message);
    });
    room.onMessage("pirate:end", message => {
      if (activeRoom === room) pirateCall.end(message);
    });
    room.onMessage("outpost:result", message => {
      if (activeRoom !== room) return;
      outposts.result();
      showFlightNotice(message);
    });
    room.onMessage("loot:notice", (message) => {
      if (activeRoom !== room) return;
      showFlightNotice(message);
    });
    room.onMessage("damage:number", (message) => {
      if (activeRoom !== room) return;
      const time = performance.now();
      for (const hit of Array.isArray(message) ? message : [message]) {
        addDamageNumber(damageNumbers, hit, time);
        if (hit.shield) gameAudio.play("shield", hit, localSprite);
        if (hit.hull && hit.incoming) gameAudio.play("hull", hit, localSprite);
      }
      if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("flight:route", (update) => {
      if (activeRoom !== room) return;
      const route = Array.isArray(update) ? update : update.route;
      if (flightPointer?.steering && !Array.isArray(update)) flightPointer.constrained = update.constrained;
      flightRoute = route;
      if (!route.length) galaxyDestination = undefined;
      if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("flight:notice", (message) => {
      if (activeRoom !== room) return;
      galaxyDestination = undefined;
      showFlightNotice(message);
      if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("security:notice", (message) => {
      if (activeRoom === room) showFlightNotice(message);
    });
    room.onMessage("gate:jump", (jump) => {
      if (activeRoom !== room) return;
      showFlightNotice("Прыжок выполнен");
      const gate = worldTopology().gateById.get(jump.sourceId);
      if (gate && localSprite && !world.hidden && world.width && world.height) {
        const image = document.createElement("canvas");
        image.width = world.width;
        image.height = world.height;
        image.getContext("2d").drawImage(world, 0, 0);
        const receivedAt = performance.now();
        const localAtExit = Math.hypot(localSprite.x - jump.x, localSprite.y - jump.y) < 500;
        jumpTransition = { ...jump, image, receivedAt, startedAt: localAtExit ? receivedAt : undefined,
          centerX: localAtExit ? .5 : .5 + (gate.x - localSprite.x) * cameraZoom / world.clientWidth,
          centerY: localAtExit ? .5 : .5 + (gate.y - localSprite.y) * cameraZoom / world.clientHeight,
          roll: Math.atan2(gate.exitY, gate.exitX) };
      }
      stopSteering();
      if (!OUTPOSTS.has(selectionId)) selectionId = undefined;
      clearHover();
      if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
    });
    room.onDrop(() => {
      if (activeRoom !== room) return;
      showReconnect(room.reconnection);
      pirateCall.reset();
      outposts.reset();
      gameAudio.setInGame(false);
      stopSteering();
      flightRoute = [];
      galaxyDestination = undefined;
      pendingTravelTarget = undefined;
      selectionId = undefined;
    });
    activeRoom = room;
    frontier.bind(room);
    hideReconnect();
    showAccount(room);
    monitorConnection(room);
    bindNetwork(room);
    inventoryPanel.bind(room);
    chat.bind(room);
    menu.hidden = true;
    status.textContent = "";
    orbitSeconds = -1;
    serverClockOffset = undefined;
    previousFrame = undefined;

    let partiesAvailable, lastPhase, lastDock, lastName;
    let initialState = true;
    let nextWarmup = 0, warmContacts = 0;
    graphics.reset();
    room.onStateChange((state) => {
      const localPlayer = state.players.get(room.sessionId);
      if (!localPlayer) return;
      const repairAvailable = typeof localPlayer.repairDroid === "boolean";
      // The first repair-droid release already supported parties, before the server advertised them.
      const supportsParties = state.partiesEnabled ?? repairAvailable;
      if (supportsParties !== partiesAvailable) {
        partiesAvailable = supportsParties;
        party.bind(partiesAvailable ? room : null);
      }
      party.updatePlayers(state.players);
      market.setEquipmentAvailability(repairAvailable, state.missileShopEnabled === true);
      if (jumpTransition && jumpTransition.startedAt === undefined &&
          Math.hypot(localPlayer.x - jumpTransition.x, localPlayer.y - jumpTransition.y) < 500) {
        jumpTransition.startedAt = performance.now();
      }
      worldSize = state.size;
      if (orbitSeconds !== state.orbitSeconds) {
        orbitSeconds = state.orbitSeconds;
        orbitSampleAt = performance.now();
      }
      const received = performance.now();
      // Don't wait three seconds when a whole wing enters the interest area.
      const incoming = state.players.size >= warmContacts + 8;
      if (received >= nextWarmup || (incoming && received >= nextWarmup - 2750)) {
        warmContacts = state.players.size;
        const sector = closestSystem(worldTopology().systems, localPlayer);
        renderShipModels.prewarm(localPlayer, state.players, state.wildNoctils ?? [], state.meteorites, sector);
        nextWarmup = received + 3000;
      }
      const sampleAt = typeof state.simulationMs === "number" ? state.simulationMs : received;
      if (typeof state.simulationMs === "number") {
        const observedOffset = received - sampleAt;
        serverClockOffset = serverClockOffset === undefined || Math.abs(observedOffset - serverClockOffset) > 1000
          ? observedOffset : serverClockOffset + Math.max(-4, Math.min(1, (observedOffset - serverClockOffset) * .1));
      }
      if (state.missiles) syncMissiles(missileSprites, state.missiles, sampleAt);
      if (state.meteorites) syncMeteorites(state.meteorites, sampleAt);
      if (state.slimeCharges) syncSlimeCharges(state.slimeCharges, sampleAt);
      spaceLoot = state.spaceLoot;
      for (const id of wildNoctils.keys()) {
        const key = id.slice("npc:noctil:".length);
        if (!state.wildNoctils?.get(key)?.hp) wildNoctils.delete(id);
      }
      for (const [key, wild] of state.wildNoctils ?? []) {
        const id = `npc:noctil:${key}`;
        if (!wild.hp) continue;
        const noctil = wildNoctils.get(id) ?? {
          id, nickname: NOCTIL_VARIANTS[wild.kind]?.name ?? NOCTIL_NAME, alien: true, hostile: true,
          kind: wild.kind, phaseOffset: (Number(key) || 0) * .43, hatchedAt: wild.hatchedAt ?? sampleAt,
        };
        if (wild.kind === FROST_HEART && wild.strikeAt) {
          noctil.strikeAt = wild.strikeAt;
          noctil.frostX = wild.frostX;
          noctil.frostY = wild.frostY;
          noctil.triple = wild.triple;
        }
        noctil.radius = wild.radius;
        noctil.hp = wild.hp;
        noctil.charging = wild.charging;
        noctil.summoning = wild.summoning;
        noctil.maxHp = wild.maxHp;
        sampleMotion(noctil, wild, sampleAt);
        wildNoctils.set(id, noctil);
      }
      const pirate = state.pirate;
      if (pirate) {
        pirateShip ??= {
          id: "npc:pirate",
          x: pirate.x, y: pirate.y, heading: pirate.heading,
          nickname: "Ржавый Клык", hoverLabel: "Пират · Ржавый Клык",
          model: "pirate", hostile: true,
        };
        copyHull(pirateShip, pirate);
        sampleMotion(pirateShip, pirate, sampleAt);
      }

      for (const id of visiblePlayers.keys()) {
        const player = state.players.get(id);
        if (id !== room.sessionId && (!player?.online || player.landing === "landed" || player.landing === "landing")) {
          visiblePlayers.delete(id);
        }
      }
      for (const [id, player] of state.players) {
        if (id !== room.sessionId && (!player.online || player.landing === "landed" || player.landing === "landing")) continue;
        const existing = visiblePlayers.get(id);
        const sprite = existing ?? {
          id,
          x: player.x,
          y: player.y,
          heading: player.heading ?? 0,
          nickname: player.nickname,
          local: id === room.sessionId,
        };
        sprite.engineModel = player.engineModel;
        sprite.secondaryEngineModel = player.secondaryEngineModel;
        sprite.online = player.online;
        sprite.repairDroid = player.repairDroid;
        sprite.frozenUntil = player.frozenUntil;
        if (sprite.local && (sprite !== localSprite || sprite.model !== player.model)) preloadShipProfile(player.model);
        if (!existing || sprite.model !== player.model || sprite.faction !== player.faction ||
            sprite.viewerFaction !== localPlayer.faction || sprite.nickname !== player.nickname) {
          sprite.faction = player.faction;
          sprite.viewerFaction = localPlayer.faction;
          sprite.nickname = player.nickname;
          sprite.model = player.model;
          const patrol = player.model === PATROL_HULL || id.startsWith("npc:patrol:");
          sprite.friendly = !sprite.local && sameFaction(localPlayer.faction, player.faction);
          sprite.hostile = player.faction === PIRATE_FACTION || rivalFaction(localPlayer.faction, player.faction);
          const faction = FACTIONS[player.faction];
          sprite.hoverLabel = faction ? `${player.nickname} · ${faction.name} · ${sprite.local ? "Вы" : sprite.friendly ? "Союзник" : "Противник"}`
            : sprite.hostile ? `Пират · ${player.nickname}` : undefined;
          sprite.labelColor = sprite.friendly ? "#82e5a5" : patrol ? "#7ee8ff" : undefined;
        }
        const resetMotion = (sprite.hp === 0 && player.hp > 0) ||
          (sprite.landing === "landed" && player.landing === "launching") ||
          (player.x - sprite.x) ** 2 + (player.y - sprite.y) ** 2 > 1000 ** 2;
        if (resetMotion) sprite.thrustUntil = 0;
        copyHull(sprite, player);
        sampleMotion(sprite, player, sampleAt, resetMotion);
        if (!existing) visiblePlayers.set(id, sprite);
        if (sprite.local) {
          if (player.attackTarget && sprite.attackTarget !== player.attackTarget) gameAudio.play("attack");
          localSprite = sprite;
        }
        sprite.attackTarget = player.attackTarget;
        sprite.landing = player.landing;
        sprite.dockTarget = player.dockTarget;
        if (resetMotion || !repairDroidDeployed(sprite)) resetRepairDroidFlight(sprite);
      }
      const alive = localPlayer.hp !== 0;
      if (recovery.hidden !== alive) recovery.hidden = alive;
      if (!localPlayer.hp) {
        jumpTransition = undefined;
        outposts.reset();
        stopSteering();
        flightRoute = [];
        galaxyDestination = undefined;
        pendingTravelTarget = undefined;
        selectionId = undefined;
      }
      if (lastName !== localPlayer.nickname) {
        lastName = localPlayer.nickname;
        inventoryPanel.setPilot(lastName);
      }
      const phaseChanged = initialState || lastPhase !== localPlayer.landing || lastDock !== localPlayer.dockTarget;
      if (phaseChanged || localPlayer.landing === "landed") {
        market.updateQuotes(localPlayer.landing === "landed" ? localPlayer.dockTarget : undefined, state.tradeMarkets);
      }
      if (phaseChanged) {
        showDockPhase(localPlayer.landing, localPlayer.dockTarget);
        lastPhase = localPlayer.landing;
        lastDock = localPlayer.dockTarget;
        initialState = false;
      }
      gameAudio.setInGame(true);
      if (!world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
    });
    room.onLeave((code, reason) => {
      if (activeRoom !== room) return;
      pirateCall.reset();
      outposts.reset();
      jumpTransition = undefined;
      portalViews.clear();
      gameAudio.setInGame(false);
      stopSteering();
      laserEffects.length = 0;
      missileImpacts.length = 0;
      missileSprites.clear();
      meteoriteSprites.clear();
      meteoriteImpacts.length = 0;
      const interrupted = code === CloseCode.FAILED_TO_RECONNECT || room.reconnection.isReconnecting;
      if (!interrupted) {
        hideReconnect();
        sessionStorage.removeItem(sessionKey);
        sessionStorage.removeItem(pilotKey);
      }
      status.textContent = code === CloseCode.WITH_ERROR && reason?.includes("not registered")
        ? "Клиент и сервер используют разные версии игры."
        : "Соединение закрыто.";
      world.hidden = true;
      planetSurface.hidden = true;
      stationDock.hidden = true;
      recovery.hidden = true;
      landingTransition.hidden = true;
      world.classList.remove("landing-zoom");
      clearHover();
      for (const { window: mapWindow, cache } of maps) {
        mapWindow.setAvailable(false);
        cache.bounds = undefined;
        cache.background = undefined;
      }
      activeRoom = undefined;
      frontier.bind();
      pendingTravelTarget = undefined;
      selectionId = undefined;
      targetStatus.hidden = true;
      flightEta.hidden = true;
      combatHud.hidden = true;
      solarHitAt = -Infinity;
      damageNumbers.length = 0;
      inventoryPanel.bind(null);
      market.reset();
      chat.bind(null);
      party.bind(null);
      quests.setTrackerAvailable(false);
      quests.update(undefined);
      cancelAnimationFrame(frame);
      frame = 0;
      visiblePlayers.clear();
      renderLists.detail = {};
      renderLists.region = {};
      nicknames.reset();
      localSprite = undefined;
      flightRoute = [];
      galaxyDestination = undefined;
      pirateShip = undefined;
      wildNoctils.clear();
      spaceLoot = undefined;
      lootPickups.clear();
      lootNotice.hidden = true;
      clearTimeout(lootNoticeTimer);
      slimeCharges.clear();
      slimeImpacts.length = 0;
      noctilBursts.length = 0;
      menu.hidden = false;
      nicknameInput.disabled = false;
      button.disabled = false;
      if (interrupted) offerReconnect(nickname, room.reconnectionToken);
    });
  } catch (error) {
    if (reconnectionToken) offerReconnect(nickname, reconnectionToken);
    const message = accountError(error);
    if (message !== undefined) status.textContent = message;
    else {
      status.textContent = restoring
        ? "Сессия завершилась. Введите ник, чтобы начать игру."
        : "Не удалось подключиться. Попробуйте ещё раз.";
    }
    nicknameInput.disabled = false;
    button.disabled = false;
  }
}

const savedToken = client && sessionStorage.getItem(sessionKey);
const savedPilot = client && sessionStorage.getItem(pilotKey);
if (savedToken) void connect(savedPilot, savedToken);
