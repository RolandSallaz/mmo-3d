export const METEORITE_SPAWN_DISTANCE = 6500;
const MIN_METEORITE_RADIUS = 9;
const MAX_METEORITE_RADIUS = 34;
const SMALL_ASTEROID = { radius: [18, 38], hp: [10, 30] };
const RICH_ASTEROID = { radius: [80, 148], hp: [100, 208] };
const FIELD_RINGS = [
  { count: 6, distance: 460 },
  { count: 10, distance: 990 },
  { count: 16, distance: 1_610 },
  { count: 22, distance: 2_320 },
];
export const FIELD_ASTEROID_COUNT = FIELD_RINGS.reduce((count, ring) => count + ring.count, 0);
const METEORITE_SPEED = 600;
const METEORITE_TURN_RATE = 0.85;
const METEORITE_CROSSING_RADIUS = 2200;

export function randomMeteoriteDestination(center, random = Math.random) {
  const direction = random() * 2 * Math.PI;
  const distance = Math.sqrt(random()) * METEORITE_CROSSING_RADIUS;
  return { x: center.x + Math.cos(direction) * distance, y: center.y + Math.sin(direction) * distance };
}

export function createMeteorite(center, random = Math.random) {
  const angle = random() * 2 * Math.PI;
  const x = center.x + METEORITE_SPAWN_DISTANCE * Math.cos(angle);
  const y = center.y + METEORITE_SPAWN_DISTANCE * Math.sin(angle);
  const destination = randomMeteoriteDestination(center, random);
  const course = Math.atan2(destination.y - y, destination.x - x);
  return {
    x, y, vx: Math.cos(course) * METEORITE_SPEED, vy: Math.sin(course) * METEORITE_SPEED,
    radius: MIN_METEORITE_RADIUS + random() * (MAX_METEORITE_RADIUS - MIN_METEORITE_RADIUS),
  };
}

export function createFieldAsteroid(field, index, random = Math.random, spread = 1) {
  let slot = index;
  const ring = FIELD_RINGS.find(({ count }) => {
    if (slot < count) return true;
    slot -= count;
    return false;
  });
  const angle = random() * 2 * Math.PI;
  const distance = spread * (ring.distance + 230 * (random() - .5));
  const size = (index * 17 % FIELD_ASTEROID_COUNT) / (FIELD_ASTEROID_COUNT - 1);
  const { radius: [minRadius, maxRadius], hp: [minHp, maxHp] } = field.rich ? RICH_ASTEROID : SMALL_ASTEROID;
  return {
    x: field.x + Math.cos(angle) * distance,
    y: field.y + Math.sin(angle) * distance,
    vx: 0, vy: 0, radius: minRadius + size * (maxRadius - minRadius), maxHp: Math.round(minHp + size * (maxHp - minHp)),
  };
}

export function rollAsteroidLoot(table, random = Math.random) {
  let roll = random() * table.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [item, weight] of table) {
    if (roll < weight) return item;
    roll -= weight;
  }
  return table.at(-1)[0];
}

export function fieldLoot(rock, field, random = Math.random) {
  if (!field.rich) return [{ x: rock.x, y: rock.y, item: rollAsteroidLoot(field.loot, random) }];
  const count = 3 + Math.floor(random() * 3);
  const heading = random() * 2 * Math.PI;
  const spread = 44;
  return Array.from({ length: count }, (_, index) => {
    const angle = heading + index * 2 * Math.PI / count;
    return { x: rock.x + Math.cos(angle) * spread, y: rock.y + Math.sin(angle) * spread,
      item: rollAsteroidLoot(field.loot, random) };
  });
}

export function meteoriteStrength(radius) {
  const minArea = MIN_METEORITE_RADIUS ** 2;
  const maxArea = MAX_METEORITE_RADIUS ** 2;
  const sizeFactor = (radius ** 2 - minArea) / (maxArea - minArea);
  return 3 + Math.round(14 * sizeFactor);
}

export function firstMeteoriteImpact(start, end, radius, targets) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  let first;
  for (const target of targets) {
    if (target.ship?.hp === 0) continue;
    const previous = target.previous ?? target;
    const ox = start.x - previous.x;
    const oy = start.y - previous.y;
    const vx = dx - (target.x - previous.x);
    const vy = dy - (target.y - previous.y);
    const a = vx * vx + vy * vy;
    const sum = radius + target.radius;
    const c = ox * ox + oy * oy - sum * sum;
    const halfB = ox * vx + oy * vy;
    const discriminant = halfB * halfB - a * c;
    const t = c <= 0 ? 0 : a && discriminant >= 0 ? (-halfB - Math.sqrt(discriminant)) / a : Infinity;
    if (t >= 0 && t <= 1 && t < (first?.t ?? Infinity)) {
      first = { target, t, x: start.x + t * dx, y: start.y + t * dy };
    }
  }
  return first;
}

export function steerMeteorite(rock, destination, seconds) {
  const heading = Math.atan2(rock.vy, rock.vx);
  const desired = Math.atan2(destination.y - rock.y, destination.x - rock.x);
  const difference = Math.atan2(Math.sin(desired - heading), Math.cos(desired - heading));
  const limit = METEORITE_TURN_RATE * seconds;
  const course = heading + Math.max(-limit, Math.min(limit, difference));
  rock.vx = Math.cos(course) * METEORITE_SPEED;
  rock.vy = Math.sin(course) * METEORITE_SPEED;
  return Math.abs(difference) <= limit;
}
