import { HABITATS } from "./frontier.js";
export const WORLD_SIZE = 655_360;
export const PLANET_RADIUS = 144;
export const FREIGHT_STATION_RADIUS = 104;
export const PIRATE_STATION_ID = "pirate-station";
export const PIRATE_FACTION = "pirate";
export const SUN_RADIUS = 700;
export const SUN_HEAT_RADIUS = 930;
export const PLANET_ORBIT_RADIUS = 4_100;
export const PLANET_ORBIT_MS = 60 * 60_000;
export const DESERT_PLANET_RADIUS = 111;
export const DESERT_ORBIT_RADIUS = 2_400;
const DESERT_ORBIT_MS = 27 * 60_000;
export const ASTEROID_FIELD_RADIUS = 2_650;
export const DEEP_RIFT_ID = "deep-field";
export const JUMP_GATE_RADIUS = 112;
export const JUMP_GATE_APERTURE_RADIUS = JUMP_GATE_RADIUS / 2;

const REMOTE_SYSTEMS = [
  {
    id: "nival", label: "Ниваль", offsetX: -162_000, offsetY: 282_000,
    color: "#83cfff", star: "Астер", radius: 580,
    planets: [
      { name: "Иней", color: "#86c3db", radius: 180, orbit: 1_650, period: 35, phase: .35 },
      { name: "Крион", color: "#8493cf", radius: 245, orbit: 3_450, period: 71, phase: 2.5 },
    ],
  },
  {
    id: "saffron", label: "Шафран", offsetX: 162_000, offsetY: 282_000,
    color: "#ffae69", star: "Гелиос", radius: 760,
    planets: [
      { name: "Сурик", color: "#d88a54", radius: 155, orbit: 1_850, period: 31, phase: -.6 },
      { name: "Агат", color: "#bd8792", radius: 275, orbit: 3_780, period: 82, phase: 2.8 },
    ],
  },
];

