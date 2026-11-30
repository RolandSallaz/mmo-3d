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

export function jumpGates(worldSize) {
  const sun = sunPosition(worldSize);
  const { field } = frontierPositions(worldSize);
  const origin = { x: sun.x + 4_300, y: sun.y - 1_950 };
  const belt = { x: field.x - ASTEROID_FIELD_RADIUS + 130, y: field.y };
  const systemDistance = Math.hypot(sun.x - origin.x, sun.y - origin.y);
  const distance = Math.hypot(belt.x - origin.x, belt.y - origin.y);
  const facingX = (belt.x - origin.x) / distance;
  const facingY = (belt.y - origin.y) / distance;
  return [
    { id: "gate:arid", ...origin, exitX: (sun.x - origin.x) / systemDistance, exitY: (sun.y - origin.y) / systemDistance,
      label: "Врата · Дальний пояс" },
    { id: "gate:belt", ...belt, exitX: -facingX, exitY: -facingY,
      label: "Врата · Система Люмены" },
  ];
}

export function frontierPositions(worldSize) {
  const x = worldSize / 2 + 9_000;
  const y = worldSize / 2 - 7_300;
  return { field: { x, y } };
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
