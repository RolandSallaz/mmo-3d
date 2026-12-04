export const WORLD_SIZE = 655_360;
export const PLANET_RADIUS = 144;
export const FREIGHT_STATION_RADIUS = 104;
export const SUN_RADIUS = 700;
export const SUN_HEAT_RADIUS = 930;
export const PLANET_ORBIT_RADIUS = 4_100;
export const PLANET_ORBIT_MS = 60 * 60_000;
export const DESERT_PLANET_RADIUS = 111;
export const DESERT_ORBIT_RADIUS = 2_400;
const DESERT_ORBIT_MS = 27 * 60_000;
export const ASTEROID_FIELD_RADIUS = 2_650;
export const JUMP_GATE_RADIUS = 112;
export const JUMP_GATE_APERTURE_RADIUS = JUMP_GATE_RADIUS / 2;

const REMOTE_SYSTEMS = [
  {
    id: "nival", label: "Ниваль", offsetX: -146_000, offsetY: -109_000,
    mapX: -.27, mapY: -.19, color: "#83cfff", star: "Астер", radius: 580,
    planets: [
      { name: "Иней", color: "#86c3db", radius: 180, orbit: 1_650, period: 35, phase: .35 },
      { name: "Крион", color: "#8493cf", radius: 245, orbit: 3_450, period: 71, phase: 2.5 },
    ],
  },
  {
    id: "saffron", label: "Шафран", offsetX: 137_000, offsetY: 104_000,
    mapX: .27, mapY: .19, color: "#ffae69", star: "Гелиос", radius: 760,
    planets: [
      { name: "Сурик", color: "#d88a54", radius: 155, orbit: 1_850, period: 31, phase: -.6 },
      { name: "Агат", color: "#bd8792", radius: 275, orbit: 3_780, period: 82, phase: 2.8 },
    ],
  },
];

const MINING_SYSTEMS = [
  {
    id: "belt", fieldId: "frontier:field", label: "Дальний пояс",
    offsetX: 112_000, offsetY: -138_000, mapX: .28, mapY: -.19, color: "#dfa66f",
    radius: ASTEROID_FIELD_RADIUS, noctils: 12,
    description: "Основная добыча · Титановый сплав",
    loot: [["alloy", 65], ["ironOre", 20], ["iridiumOre", 15]],
  },
  {
    id: "frost-belt", fieldId: "frontier:nival", label: "Инейный пояс",
    offsetX: -125_000, offsetY: 118_000, mapX: -.28, mapY: .19, color: "#83cfff",
    radius: 1_380, asteroids: 22, noctils: 3,
    description: "Основная добыча · Кобальт",
    loot: [["cobaltOre", 65], ["iridiumOre", 25], ["ironOre", 10]],
  },
  {
    id: "copper-belt", fieldId: "frontier:saffron", label: "Медный разлом",
    offsetX: 0, offsetY: 177_000, mapX: 0, mapY: .32, color: "#e48359",
    radius: 1_380, asteroids: 18, noctils: 8,
    description: "Основная добыча · Медь",
    loot: [["copperOre", 65], ["ironOre", 25], ["alloy", 10]],
  },
];

export function solarSystems(worldSize) {
  return [
    { id: "lumena", label: "Люмена", mapX: 0, mapY: 0, color: "#89ecf7",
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
  }));
}

export function pirateSystem(worldSize) {
  return {
    id: "quiet-harbor", label: "Тихая гавань", kind: "pirate", description: "Пиратский сектор",
    x: worldSize / 2 - 173_000, y: worldSize / 2 - 6_000, mapX: 0, mapY: -.31,
  };
}

export function travelSystems(worldSize) {
  return [...solarSystems(worldSize), ...miningSystems(worldSize), pirateSystem(worldSize)];
}

export function systemRoute(from, to) {
  if (from === to) return [];
  return from === "lumena" || to === "lumena" ? [from, to] : [from, "lumena", to];
}

