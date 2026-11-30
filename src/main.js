import { WEAPON_TRAINING_ALIEN, WEAPON_TRAINING_ALIEN_NAME } from "../shared/inventory.js";
import { drawGalaxyMap, drawLocationGrid, setupMapWindow } from "./minimap-window.js";
import { createStarLayers } from "./starfield.js";
import { setupChat } from "./chat.js";
import { Client } from "@colyseus/sdk";
import { engineModel, LASER_MODELS, MISSILE_MODEL, SHIELD_MODELS, WEAPON_MODELS, WEAPON_MOUNTS } from "../shared/equipment.js";
import { drawShieldShell } from "./shield-effect.js";
import { SHIP_SPRITE_SIZE as SHIP_SIZE, laserAim, pirateExhaustOffsets } from "../shared/ship-geometry.js";
import { drawLaserShots, receiveLaserShots } from "./laser-effect.js";
import { drawMissiles, syncMissiles } from "./missile-effect.js";
import { interpolateMotion, MOTION_BUFFER_MS, sampleMotion } from "./motion.js";
import { drawMeteoriteBreakups, drawMeteoriteWake } from "./meteorite-effect.js";
import { setupInventory } from "./inventory.js";
import { setupPlanetMarket } from "./planet-market.js";
import { setupQuests } from "./quests.js";
import { addDamageNumber, drawDamageNumbers } from "./damage-numbers.js";
import { createGameAudio } from "./game-audio.js";
import { advanceFlight, FLIGHT_TICK_MS } from "../shared/flight.js";
import spaceshipUrl from "./spaceship.webp";
import capsuleProfileUrl from "./capsule-profile.webp";
import pirateAtlasUrl from "./pirate-directions.webp";
import {
  FREIGHT_STATION_RADIUS, PLANET_ORBIT_RADIUS, PLANET_RADIUS, SUN_HEAT_RADIUS, SUN_RADIUS,
  freightStationPosition, planetPosition, sunPosition,
} from "../shared/world.js";
import { SUN_GLOW_SCALE, createSunRenderer } from "./sun.js";
import shipFrames from "./ship-frames.json";
import planetUrl from "./spawn-planet.webp";
import stationFallbackUrl from "./lumena-freight-station.webp";
import trainingAlienFallbackUrl from "./noctil-fallback.webp";
import { createPlanetRenderer } from "./planet.js";

const menu = document.querySelector("#menu");
const nicknameInput = document.querySelector("#nickname");
const button = document.querySelector("#join");
const status = document.querySelector("#status");
const world = document.querySelector("#world");
const inventoryDialog = document.querySelector("#inventory");
const MODAL_FRAME_MS = 1000 / 30;
const landingTransition = document.querySelector("#landing-transition");
const planetSurface = document.querySelector("#planet-surface");
const launchButton = document.querySelector("#dock-launch");
const stationDock = document.querySelector("#station-dock");
const objectTooltip = document.querySelector("#object-tooltip");
const objectName = document.querySelector("#object-name");
const objectHealth = document.querySelector("#object-health");
const flightHelp = document.querySelector("#flight-help");
const targetStatus = document.querySelector("#target-status");
const fullscreenButton = document.querySelector("#fullscreen");
const audioButton = document.querySelector("#sound-toggle");
const gameAudio = createGameAudio(audioButton);
const SHIP_FRAME_SIZE = 112;
const SHIP_FRAME_COLUMNS = 8;
const SHIP_FRAME_STEP = 2 * Math.PI / shipFrames.length;
const SHIP_HIT_RADIUS = 32;

async function toggleFullscreen() {
  if (document.fullscreenElement) {
    await document.exitFullscreen();
  } else {
    await document.documentElement.requestFullscreen();
  }
}

if (document.fullscreenEnabled) {
  fullscreenButton.hidden = false;
  const requestFullscreenChange = () => toggleFullscreen().catch(console.warn);
  fullscreenButton.addEventListener("click", requestFullscreenChange);
  document.addEventListener("keydown", (event) => {
    if (!world.hidden && !event.repeat && !event.ctrlKey && !event.altKey &&
        !event.metaKey && event.code === "KeyF" &&
        !event.target.closest?.("input, textarea, select, [contenteditable]")) requestFullscreenChange();
  });
  document.addEventListener("fullscreenchange", () => {
    const fullscreen = Boolean(document.fullscreenElement);
    fullscreenButton.textContent = fullscreen ? "Выйти из полноэкранного режима" : "На весь экран";
  });
}
const context = world.getContext("2d");
const minimap = createMap("#map-hud", "#minimap", "#minimap-open");
const worldMap = createMap("#world-map-hud", "#world-map", "#world-map-open",
  { initiallyOpen: false, range: 9800, maxWidth: 760 });
