export const WORLD_SIZE = 655_360;
export const PLANET_RADIUS = 144;
export const FREIGHT_STATION_RADIUS = 104;
export const SUN_RADIUS = 700;
export const SUN_HEAT_RADIUS = 930;
export const PLANET_ORBIT_RADIUS = 4_100;
export const PLANET_ORBIT_MS = 60 * 60_000;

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

export function freightStationPosition(planet, sun) {
  const offset = 460 / PLANET_ORBIT_RADIUS;
  return {
    x: planet.x + (planet.x - sun.x) * offset,
    y: planet.y + (planet.y - sun.y) * offset,
  };
}