export function remoteCelestials(worldSize, elapsedMs) {
  return solarSystems(worldSize).slice(1).flatMap((system) => [
    { ...system, id: `star:${system.id}`, label: system.star, description: "Опасная зона · тепловой урон" },
    ...system.planets.map(({ name, color, radius, orbit, period, phase }, index) => {
      const angle = phase + 2 * Math.PI * (elapsedMs % (period * 60_000)) / (period * 60_000);
      return {
        id: `planet:${system.id}:${index}`, label: name, color, radius, orbit, system,
        x: system.x + Math.cos(angle) * orbit, y: system.y + Math.sin(angle) * orbit,
      };
    }),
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
  const sun = sunPosition(worldSize);
  const harbor = pirateSystem(worldSize);
  return [
    ...solarSystems(worldSize).slice(1).flatMap((system, index) => {
      const outward = index === 0 ? -1 : 1;
      return [
        { id: `gate:lumena:${system.id}`, exitId: `gate:${system.id}:lumena`,
          x: sun.x + 3_350, y: sun.y + outward * 1_180, exitX: 1, exitY: 0,
          label: `Врата · ${system.label}` },
        { id: `gate:${system.id}:lumena`, exitId: `gate:lumena:${system.id}`,
          x: system.x + 1_180, y: system.y, exitX: -1, exitY: 0,
          label: "Врата · Система Люмены" },
      ];
    }),
    ...miningSystems(worldSize).flatMap((system, index) => {
      const approachY = [-1_950, 2_550, 240][index];
      return [
        { id: `gate:lumena:${system.id}`, exitId: `gate:${system.id}:lumena`,
          x: sun.x + 4_300, y: sun.y + approachY, exitX: -1, exitY: 0,
          label: `Врата · ${system.label}` },
        { id: `gate:${system.id}:lumena`, exitId: `gate:lumena:${system.id}`,
          x: system.x - system.radius - 200, y: system.y, exitX: 1, exitY: 0,
          label: "Врата · Система Люмены" },
      ];
    }),
    { id: `gate:lumena:${harbor.id}`, exitId: `gate:${harbor.id}:lumena`,
      x: sun.x + 2_450, y: sun.y - 2_950, exitX: -1, exitY: 0,
      label: `Врата · ${harbor.label}` },
    { id: `gate:${harbor.id}:lumena`, exitId: `gate:lumena:${harbor.id}`,
      x: harbor.x - 950, y: harbor.y, exitX: 1, exitY: 0,
      label: "Врата · Система Люмены" },
  ];
}

export function meteoritePosition(worldSize) {
  return { x: worldSize / 2 + 215, y: worldSize / 2 - 235 };
}

export function sunPosition(worldSize) {
  return { x: worldSize / 2 + 360 - PLANET_ORBIT_RADIUS, y: worldSize / 2 - 130 };
}

export function planetPosition(worldSize, elapsedMs) {
  const sun = sunPosition(worldSize);
  const angle = 2 * Math.PI * (elapsedMs % PLANET_ORBIT_MS) / PLANET_ORBIT_MS;
  return {
    x: sun.x + Math.cos(angle) * PLANET_ORBIT_RADIUS,
    y: sun.y + Math.sin(angle) * PLANET_ORBIT_RADIUS,
  };
}

export function desertPlanetPosition(worldSize, elapsedMs) {
  const sun = sunPosition(worldSize);
  const angle = -.22 + 2 * Math.PI * (elapsedMs % DESERT_ORBIT_MS) / DESERT_ORBIT_MS;
  return {
    x: sun.x + Math.cos(angle) * DESERT_ORBIT_RADIUS,
    y: sun.y + Math.sin(angle) * DESERT_ORBIT_RADIUS,
  };
}

export function freightStationPosition(planet, sun) {
  const offset = 460 / PLANET_ORBIT_RADIUS;
  return {
    x: planet.x + (planet.x - sun.x) * offset,
    y: planet.y + (planet.y - sun.y) * offset,
  };
}