const maps = [minimap, worldMap];
const planet = new Image();
planet.addEventListener("load", () => {
  if (!world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
});
planet.src = planetUrl;
const trainingAlienFallback = new Image();
trainingAlienFallback.src = trainingAlienFallbackUrl;
const stationFallback = new Image();
stationFallback.addEventListener("load", () => {
  if (!world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
});
stationFallback.src = stationFallbackUrl;
let starLayers;
const ship = new Image();
ship.src = spaceshipUrl;
const capsuleProfile = new Image();
capsuleProfile.src = capsuleProfileUrl;
const pirateAtlas = new Image();
pirateAtlas.src = pirateAtlasUrl;
let activeRoom;
let frame = 0;
let renderPlanet;
let renderShipModels;

function prepareWorldRenderers() {
  if (starLayers) return;
  starLayers = createStarLayers(context);

  import("./ship-model.js")
    .then(({ createShipRenderer }) => createShipRenderer(SHIP_SIZE, { includeWorldModels: true }))
    .then((renderer) => {
      renderShipModels = renderer;
      if (renderer && !world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
    }).catch(console.warn);

  createPlanetRenderer().then((renderer) => {
    renderPlanet = renderer;
    if (renderer && !world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
  }).catch(console.warn);
}
const visiblePlayers = new Map();
let localSprite;
let worldSize;
let orbitSeconds = 0;
let orbitSampleAt = 0;
let serverClockOffset;
let previousFrame;
let renderSun;

function currentPlanet(time) {
  const elapsed = serverClockOffset === undefined
    ? orbitSeconds * 1000 + Math.max(0, time - orbitSampleAt)
    : Math.max(0, time - serverClockOffset - MOTION_BUFFER_MS);
  return planetPosition(worldSize, elapsed);
}
const chat = setupChat();
const market = setupPlanetMarket(() => activeRoom?.send("inventory:get"));
const quests = setupQuests(
  (type, message) => activeRoom?.send(type, message),
  (item, button) => inventoryPanel.inspectItem(item, button),
);
const inventoryPanel = setupInventory(() => {
  stopSteering();
  clearHover();
}, (snapshot) => {
  market.update(snapshot);
  quests.update(snapshot);
}, (message) => {
  market.showError(message);
  quests.showError(message);
});
let flightRoute = [];
let solarHitAt = -Infinity;
const damageNumbers = [];
const laserEffects = [];
const missileSprites = new Map();
const meteoriteSprites = new Map();
const meteoriteImpacts = [];
const missileImpacts = [];
let testShip;
let pirateShip;
let trainingAlien;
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
  for (const sprite of [testShip, pirateShip, ...visiblePlayers.values()]) {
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

function celestialTargets(time) {
  const planet = currentPlanet(time);
  const sun = sunPosition(worldSize);
  return [
    { ...planet, id: "planet", radius: PLANET_RADIUS, label: "Люмена · Дружелюбная" },
    { ...sun, id: "sun", radius: SUN_RADIUS, label: "Веспар", description: "Опасная зона · тепловой урон" },
    {
      ...freightStationPosition(planet, sun), id: "freight-station",
      radius: FREIGHT_STATION_RADIUS, label: "Грузовая станция Люмены",
    },
  ];
}

function syncMeteorites(state, time) {
  for (const [id, sprite] of meteoriteSprites) {
    if (!state.has(id) && sprite.removeAt === undefined) meteoriteSprites.delete(id);
  }
  for (const [id, rock] of state) {
    let sprite = meteoriteSprites.get(id);
    if (!sprite || sprite.removeAt !== undefined || Math.hypot(sprite.targetX - rock.x, sprite.targetY - rock.y) > 100) {
      sprite = {
        id: `meteorite:${id}`, x: rock.x, y: rock.y, meteorite: true,
        nickname: "Малый метеорит",
      };
      meteoriteSprites.set(id, sprite);
    }
    sampleMotion(sprite, rock, time);
    sprite.radius = rock.radius;
    sprite.hp = rock.hp;
    sprite.maxHp = rock.maxHp;
    sprite.vx = rock.vx;
    sprite.vy = rock.vy;
  }
}

function targetAt(x, y, bodies) {
  const ship = shipAt(x, y) ?? [...meteoriteSprites.values()].find((rock) =>
    rock.hp && Math.hypot(x - rock.x, y - rock.y) <= rock.radius);
  if (ship) return shipTarget(ship);
  if (trainingAlien?.hp && Math.hypot(x - trainingAlien.x, y - trainingAlien.y) <= trainingAlien.radius) {
    return shipTarget(trainingAlien);
  }
  return bodies.find((body) => Math.hypot(x - body.x, y - body.y) <= body.radius);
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
  const body = bodies.find(({ id }) => id === selectionId);
  if (body) return body;
  const selected = combatEntity(selectionId);
  if (selected?.hp) return shipTarget(selected);
}

function combatEntity(id) {
  return id === WEAPON_TRAINING_ALIEN ? trainingAlien
    : id === "npc:pirate" ? pirateShip
    : id === "npc:test" ? testShip
    : id?.startsWith("missile:") ? missileSprites.get(id.slice(8))
    : id?.startsWith("meteorite:") ? meteoriteSprites.get(id.slice("meteorite:".length))
    : visiblePlayers.get(id);
}

function isCombatTarget(target) {
  return Boolean(target?.ship && !target.ship.local && target.ship.owner !== activeRoom?.sessionId);
}

function showDockPhase(phase, destination) {
  const landed = phase === "landed";
  const landing = phase === "landing";
  const launching = phase === "launching";
  const atStation = destination === "freight-station";
  const panel = atStation ? stationDock : planetSurface;
  const opening = landed && panel.hidden;
  const leavingDock = !landed && (!planetSurface.hidden || !stationDock.hidden);
  landingTransition.classList.toggle("station-approach", atStation);
  if (landing && landingTransition.hidden) {
    landingTransition.querySelector("p").textContent =
      atStation ? "Стыковка с грузовой станцией" : "Вход в атмосферу Люмены";
  }
  landingTransition.hidden = !landing;
  planetSurface.hidden = !landed || atStation;
  stationDock.hidden = !landed || !atStation;
  world.hidden = landed;
  world.classList.toggle("landing-zoom", landing);
  for (const { window: mapWindow } of maps) mapWindow.setAvailable(!landing && !landed);
  flightHelp.hidden = landing || landed || launching;
  if (landing || landed || launching) {
    stopSteering();
    clearHover();
    targetStatus.hidden = true;
  }
  if (landed) {
    cancelAnimationFrame(frame);
    frame = 0;
    gameAudio.setThrust(false);
  }
  quests.setLocation(landed ? destination : undefined);
  quests.setTrackerAvailable(!landing);
  if (opening) {
    launchButton.disabled = false;
    inventoryPanel.openServices(destination);
  }
  if (leavingDock) inventoryPanel.close();
}

launchButton.addEventListener("click", () => {
  if (localSprite?.landing !== "landed") return;
  launchButton.disabled = true;
  activeRoom?.send(localSprite.dockTarget === "freight-station" ? "station:launch" : "planet:launch");
});

function selectTarget(id) {
  if (selectionId === id) return;
  if (selectionId) activeRoom?.send("attack", "");
  selectionId = id;
  if (id) gameAudio.play("select");
  if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
}

function viewToWorld(pointer) {
  const bounds = world.getBoundingClientRect();
  return {
    x: localSprite.x + (pointer.x - bounds.left - bounds.width / 2) / cameraZoom,
    y: localSprite.y + (pointer.y - bounds.top - bounds.height / 2) / cameraZoom,
  };
}

world.addEventListener("contextmenu", (event) => event.preventDefault());
world.addEventListener("wheel", (event) => {
  if (!activeRoom || !localSprite || world.hidden || localSprite.landing === "landing") return;
  event.preventDefault();
  const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? world.clientHeight : 1;
  targetCameraZoom = Math.max(0.55, Math.min(1.85, targetCameraZoom * Math.exp(-event.deltaY * units * 0.0014)));
  if (!frame) frame = requestAnimationFrame(drawWorld);
}, { passive: false });

document.addEventListener("keydown", (event) => {
  if (!activeRoom || event.defaultPrevented || event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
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
      event.target.closest?.("button")) return;
  if (event.code === "Escape" && selectionId) {
    selectTarget(undefined);
    return;
  }
  if (event.code !== "Space") return;
  event.preventDefault();
  const target = selectedTarget(celestialTargets(performance.now()));
  if (isCombatTarget(target)) {
    activeRoom.send("attack", target.id);
  }
});

function canNavigate() {
  return activeRoom && localSprite?.hp && (!localSprite.landing || localSprite.landing === "approach");
}

function selectNavigationTarget(id) {
  selectTarget(id);
  if (id === "planet") activeRoom.send("planet:land");
  if (id === "freight-station") activeRoom.send("station:dock");
}

function setDestination(x, y, direct = false) {
  activeRoom.send("move", {
    x: Math.max(0, Math.min(worldSize, x)),
    y: Math.max(0, Math.min(worldSize, y)),
    direct,
  });
}

let flightPointer;
let steeringTimer;

function steerTowardPointer() {
  if (!activeRoom || !localSprite?.hp || !flightPointer) return;

  const point = viewToWorld(flightPointer);
  setDestination(point.x, point.y, flightPointer.direct);
}

function stopSteering() {
  clearInterval(steeringTimer);
  flightPointer = undefined;
}

world.addEventListener("pointerdown", (event) => {
  if (!canNavigate() || !event.isPrimary || event.button !== 0 || flightPointer) return;
  const point = viewToWorld({ x: event.clientX, y: event.clientY });
  const target = targetAt(point.x, point.y, celestialTargets(performance.now()));
  if (target && !event.shiftKey) {
    selectNavigationTarget(target.id);
    return;
  }

  flightPointer = { id: event.pointerId, x: event.clientX, y: event.clientY, direct: event.shiftKey };
  world.setPointerCapture(event.pointerId);
  steerTowardPointer();
  steeringTimer = setInterval(steerTowardPointer, 65);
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

  if (event.pointerId !== flightPointer?.id) return;
  flightPointer.x = event.clientX;
  flightPointer.y = event.clientY;
});

for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  world.addEventListener(type, (event) => {
    if (event.pointerId === flightPointer?.id) stopSteering();
  });
}
function clearHover() {
  hoverPointer = undefined;
  objectTooltip.hidden = true;
  if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
}

world.addEventListener("pointerleave", clearHover);
window.addEventListener("blur", () => {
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
  const mapWindow = setupMapWindow(panel, canvas, openButton, () => {
    cache.lastDraw = -Infinity;
    if (localSprite && !world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
  }, options);
  canvas.addEventListener("click", (event) => {
    if (!activeRoom || event.button !== 0 || mapWindow.hidden) return;
    if (mapWindow.mode === "galaxy") {
      mapWindow.selectMarkerAt(event.clientX, event.clientY);
      return;
    }
    if (!canNavigate() || !cache.bounds) return;
    const targetId = event.shiftKey ? undefined : mapWindow.selectMarkerAt(event.clientX, event.clientY);
    if (targetId) {
      selectNavigationTarget(targetId);
      return;
    }
    const { left, top, width, height } = canvas.getBoundingClientRect();
    const { left: worldLeft, top: worldTop, range } = cache.bounds;
    setDestination(
      worldLeft + (event.clientX - left) * range / width,
      worldTop + (event.clientY - top) * range / height,
      event.shiftKey,
    );
  });
  return { canvas, context: canvas.getContext("2d"), window: mapWindow, cache };
}

function drawMap(map, viewWidth, viewHeight, planetX, planetY, sun, station, missileRange, time) {
  const { window: mapWindow, canvas, context: mapContext, cache } = map;
  if (mapWindow.hidden) return;
  const galaxy = mapWindow.mode === "galaxy";
  if (galaxy ? cache.lastDraw !== -Infinity :
      cache.bounds && cache.zoom === cameraZoom && cache.missileRange === missileRange && time - cache.lastDraw < 33) return;
  const size = canvas.clientWidth;
  if (!size) return;
  cache.lastDraw = time;
  const pixels = Math.max(1, Math.round(size * Math.min(devicePixelRatio, 2)));
  if (canvas.width !== pixels || canvas.height !== pixels) canvas.width = canvas.height = pixels;
  mapContext.setTransform(pixels / size, 0, 0, pixels / size, 0, 0);
  if (galaxy) {
    cache.bounds = undefined;
    mapWindow.setMarkers(drawGalaxyMap(mapContext, size, mapWindow.zoom));
    return;
  }
  cache.zoom = cameraZoom;
  cache.missileRange = missileRange;
  const range = Math.min(mapWindow.zoom, worldSize);
  const left = Math.max(0, Math.min(worldSize - range, localSprite.x - range / 2));
  const top = Math.max(0, Math.min(worldSize - range, localSprite.y - range / 2));
  const scale = size / range;
  cache.bounds = { left, top, range };
  const markers = [];
  const mark = (entity, radius, label = entity.label ?? entity.nickname) => {
    const x = (entity.x - left) * scale;
    const y = (entity.y - top) * scale;
    if (x >= 0 && x < size && y >= 0 && y < size) markers.push({ id: entity.id, x, y, radius: Math.max(7, radius), label });
  };

  const showContacts = map === minimap;
  mapContext.clearRect(0, 0, size, size);
  drawStarLayers(mapContext, size, size, localSprite.x, localSprite.y, showContacts ? .42 : .55);
  drawLocationGrid(mapContext, size, left, top, scale);
  mapContext.strokeStyle = "#8ea8d466";
  mapContext.strokeRect(
    (localSprite.x - viewWidth / 2 - left) * scale,
    (localSprite.y - viewHeight / 2 - top) * scale,
    viewWidth * scale,
    viewHeight * scale,
  );
  const sunX = (sun.x - left) * scale;
  const sunY = (sun.y - top) * scale;
  mapContext.strokeStyle = "#ffc48455";
  mapContext.beginPath();
  mapContext.arc(sunX, sunY, PLANET_ORBIT_RADIUS * scale, 0, Math.PI * 2);
  mapContext.stroke();
  mapContext.strokeStyle = "#ff875bc0";
  mapContext.beginPath();
  mapContext.arc(sunX, sunY, SUN_HEAT_RADIUS * scale, 0, Math.PI * 2);
  mapContext.stroke();
  mapContext.fillStyle = "#ffad4b";
  mapContext.beginPath();
  mapContext.arc(sunX, sunY, Math.max(2, SUN_RADIUS * scale), 0, Math.PI * 2);
  mapContext.fill();
  mark(sun, SUN_RADIUS * scale, "Веспар · Звезда");
  mapContext.fillStyle = "#ad84da";
  mapContext.beginPath();
  mapContext.arc((planetX - left) * scale, (planetY - top) * scale, Math.max(2, PLANET_RADIUS * scale), 0, Math.PI * 2);
  mapContext.fill();
  mark({ id: "planet", x: planetX, y: planetY }, PLANET_RADIUS * scale, "Люмена · Планета");
  mapContext.fillStyle = "#71e4ff";
  mapContext.fillRect((station.x - left) * scale - 3, (station.y - top) * scale - 3, 6, 6);
  mark(station, 7);
  mapContext.fillStyle = "#baaa97";
  for (const rock of meteoriteSprites.values()) {
    mapContext.fillRect((rock.x - left) * scale - 1.5, (rock.y - top) * scale - 1.5, 3, 3);
    if (rock.hp) mark(rock, rock.radius * scale);
  }
  if (trainingAlien?.hp) {
    const x = (trainingAlien.x - left) * scale;
    const y = (trainingAlien.y - top) * scale;
    mapContext.strokeStyle = "#7af2ec";
    mapContext.beginPath();
    mapContext.moveTo(x, y - 5);
    mapContext.lineTo(x + 5, y);
    mapContext.lineTo(x, y + 5);
    mapContext.lineTo(x - 5, y);
    mapContext.closePath();
    mapContext.stroke();
    mark(trainingAlien, trainingAlien.radius * scale);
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

  if (flightRoute.length) {
    mapContext.save();
    mapContext.strokeStyle = "#8ee9ffd9";
    mapContext.lineWidth = 1.2;
    mapContext.setLineDash([3, 4]);
    mapContext.beginPath();
    mapContext.moveTo((localSprite.x - left) * scale, (localSprite.y - top) * scale);
    for (const point of flightRoute) mapContext.lineTo((point.x - left) * scale, (point.y - top) * scale);
    mapContext.stroke();
    mapContext.setLineDash([]);
    const destination = flightRoute.at(-1);
    mapContext.beginPath();
    mapContext.arc((destination.x - left) * scale, (destination.y - top) * scale, 3, 0, 2 * Math.PI);
    mapContext.stroke();
    mapContext.restore();
  }

  if (showContacts && testShip?.hp) {
    mapContext.fillStyle = "#ffc07a";
    mapContext.fillRect((testShip.x - left) * scale - 2, (testShip.y - top) * scale - 2, 4, 4);
    mark(testShip, 7);
  }

  if (showContacts && pirateShip?.hp) {
    mapContext.fillStyle = "#ff7587";
    mapContext.beginPath();
    mapContext.arc((pirateShip.x - left) * scale, (pirateShip.y - top) * scale, 2.5, 0, Math.PI * 2);
    mapContext.fill();
    mark(pirateShip, 7);
  }

  for (const player of visiblePlayers.values()) {
    if (!player.hp || (!showContacts && !player.local)) continue;
    const x = (player.x - left) * scale;
    const y = (player.y - top) * scale;
    mapContext.fillStyle = player.local ? "#7ee8ff" : "#fff";
    mapContext.fillRect(x - 2, y - 2, 4, 4);
    mark(player, 7);
  }
  const selection = selectionId && markers.find(({ id }) => id === selectionId);
  if (selection) {
    mapContext.save();
    mapContext.lineWidth = 1.4;
    mapContext.strokeStyle = localSprite.attackTarget === selectionId ? "#ff7587" : "#7fe7ff";
    mapContext.beginPath();
    mapContext.arc(selection.x, selection.y, selection.radius + 2, 0, 2 * Math.PI);
    mapContext.stroke();
    mapContext.restore();
  }
  mapWindow.setMarkers(markers);
}
function drawEngineFlames(time, nozzles, heading, [outer, inner]) {
  for (const [nozzleX, nozzleY] of nozzles) {
    const length = 15 + 4 * Math.sin(time / 32 + nozzleX * SHIP_SIZE);
    context.save();
    context.translate(nozzleX * SHIP_SIZE, nozzleY * SHIP_SIZE);
    context.rotate(heading);

    context.fillStyle = outer;
    context.beginPath();
    context.moveTo(-2.8, 0);
    context.quadraticCurveTo(-4, 7, 0, length);
    context.quadraticCurveTo(4, 7, 2.8, 0);
    context.fill();

    context.fillStyle = inner;
    context.beginPath();
    context.moveTo(-1.6, 0);
    context.quadraticCurveTo(-2.3, 4, 0, length * 0.6);
    context.quadraticCurveTo(2.3, 4, 1.6, 0);
    context.fill();
    context.restore();
  }
}
function interpolateShip(player, time, motionTime) {
  if (interpolateMotion(player, motionTime)) player.thrustUntil = time + 70;
  return time < (player.thrustUntil ?? 0);
}

function drawStarLayers(target, width, height, x, y, opacity = 1) {
  target.save();
  target.globalAlpha = opacity;
  for (const { pattern, speed, size } of starLayers) {
    const offsetX = (width / 2 - x * speed) % size;
    const offsetY = (height / 2 - y * speed) % size;
    pattern.setTransform(new DOMMatrix().translateSelf(offsetX, offsetY));
    target.fillStyle = pattern;
    target.fillRect(0, 0, width, height);
  }
  target.restore();
}

function drawWorld(time) {
  if (inventoryDialog.open && previousFrame !== undefined && time - previousFrame < MODAL_FRAME_MS - 1) {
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
  const deviceRatio = Math.min(devicePixelRatio, 1.5);
  const ratio = deviceRatio * cameraZoom;
  const pixelWidth = Math.round(viewWidth * deviceRatio);
  const pixelHeight = Math.round(viewHeight * deviceRatio);
  if (world.width !== pixelWidth || world.height !== pixelHeight) {
    world.width = pixelWidth;
    world.height = pixelHeight;
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  const motionTime = time - (serverClockOffset ?? 0) - MOTION_BUFFER_MS;
  let animating = cameraZoom !== targetCameraZoom;
  if (pirateShip && interpolateShip(pirateShip, time, motionTime)) animating = true;
  for (const player of visiblePlayers.values()) {
    if (interpolateShip(player, time, motionTime)) animating = true;
  }
  for (const [id, rock] of meteoriteSprites) {
    if (motionTime >= (rock.removeAt ?? Infinity)) meteoriteSprites.delete(id);
    else interpolateMotion(rock, motionTime);
  }
  for (const missile of missileSprites.values()) interpolateMotion(missile, motionTime);
  gameAudio.setThrust(Boolean(localSprite.hp && time < (localSprite.thrustUntil ?? 0)));
  const centerX = width / 2;
  const centerY = height / 2;
  drawStarLayers(context, width, height, localSprite.x, localSprite.y);

  const bodies = celestialTargets(time);
  const [planetTarget, sun, station] = bodies;
  const sunX = centerX + sun.x - localSprite.x;
  const sunY = centerY + sun.y - localSprite.y;
  const glowRadius = SUN_RADIUS * SUN_GLOW_SCALE;
  const sunVisible = sunX + glowRadius > 0 && sunX - glowRadius < width &&
    sunY + glowRadius > 0 && sunY - glowRadius < height;
  if (sunVisible) {
    renderSun ??= createSunRenderer();
    renderSun(context, sunX, sunY, SUN_RADIUS, time);
    animating = true;
  }

  const { x: planetX, y: planetY } = planetTarget;
  const planetLeft = centerX + planetX - localSprite.x - PLANET_RADIUS;
  const planetTop = centerY + planetY - localSprite.y - PLANET_RADIUS;
  const diameter = PLANET_RADIUS * 2;
  if (planetLeft < width && planetTop < height &&
      planetLeft + diameter > 0 && planetTop + diameter > 0) {
    const rotatingPlanet = renderPlanet?.(time, (sun.x - planetX) / PLANET_ORBIT_RADIUS,
      (planetY - sun.y) / PLANET_ORBIT_RADIUS);
    if (rotatingPlanet || planet.naturalWidth) {
      context.drawImage(rotatingPlanet ?? planet, planetLeft, planetTop, diameter, diameter);
      animating = true;
    }
  }
  const target = localSprite.landing === "landing" ? undefined : selectedTarget(bodies);
  const showRanges = isCombatTarget(target);
  const missileRange = showRanges && !target.ship.missile &&
    WEAPON_MOUNTS.some(({ field }) => localSprite[field] === "missile") ? MISSILE_MODEL.range : 0;
  for (const map of maps) drawMap(map, width, height, planetX, planetY, sun, station, missileRange, time);
  if (showRanges) drawWeaponRanges(centerX, centerY, missileRange);
  context.font = "13px system-ui";
  context.textAlign = "center";
  if (drawShips(time, width, height, ratio, station)) animating = true;
  drawFlightPath(centerX, centerY);
  if (!target) selectionId = undefined;
  targetStatus.hidden = !target;
  if (target) {
    const attacking = localSprite.attackTarget === target.id;
    const label = `${attacking ? "Атака" : "Цель"} · ${target.label}`;
    if (targetStatus.textContent !== label) targetStatus.textContent = label;
    if (!target.description) drawSelection(target, centerX, centerY, attacking);
  }
  drawObjectHover(centerX, centerY, bodies);
  if (drawSolarHeat(time, width, height, sun)) animating = true;
  if (drawDamageNumbers(context, damageNumbers, centerX - localSprite.x, centerY - localSprite.y,
    width, height, time)) animating = true;
  frame = animating ? requestAnimationFrame(drawWorld) : 0;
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
    if (weapon === MISSILE_MODEL && !missileRange) continue;
    if (!weapon || weapon.range > edge || drawn.has(weapon.range)) continue;
    drawn.add(weapon.range);
    context.strokeStyle = weapon.color;
    context.beginPath();
    context.arc(centerX, centerY, weapon.range, 0, Math.PI * 2);
    context.stroke();
  }
  context.restore();
}

function drawSelection(target, centerX, centerY, attacking) {
  context.strokeStyle = attacking ? "#ff7587" : "#7fe7ff";
  context.lineWidth = 2 / cameraZoom;
  context.beginPath();
  context.arc(centerX + target.x - localSprite.x, centerY + target.y - localSprite.y,
    target.radius + (target.ship?.missile ? 3 : 9), 0, Math.PI * 2);
  context.stroke();
}

function drawSolarHeat(time, width, height, sun) {
  const distance = Math.hypot(localSprite.x - sun.x, localSprite.y - sun.y);
  const depth = localSprite.hp ? Math.max(0, 1 - distance / SUN_HEAT_RADIUS) : 0;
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

function drawFlightPath(centerX, centerY) {
  const waypoint = flightRoute[0];
  if (!waypoint) return;
  const destination = flightRoute.at(-1);

  const path = {
    x: localSprite.x, y: localSprite.y, heading: localSprite.heading,
    engineModel: localSprite.engineModel, model: localSprite.model,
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
  for (let i = 0; i < 60; i++) {
    const arrived = advanceFlight(path, waypoint, FLIGHT_TICK_MS / 1000, worldSize);
    if (arrived || i % 2 === 0) context.lineTo(originX + path.x, originY + path.y);
    if (arrived) break;
  }
  for (const point of flightRoute) context.lineTo(originX + point.x, originY + point.y);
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

function modelRegion(width, height, ratio, ships, missiles, meteors, station, alien) {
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

  for (const ship of ships) include(ship, 64);
  for (const missile of missiles) include(missile, 36);
  for (const meteor of meteors) include(meteor, meteor.radius * 3);
  if (station) include(station, station.radius * 1.5);
  if (alien) include(alien, alien.radius * 1.5);

  // Round to physical pixel tiles so moving objects don't reallocate the canvas each frame.
  const tile = 128 / ratio;
  left = Math.max(0, Math.floor(left / tile) * tile);
  right = Math.min(width, Math.ceil(right / tile) * tile);
  top = Math.max(0, Math.floor(top / tile) * tile);
  bottom = Math.min(height, Math.ceil(bottom / tile) * tile);
  if (left >= right || top >= bottom) return;
  return { left, right, top, bottom };
}

function drawShips(time, width, height, ratio, station) {
  const entries = [];
  const firingAt = new Map();
  for (const shot of laserEffects) {
    if (time - shot.time < 120) firingAt.set(shot.shooterId, { x: shot.targetX, y: shot.targetY });
  }
  const addVisibleShip = (sprite) => {
    if (!sprite.hp) return;
    const x = width / 2 + (sprite.x - localSprite.x);
    const y = height / 2 + (sprite.y - localSprite.y);
    if (x >= -64 && y >= -64 && x <= width + 64 && y <= height + 64) {
      const target = firingAt.get(sprite.id) ?? combatEntity(sprite.attackTarget);
      const aim = WEAPON_MOUNTS.map(({ field }, slot) => (
        Object.hasOwn(LASER_MODELS, sprite[field])
          ? laserAim(sprite.heading, slot, sprite[field], target && target.x - sprite.x,
            target && target.y - sprite.y, sprite.model)
          : undefined
      ));
      entries.push({ sprite, x, y, aim });
    }
  };

  if (testShip) addVisibleShip(testShip);
  if (pirateShip) addVisibleShip(pirateShip);
  for (const player of visiblePlayers.values()) addVisibleShip(player);
  const projectiles = [];
  for (const missile of missileSprites.values()) {
    const x = width / 2 + missile.x - localSprite.x;
    const y = height / 2 + missile.y - localSprite.y;
    if (x >= -24 && y >= -24 && x <= width + 24 && y <= height + 24) {
      projectiles.push({ x, y, heading: missile.heading });
    }
  }
  const meteors = [];
  for (const [id, rock] of meteoriteSprites) {
    const x = width / 2 + rock.x - localSprite.x;
    const y = height / 2 + rock.y - localSprite.y;
    const r = rock.radius * 1.3;
    if (x >= -r && y >= -r && x <= width + r && y <= height + r) {
      meteors.push({ id, x, y, radius: rock.radius });
      drawMeteoriteWake(context, rock, id, x, y, time);
    }
  }
  const rockBreaking = drawMeteoriteBreakups(context, meteoriteImpacts, meteors, width, height,
    width / 2 - localSprite.x, height / 2 - localSprite.y, time);
  const stationX = width / 2 + station.x - localSprite.x;
  const stationY = height / 2 + station.y - localSprite.y;
  const r = station.radius;
  const visibleStation = stationX >= -r && stationY >= -r && stationX <= width + r && stationY <= height + r;
  const stationEntry = visibleStation ? { x: stationX, y: stationY, radius: r } : undefined;
  let alienEntry;
  if (trainingAlien?.hp) {
    const x = width / 2 + trainingAlien.x - localSprite.x;
    const y = height / 2 + trainingAlien.y - localSprite.y;
    const radius = trainingAlien.radius;
    if (x >= -radius && y >= -radius && x <= width + radius && y <= height + radius) {
      alienEntry = { x, y, radius, angle: time / 7600 };
    }
  }
  const region = renderShipModels && modelRegion(width, height, ratio, entries, projectiles, meteors, stationEntry, alienEntry);
  const models = region && renderShipModels(entries, width, height, ratio, time, projectiles, meteors, stationEntry, region, alienEntry);
  if (alienEntry && (!models || !renderShipModels.hasTrainingAlien()) && trainingAlienFallback.naturalWidth) {
    const { x, y, radius, angle } = alienEntry;
    const size = radius * 2.35;
    context.save();
    context.translate(x, y);
    context.rotate(-angle);
    context.drawImage(trainingAlienFallback, -size / 2, -size / 2, size, size);
    context.restore();
  }
  if (models) {
    context.drawImage(models, region.left, region.top, region.right - region.left, region.bottom - region.top);
  } else {
    for (const meteor of meteors) drawMeteoriteFallback(meteor, time);
    for (const { sprite, x, y, aim } of entries) {
      const angle = Math.round(sprite.heading / SHIP_FRAME_STEP) % shipFrames.length;
      const index = (angle + shipFrames.length) % shipFrames.length;
      const capsule = sprite.model === "capsule";
      const pirate = sprite.model === "pirate";
      const heading = capsule ? sprite.heading : index * SHIP_FRAME_STEP;
      const thrusting = time < (sprite.thrustUntil ?? 0);

      context.save();
      context.translate(x, y);
      if (pirate) {
        drawEngineFlames(time, pirateExhaustOffsets(heading), heading, ["#ff9c32", "#fff0a3"]);
      } else if (thrusting) {
        const nozzles = capsule ? [[-Math.sin(heading) * .21, Math.cos(heading) * .21]] : shipFrames[index];
        drawEngineFlames(time, nozzles, heading, engineModel(sprite.engineModel).exhaust);
      }
      if (capsule) {
        context.rotate(sprite.heading);
        if (capsuleProfile.naturalWidth) context.drawImage(capsuleProfile, -SHIP_SIZE / 2, -SHIP_SIZE / 2, SHIP_SIZE, SHIP_SIZE);
      } else {
        if (!pirate && !thrusting) context.rotate(Math.sin(time / 700 + sprite.x * 0.012) * 0.025);
        const frameX = (index % SHIP_FRAME_COLUMNS) * SHIP_FRAME_SIZE;
        const frameY = Math.floor(index / SHIP_FRAME_COLUMNS) * SHIP_FRAME_SIZE;
        const atlas = pirate ? pirateAtlas : ship;
        if (atlas.naturalWidth) context.drawImage(atlas, frameX, frameY, SHIP_FRAME_SIZE, SHIP_FRAME_SIZE,
          -SHIP_SIZE / 2, -SHIP_SIZE / 2, SHIP_SIZE, SHIP_SIZE);
      }
      context.restore();

      for (const [slot, weapon] of aim.entries()) {
        if (!weapon) continue;
        context.strokeStyle = "#253b53";
        context.lineWidth = 4;
        context.beginPath();
        context.moveTo(x + weapon.base.x, y + weapon.base.y);
        context.lineTo(x + weapon.muzzle.x, y + weapon.muzzle.y);
        context.stroke();
        context.fillStyle = LASER_MODELS[sprite[WEAPON_MOUNTS[slot].field]].color;
        context.fillRect(x + weapon.muzzle.x - 1, y + weapon.muzzle.y - 1, 2, 2);
      }
    }
  }
  if (visibleStation) {
    if (!models && stationFallback.naturalWidth) {
      const size = r * 15.2 / 6.4;
      context.drawImage(stationFallback, stationX - size / 2, stationY - size / 2, size, size);
    }
    context.fillStyle = "#a8ebff";
    context.fillText(station.label, stationX, stationY + r + 15);
  }

  if (alienEntry) {
    context.fillStyle = "#7af2ec";
    context.fillText(trainingAlien.nickname, alienEntry.x, alienEntry.y + alienEntry.radius + 14);
  }

  const lasersVisible = drawLaserShots(context, laserEffects, width / 2 - localSprite.x,
    height / 2 - localSprite.y, time, (shot) => {
      const shooter = visiblePlayers.get(shot.shooterId);
      if (!shooter?.hp) return shot;
      const { muzzle } = laserAim(shooter.heading, shot.slotIndex, shot.modelId,
        shot.targetX - shooter.x, shot.targetY - shooter.y, shooter.model);
      return { x: shooter.x + muzzle.x, y: shooter.y + muzzle.y };
    });

  let showShield = false;
  for (const { sprite, x, y } of entries) {
    const shield = SHIELD_MODELS[sprite.shieldModel];
    if (!shield || sprite.shield <= 0) continue;
    drawShieldShell(context, shield, x, y, time);
    showShield = true;
  }

  for (const { sprite, x, y } of entries) {
    context.fillStyle = sprite.labelColor ?? (sprite.local ? "#7ee8ff" : "#fff");
    const shield = SHIELD_MODELS[sprite.shieldModel];
    const textY = y + (shield && sprite.shield > 0 ? shield.radius + 15 : 42);
    context.fillText(sprite.nickname, x, textY, 108);
    if (sprite.hp < sprite.maxHp) {
      context.fillStyle = "#0a1224";
      context.fillRect(x - 19, textY + 4, 38, 3);
      context.fillStyle = "#ff7587";
      context.fillRect(x - 19, textY + 4, 38 * sprite.hp / sprite.maxHp, 3);
    }
  }
  const missilesVisible = drawMissiles(context, missileSprites, missileImpacts, width, height,
    width / 2 - localSprite.x, height / 2 - localSprite.y, time, !models);
  return visibleStation || Boolean(alienEntry) || meteors.length > 0 || rockBreaking || showShield || lasersVisible || missilesVisible ||
    entries.some(({ sprite }) => sprite.model !== "pirate");
}

function drawMeteoriteFallback({ x, y, radius, rotation }, time) {
  context.save();
  context.translate(x, y);
  context.rotate(rotation?.[2] ?? time / 4600);
  context.scale(radius, radius);
  const shade = context.createLinearGradient(-.55, -.8, .73, .62);
  shade.addColorStop(0, "#a19888");
  shade.addColorStop(.55, "#62584d");
  shade.addColorStop(1, "#32302f");
  context.fillStyle = shade;
  context.beginPath();
  context.moveTo(-.81, -.39);
  context.lineTo(-.33, -.86);
  context.lineTo(.45, -.73);
  context.lineTo(.95, -.14);
  context.lineTo(.67, .62);
  context.lineTo(-.14, .77);
  context.lineTo(-.94, .35);
  context.closePath();
  context.fill();
  context.restore();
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
  testShip,
  pirateShip,
  trainingAlien,
  missiles: [...missileSprites.values()],
  players: [...visiblePlayers.values()],
});
const endpoint = import.meta.env.VITE_COLYSEUS_URL ||
  (import.meta.env.DEV ? "http://localhost:2567" : "");

const sessionKey = `mmo-session:${endpoint}`;
const pilotKey = `mmo-pilot:${endpoint}`;

function joinCharacter(nickname) {
  const key = `mmo-character:${endpoint}:${nickname.normalize("NFC").toLowerCase()}`;
  let inventoryToken = localStorage.getItem(key);
  if (!inventoryToken) {
    inventoryToken = Array.from(crypto.getRandomValues(new Uint8Array(32)),
      (byte) => byte.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(key, inventoryToken);
  }
  return client.joinOrCreate("world", { nickname, inventoryToken });
}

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

async function connect(nickname, reconnectionToken) {
  prepareWorldRenderers();
  const restoring = Boolean(reconnectionToken || nickname === sessionStorage.getItem(pilotKey));
  button.disabled = true;
  nicknameInput.disabled = true;
  status.textContent = restoring ? "Восстанавливаем сессию…" : "Подключение…";

  try {
    await ship.decode();
    const restored = await restoreRoom(reconnectionToken);
    const room = restored ?? (nickname && await joinCharacter(nickname));
    if (!room) throw new Error("No character to restore.");
    if (nickname) sessionStorage.setItem(pilotKey, nickname);
    const saveToken = () => sessionStorage.setItem(sessionKey, room.reconnectionToken);
    saveToken();
    room.onReconnect(saveToken);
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
      missileImpacts.push(...impacts.map((impact) => ({ ...impact, time })));
      for (const impact of impacts) {
        gameAudio.play(impact.explosion ? "explosion" : "impact", impact.explosion ?? impact, localSprite);
      }
      if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("ship:explosion", (explosion) => {
      if (activeRoom !== room) return;
      missileImpacts.push({ explosion, time: performance.now() });
      gameAudio.play("explosion", explosion, localSprite);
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
      meteoriteImpacts.push({ ...impact, radius: rock?.radius, time });
      gameAudio.play("impact", impact, localSprite);
      if (!frame) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("solar:hit", () => {
      if (activeRoom !== room) return;
      solarHitAt = performance.now();
      gameAudio.play("heat");
      if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("damage:number", (hit) => {
      if (activeRoom !== room) return;
      addDamageNumber(damageNumbers, hit, performance.now());
      if (hit.shield) gameAudio.play("shield", hit, localSprite);
      if (hit.hull && hit.incoming) gameAudio.play("hull", hit, localSprite);
      if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
    });
    room.onMessage("flight:route", (route) => {
      if (activeRoom !== room) return;
      flightRoute = route;
      if (!frame && !world.hidden) frame = requestAnimationFrame(drawWorld);
    });
    room.onDrop(() => {
      gameAudio.setInGame(false);
      stopSteering();
      flightRoute = [];
      selectionId = undefined;
    });
    activeRoom = room;
    inventoryPanel.bind(room);
    chat.bind(room);
    menu.hidden = true;
    orbitSeconds = -1;
    serverClockOffset = undefined;
    previousFrame = undefined;

    room.onStateChange((state) => {
      const localPlayer = state.players.get(room.sessionId);
      if (!localPlayer) return;
      worldSize = state.size;
      if (orbitSeconds !== state.orbitSeconds) {
        orbitSeconds = state.orbitSeconds;
        orbitSampleAt = performance.now();
      }
      const received = performance.now();
      const sampleAt = typeof state.simulationMs === "number" ? state.simulationMs : received;
      if (typeof state.simulationMs === "number") {
        const observedOffset = received - sampleAt;
        serverClockOffset = serverClockOffset === undefined || Math.abs(observedOffset - serverClockOffset) > 1000
          ? observedOffset : serverClockOffset + Math.max(-4, Math.min(1, (observedOffset - serverClockOffset) * .1));
      }
      if (state.missiles) syncMissiles(missileSprites, state.missiles, sampleAt);
      if (state.meteorites) syncMeteorites(state.meteorites, sampleAt);
      const alien = state.trainingAlien;
      trainingAlien = alien?.hp ? {
        x: alien.x, y: alien.y, hp: alien.hp, maxHp: alien.maxHp, radius: alien.radius,
        id: WEAPON_TRAINING_ALIEN, nickname: WEAPON_TRAINING_ALIEN_NAME, alien: true,
      } : undefined;
      const stationShip = state.testShip;
      testShip = stationShip && {
        id: "npc:test",
        x: stationShip.x,
        y: stationShip.y,
        heading: stationShip.heading,
        nickname: "Тестовый корабль",
        labelColor: "#ffc07a",
      };

      if (testShip) copyHull(testShip, stationShip);

      const pirate = state.pirate;
      if (pirate) {
        pirateShip ??= {
          id: "npc:pirate",
          x: pirate.x, y: pirate.y, heading: pirate.heading,
          nickname: "Ржавый Клык", hoverLabel: "Пират · Ржавый Клык",
          model: "pirate", labelColor: "#ff7587",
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
        const sprite = visiblePlayers.get(id) ?? {
          id,
          x: player.x,
          y: player.y,
          heading: player.heading ?? 0,
          nickname: player.nickname,
          local: id === room.sessionId,
        };
        sprite.engineModel = player.engineModel;
        sprite.model = player.model;
        const resetMotion = (sprite.hp === 0 && player.hp > 0) || (sprite.landing === "landed" && player.landing === "launching");
        if (resetMotion) sprite.thrustUntil = 0;
        copyHull(sprite, player);
        sampleMotion(sprite, player, sampleAt, resetMotion);
        visiblePlayers.set(id, sprite);
        if (sprite.local) {
          if (player.attackTarget && sprite.attackTarget !== player.attackTarget) gameAudio.play("attack");
          localSprite = sprite;
        }
        sprite.attackTarget = player.attackTarget;
        sprite.landing = player.landing;
        sprite.dockTarget = player.dockTarget;
      }
      const hull = `Прочность ${localPlayer.hp}/${localPlayer.maxHp} · Щит ${Math.ceil(localPlayer.shield)}/${localPlayer.maxShield}`;
      const sun = sunPosition(worldSize);
      const overheating = Math.hypot(localPlayer.x - sun.x, localPlayer.y - sun.y) < SUN_HEAT_RADIUS;
      const approachStatus = localPlayer.dockTarget === "freight-station" ? " · Курс на станцию" : " · Курс на Люмену";
      const statusText = `${localPlayer.nickname} · ${hull} · Игроков: ${visiblePlayers.size}` +
        (localPlayer.hp ? (overheating ? " · Перегрев" : "") : " · Восстановление…") +
        (localPlayer.landing === "approach" ? approachStatus : "") +
        (localPlayer.landing === "launching" ? " · Взлёт" : "");
      if (status.textContent !== statusText) status.textContent = statusText;
      if (!localPlayer.hp) {
        stopSteering();
        flightRoute = [];
        selectionId = undefined;
      }
      inventoryPanel.setPilot(localPlayer.nickname);
      showDockPhase(localPlayer.landing, localPlayer.dockTarget);
      audioButton.hidden = false;
      gameAudio.setInGame(true);
      if (!world.hidden && !frame) frame = requestAnimationFrame(drawWorld);
    });
    room.onLeave(() => {
      gameAudio.setInGame(false);
      audioButton.hidden = true;
      stopSteering();
      laserEffects.length = 0;
      missileImpacts.length = 0;
      missileSprites.clear();
      meteoriteSprites.clear();
      meteoriteImpacts.length = 0;
      flightHelp.hidden = true;
      sessionStorage.removeItem(sessionKey);
      status.textContent = "Соединение закрыто.";
      world.hidden = true;
      planetSurface.hidden = true;
      stationDock.hidden = true;
      landingTransition.hidden = true;
      world.classList.remove("landing-zoom");
      clearHover();
      for (const { window: mapWindow, cache } of maps) {
        mapWindow.setAvailable(false);
        cache.bounds = undefined;
      }
      activeRoom = undefined;
      selectionId = undefined;
      targetStatus.hidden = true;
      solarHitAt = -Infinity;
      damageNumbers.length = 0;
      inventoryPanel.bind(null);
      chat.bind(null);
      quests.setTrackerAvailable(false);
      quests.update(undefined);
      cancelAnimationFrame(frame);
      frame = 0;
      visiblePlayers.clear();
      localSprite = undefined;
      flightRoute = [];
      testShip = undefined;
      pirateShip = undefined;
      trainingAlien = undefined;
      menu.hidden = false;
      nicknameInput.disabled = false;
      button.disabled = false;
    });
  } catch (error) {
    if (restoring) sessionStorage.removeItem(sessionKey);
    else console.error(error);
    status.textContent = restoring
      ? "Сессия завершилась. Введите ник, чтобы начать игру."
      : "Не удалось подключиться. Попробуйте ещё раз.";
    nicknameInput.disabled = false;
    button.disabled = false;
  }
}

const savedToken = client && sessionStorage.getItem(sessionKey);
const savedPilot = client && sessionStorage.getItem(pilotKey);
if (savedToken || savedPilot) void connect(savedPilot, savedToken);
