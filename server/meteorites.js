export const METEORITE_DAMAGE = 7;
export const METEORITE_HP = 10;
export const METEORITE_SPAWN_DISTANCE = 6500;
const METEORITE_SPEED = 600;
const METEORITE_TURN_RATE = 0.85;
const METEORITE_CROSSING_RADIUS = 2200;

export function randomMeteoriteDestination(center, random = Math.random) {
  const direction = random() * 2 * Math.PI;
  const distance = Math.sqrt(random()) * METEORITE_CROSSING_RADIUS;
  return { x: center.x + Math.cos(direction) * distance, y: center.y + Math.sin(direction) * distance };
}

export function createMeteorite(center, random = Math.random, sector) {
  const angle = sector === undefined
    ? random() * 2 * Math.PI
    : sector + (random() - .5) * Math.PI / 2;
  const x = center.x + METEORITE_SPAWN_DISTANCE * Math.cos(angle);
  const y = center.y + METEORITE_SPAWN_DISTANCE * Math.sin(angle);
  const destination = randomMeteoriteDestination(center, random);
  const course = Math.atan2(destination.y - y, destination.x - x);
  return {
    x, y, vx: Math.cos(course) * METEORITE_SPEED, vy: Math.sin(course) * METEORITE_SPEED,
    radius: 13 + random() * 9,
  };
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
