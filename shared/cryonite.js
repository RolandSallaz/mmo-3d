export const CRYONITE = "cryonite";
export const ICE = {
  damage: 2, speed: 245, windup: 1, recovery: 5,
  duration: 3000, immunity: 2000, slow: .45,
};

export const FROST_HEART = "frost-heart";
export const FROST = {
  sector: "frost-belt", offsetX: 1080, hp: 260, radius: 77,
  range: 800, warningMs: 2300, cooldownMs: 8500, damage: 6, blastRadius: 96,
  respawnMs: 180_000,
};

export function frostZones({ frostX: x, frostY: y, triple }) {
  const zones = [{ x, y }];
  if (triple) {
    const offset = 1.8 * FROST.blastRadius;
    zones.push({ x: x - offset, y }, { x: x + offset, y });
  }
  return zones;
}

// Pair centres and the offset from each centre to its two patrols, in sector units.
const schools = {
  belt: [[-1120, -2190, 170, -110], [1570, 1620, 150, -145]],
  "frost-belt": [[-890, -640, 100, -145], [280, -1090, 170, 45], [-390, 1040, 160, 65]],
  "copper-belt": [[-860, -650, 100, -145], [290, 1090, 170, -45]],
};

export function cryoniteSites(fields) {
  const sites = [];
  for (const field of fields) {
    const pairs = schools[field.id] ?? [];
    for (const [index, [x, y, dx, dy]] of pairs.entries()) {
      const centre = { x: field.x + x, y: field.y + y };
      sites.push({ ...centre, id: `shoal:${field.id}:${index}`, sector: field.id,
        label: "Криониты", radius: 180, kind: CRYONITE,
        patrols: [-1, 1].map(sign => ({ x: centre.x + sign * dx, y: centre.y + sign * dy })) });
    }
    if (field.id === FROST.sector) {
      sites.push({ id: "shoal:" + FROST_HEART, sector: field.id, kind: FROST_HEART,
        label: "Сердце Инея", x: field.x + FROST.offsetX, y: field.y, radius: FROST.radius, patrols: [] });
    }
  }
  return sites;
}