const MINING_SYSTEMS = [
  {
    id: "belt", fieldId: "frontier:field", label: "Дальний пояс",
    offsetX: 0, offsetY: 65_000, color: "#dfa66f",
    radius: ASTEROID_FIELD_RADIUS, noctils: 12,
    description: "Основная добыча · Титановый сплав",
    loot: [["alloy", 65], ["ironOre", 20], ["iridiumOre", 15]],
  },
  {
    id: "frost-belt", fieldId: "frontier:nival", label: "Инейный пояс",
    offsetX: -108_000, offsetY: 250_000, color: "#83cfff",
    radius: 1_380, asteroids: 22, noctils: 3,
    description: "Основная добыча · Кобальт",
    loot: [["cobaltOre", 65], ["iridiumOre", 25], ["ironOre", 10]],
  },
  {
    id: "copper-belt", fieldId: "frontier:saffron", label: "Медный разлом",
    offsetX: 108_000, offsetY: 250_000, color: "#e48359",
    radius: 1_380, asteroids: 18, noctils: 8,
    description: "Основная добыча · Медь",
    loot: [["copperOre", 65], ["ironOre", 25], ["alloy", 10]],
  },
  {
    id: DEEP_RIFT_ID, fieldId: "frontier:deep", label: "Глубокий разлом",
    offsetX: 0, offsetY: 188_000, color: "#d9aaee",
    radius: ASTEROID_FIELD_RADIUS, rich: true, asteroids: 22, noctils: 0,
    description: "Матриарх Ноктилов · Крупные астероиды · 100–208 HP",
    loot: [["alloy", 28], ["ironOre", 16], ["copperOre", 16], ["cobaltOre", 22], ["iridiumOre", 18]],
  },
  {
    id: "halo", fieldId: "frontier:halo", label: "Ореол",
    offsetX: 0, offsetY: 128_000, color: "#bc9aff",
    radius: 1500, asteroids: 20, noctils: 7,
    description: "Иридий · Выход в Глубокий разлом",
    loot: [["iridiumOre", 45], ["ironOre", 35], ["alloy", 20]],
  },
  {
    id: "zenith", fieldId: "frontier:zenith", label: "Зенит",
    offsetX: 90_000, offsetY: 100_000, color: "#9bbfff",
    radius: 1350, asteroids: 18, noctils: 4,
    description: "Железо · Переход к Шафрану",
    loot: [["ironOre", 55], ["cobaltOre", 25], ["copperOre", 20]],
  },
  {
    id: "veil", fieldId: "frontier:veil", label: "Вуаль",
    offsetX: -52_000, offsetY: 218_000, color: "#86f5df",
    radius: 1500, asteroids: 20, noctils: 7,
    description: "Иридий · Выход в Глубокий разлом",
    loot: [["iridiumOre", 45], ["cobaltOre", 35], ["alloy", 20]],
  },
  {
    id: "drift", fieldId: "frontier:drift", label: "Дрейф",
    offsetX: -121_000, offsetY: 160_000, color: "#74baff",
    radius: 1350, asteroids: 18, noctils: 4,
    description: "Железо · Переход к Люмене",
    loot: [["ironOre", 55], ["copperOre", 25], ["cobaltOre", 20]],
  },
  {
    id: "crucible", fieldId: "frontier:crucible", label: "Горнило",
    offsetX: 52_000, offsetY: 218_000, color: "#ff9563",
    radius: 1500, asteroids: 20, noctils: 7,
    description: "Иридий · Выход в Глубокий разлом",
    loot: [["iridiumOre", 45], ["copperOre", 35], ["alloy", 20]],
  },
  {
    id: "ochre", fieldId: "frontier:ochre", label: "Охра",
    offsetX: 0, offsetY: 294_000, color: "#ffd584",
    radius: 1350, asteroids: 18, noctils: 4,
    description: "Железо · Переход к Нивали",
    loot: [["ironOre", 55], ["alloy", 25], ["cobaltOre", 20]],
  },
];
const PIRATE_SYSTEM_ID = "quiet-harbor";
export const HOME_BELTS = { lumena: "belt", nival: "frost-belt", saffron: "copper-belt" };
export const FRONTIERS = {
  lumena: { inner: "halo", outer: "zenith", neighbor: "saffron" },
  nival: { inner: "veil", outer: "drift", neighbor: "lumena" },
  saffron: { inner: "crucible", outer: "ochre", neighbor: "nival" },
};
export const SYSTEM_CONNECTIONS = [
  ...Object.entries(HOME_BELTS),
  ...Object.entries(FRONTIERS).flatMap(([home, { inner, outer, neighbor }]) => [
    [HOME_BELTS[home], inner], [HOME_BELTS[home], outer], [inner, outer],
    [inner, DEEP_RIFT_ID], [outer, FRONTIERS[neighbor].inner],
  ]),
  ...HABITATS.map(({ entrance, id }) => [entrance, id]),
];

export function solarSystems(worldSize) {
  return [
    { id: "lumena", label: "Люмена", color: "#89ecf7",
      radius: SUN_RADIUS, heatRadius: SUN_HEAT_RADIUS, ...sunPosition(worldSize) },
    ...REMOTE_SYSTEMS.map((system) => ({
      ...system, x: worldSize / 2 + system.offsetX, y: worldSize / 2 + system.offsetY,
      heatRadius: system.radius + 230,
    })),
  ];
}

export function miningSystems(worldSize) {
  return MINING_SYSTEMS.map((system) => ({
    ...system, x: worldSize / 2 + system.offsetX, y: worldSize / 2 + system.offsetY,
    description: system.rich ? system.description : `${system.description} · 10–30 HP`,
  }));
}

export function pirateSystem(worldSize) {
  return {
    id: PIRATE_SYSTEM_ID, label: "Тихая гавань", kind: "pirate", color: "#f28a83", description: "Чёрный док",
    x: worldSize / 2 + 206_000, y: worldSize / 2 + 92_000,
  };
}

export function pirateStationPosition(worldSize) {
  const harbor = pirateSystem(worldSize);
  return {
    id: PIRATE_STATION_ID, label: "Чёрный док", color: "#ff916b", radius: 174,
    x: harbor.x + 330, y: harbor.y + 210,
  };
}

export function isStationDock(id) {
  return id === "station:nival" || id === "station:saffron" || id === "freight-station" || id === PIRATE_STATION_ID;
}

export function huntingSystems(worldSize) {
  return HABITATS.map(system => {
    const parent = MINING_SYSTEMS.find(field => field.id === system.entrance);
    return { ...system, x: worldSize / 2 + system.offsetX, y: worldSize / 2 + system.offsetY,
      entryX: parent.offsetX - system.offsetX, entryY: parent.offsetY - system.offsetY };
  });
}

export function travelSystems(worldSize) {
  return [...solarSystems(worldSize), ...miningSystems(worldSize), ...huntingSystems(worldSize), pirateSystem(worldSize)].map((system) => ({
    ...system, mapX: system.x / worldSize - .5, mapY: system.y / worldSize - .5,
  }));
}

export function closestSystem(systems, point) {
  const distance = (system) => (system.x - point.x) ** 2 + (system.y - point.y) ** 2;
  return systems.reduce((nearest, system) => distance(system) < distance(nearest) ? system : nearest);
}

export function systemRoute(from, to) {
  if (from === to) return [];
  const visited = new Set([from]);
  const pending = [[from]];
  for (const path of pending) {
    const current = path.at(-1);
    for (const [a, b] of SYSTEM_CONNECTIONS) {
      const next = a === current ? b : b === current ? a : undefined;
      if (!next || visited.has(next)) continue;
      const route = [...path, next];
      if (next === to) return route;
      visited.add(next);
      pending.push(route);
    }
  }
  return [];
}

function movePlanet(body, { period, phase }, elapsedMs) {
  const angle = phase + 2 * Math.PI * (elapsedMs % (period * 60_000)) / (period * 60_000);
  body.x = body.system.x + Math.cos(angle) * body.orbit;
  body.y = body.system.y + Math.sin(angle) * body.orbit;
  return body;
}

export function remoteCelestials(worldSize, elapsedMs) {
  return solarSystems(worldSize).slice(1).flatMap((system) => [
    { ...system, id: `star:${system.id}`, label: system.star, description: "Опасная зона · тепловой урон" },
    ...system.planets.map((planet, index) => movePlanet({
      id: `planet:${system.id}:${index}`, label: planet.name, color: planet.color,
      radius: planet.radius, orbit: planet.orbit, system,
    }, planet, elapsedMs)),
  ]);
}

export function remotePlanets(worldSize, elapsedMs) {
  return remoteCelestials(worldSize, elapsedMs).filter((body) => body.system);
}

export function jumpGateCrossing(gate, start, end) {
  const { x, y, exitX, exitY } = gate;
  const startX = start.x - x;
  const startY = start.y - y;
  const endX = end.x - x;
  const endY = end.y - y;
  const before = startX * exitX + startY * exitY;
  const after = endX * exitX + endY * exitY;
  if (before === after || before * after > 0) return;
  const fraction = before / (before - after);
  const lateral = (startY + (endY - startY) * fraction) * exitX
    - (startX + (endX - startX) * fraction) * exitY;
  if (Math.abs(lateral) > JUMP_GATE_APERTURE_RADIUS) return;
  return { lateral, side: Math.sign(before - after) };
}

export function jumpGateCapture(gate, start, end) {
  const crossing = jumpGateCrossing(gate, start, end);
  if (crossing) return crossing;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return;
  const x = start.x - gate.x;
  const y = start.y - gate.y;
  const radius = JUMP_GATE_APERTURE_RADIUS;
  if (x * x + y * y <= radius * radius) return;
  const fraction = Math.max(0, Math.min(1, -(x * dx + y * dy) / lengthSquared));
  if (Math.hypot(x + fraction * dx, y + fraction * dy) > radius) return;
  return { lateral: 0, side: x * gate.exitX + y * gate.exitY >= 0 ? 1 : -1 };
}

export function jumpGates(worldSize) {
  const systems = new Map(travelSystems(worldSize).map((system) => [system.id, system]));
  return SYSTEM_CONNECTIONS.flatMap(([a, b]) => [
    systemGate(systems.get(a), systems.get(b)),
    systemGate(systems.get(b), systems.get(a)),
  ]);
}

function systemGate(from, to) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const outwardX = (to.x - from.x) / distance;
  const outwardY = (to.y - from.y) / distance;
  const orbitEdge = from.planets && Math.max(...from.planets.map(({ orbit, radius }) => orbit + radius));
  const clearance = from.fieldId ? from.radius + 700 + Math.abs(outwardY) * 600
    : from.id === "lumena" ? 7_000 : Math.max(orbitEdge + 1_280, from.heatRadius + 1_800);
  return {
    id: `gate:${from.id}:${to.id}`, exitId: `gate:${to.id}:${from.id}`, from: from.id, to: to.id,
    x: from.x + outwardX * clearance, y: from.y + outwardY * clearance,
    exitX: -outwardX, exitY: -outwardY, label: `Врата · ${to.id === "lumena" ? "Система Люмены" : to.label}`,
  };
}

export function meteoritePosition(worldSize) {
  const sun = sunPosition(worldSize);
  return { x: sun.x + 3_955, y: sun.y - 105 };
}

export function sunPosition(worldSize) {
  return { x: worldSize / 2, y: worldSize / 2 };
}

export function planetPosition(worldSize, elapsedMs, out = {}) {
  const angle = 2 * Math.PI * (elapsedMs % PLANET_ORBIT_MS) / PLANET_ORBIT_MS;
  out.x = worldSize / 2 + Math.cos(angle) * PLANET_ORBIT_RADIUS;
  out.y = worldSize / 2 + Math.sin(angle) * PLANET_ORBIT_RADIUS;
  return out;
}

export function desertPlanetPosition(worldSize, elapsedMs, out = {}) {
  const angle = -.22 + 2 * Math.PI * (elapsedMs % DESERT_ORBIT_MS) / DESERT_ORBIT_MS;
  out.x = worldSize / 2 + Math.cos(angle) * DESERT_ORBIT_RADIUS;
  out.y = worldSize / 2 + Math.sin(angle) * DESERT_ORBIT_RADIUS;
  return out;
}

export function freightStationPosition(planet, sun, out = {}) {
  const offset = 460 / (planet.orbit ?? PLANET_ORBIT_RADIUS);
  out.x = planet.x + (planet.x - sun.x) * offset;
  out.y = planet.y + (planet.y - sun.y) * offset;
  return out;
}

export function remoteStations(size, elapsed) {
  return remotePlanets(size, elapsed).filter(body => body.id.endsWith(":0")).map(remoteStation);
}

function remoteStation(body) {
  return {
    ...freightStationPosition(body,body.system), system:body.system, id:"station:" + body.system.id,
    label:body.system.id === "nival" ? "Торговая станция Нивали" : "Торговая станция Шафрана",
    radius:FREIGHT_STATION_RADIUS, color:"#91e9ef", station:true,
  };
}

// Reuse the topology while changing only coordinates. Each consumer owns its
// frame so that map previews and the server's previous tick remain independent.
export function createOrbitFrame(size) {
  const sun = sunPosition(size);
  const planet = {}, desert = {}, freight = {};
  const bodies = remoteCelestials(size, 0);
  const stations = [];
  const docks = new Map();
  const orbits = [];
  let index = 0;
  for (const body of bodies) {
    if (!body.system) {
      index = 0;
      continue;
    }
    const station = index === 0 ? remoteStation(body) : undefined;
    if (station) stations.push(station);
    docks.set(body.id, body);
    orbits.push({ body, orbit: body.system.planets[index++], station });
  }
  for (const station of stations) docks.set(station.id, station);
  function update(elapsed) {
    planetPosition(size, elapsed, planet);
    desertPlanetPosition(size, elapsed, desert);
    freightStationPosition(planet, sun, freight);
    for (const { body, orbit, station } of orbits) {
      movePlanet(body, orbit, elapsed);
      if (station) freightStationPosition(body, body.system, station);
    }
  }
  update(0);
  return { sun, planet, desert, freight, bodies, stations, docks, update };
}
