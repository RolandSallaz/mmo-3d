import { advanceSafeFlight } from "../shared/solar-navigation.js";

const WAYPOINTS_PER_ROCK = 8;
const FLIGHT_CLEARANCE = 110;
const DESTINATION_CLEARANCE = 32;
const TURN_CLEARANCE = 22;

function bufferedRock(rock, clearance) {
  return { ...rock, clearance, clearanceSquared: clearance * clearance };
}

export function routeCrossesField(start, route, center, radius) {
  let from = start;
  for (const waypoint of route) {
    const dx = waypoint.x - from.x;
    const dy = waypoint.y - from.y;
    const lengthSquared = dx * dx + dy * dy;
    const projection = lengthSquared ? ((center.x - from.x) * dx + (center.y - from.y) * dy) / lengthSquared : 0;
    const t = Math.max(0, Math.min(1, projection));
    if (Math.hypot(from.x + dx * t - center.x, from.y + dy * t - center.y) < radius) return true;
    from = waypoint;
  }
  return false;
}

export function createFieldFlight(asteroids) {
  const rocks = asteroids.map((rock) => bufferedRock(rock, rock.radius + TURN_CLEARANCE));
  return (ship, waypoint, seconds, worldSize) => {
    const start = { x: ship.x, y: ship.y };
    const arrived = advanceSafeFlight(ship, waypoint, seconds, worldSize);
    const canMove = (next) => segmentClear(start, next, rocks) && segmentClear(next, waypoint, rocks);
    if (canMove(ship)) return arrived;
    // Keep the turn, but shorten the step if the full arc would hit a rock.
    const dx = ship.x - start.x;
    const dy = ship.y - start.y;
    for (const fraction of [.5, .25, .125, .0625]) {
      const next = { x: start.x + dx * fraction, y: start.y + dy * fraction };
      if (canMove(next)) {
        Object.assign(ship, next);
        return false;
      }
    }
    Object.assign(ship, start);
    return false;
  };
}

function segmentClear(from, to, rocks) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  const minX = Math.min(from.x, to.x);
  const maxX = Math.max(from.x, to.x);
  const minY = Math.min(from.y, to.y);
  const maxY = Math.max(from.y, to.y);
  for (const rock of rocks) {
    if (rock.x + rock.clearance < minX || rock.x - rock.clearance > maxX ||
        rock.y + rock.clearance < minY || rock.y - rock.clearance > maxY) continue;
    const ox = from.x - rock.x;
    const oy = from.y - rock.y;
    const projection = ox * dx + oy * dy;
    // If a pilot starts in the buffer, allow them to fly directly out of it.
    if (projection >= 0 && ox * ox + oy * oy < rock.clearanceSquared) continue;
    const t = lengthSquared ? Math.max(0, Math.min(1, -projection / lengthSquared)) : 0;
    if ((ox + dx * t) ** 2 + (oy + dy * t) ** 2 < rock.clearanceSquared - .01) return false;
  }
  return true;
}

function outsideRocks(point, rocks) {
  const adjusted = { ...point };
  for (const rock of rocks) {
    const dx = adjusted.x - rock.x;
    const dy = adjusted.y - rock.y;
    const distance = Math.hypot(dx, dy);
    if (distance > rock.clearance) continue;
    adjusted.x = rock.x + (rock.clearance + 2) * (distance ? dx / distance : 1);
    adjusted.y = rock.y + (rock.clearance + 2) * (distance ? dy / distance : 0);
  }
  return adjusted;
}

export function createAsteroidNavigator(asteroids) {
  const rocks = asteroids.map((rock) => bufferedRock(rock, rock.radius + FLIGHT_CLEARANCE));
  const destinationRocks = asteroids.map((rock) => ({ ...rock, clearance: rock.radius + DESTINATION_CLEARANCE }));
  let nodes;
  let edges;
  function ensureGraph() {
    if (nodes) return;
    const vertexScale = 1.045 / Math.cos(Math.PI / WAYPOINTS_PER_ROCK);
    nodes = rocks.flatMap((rock) => Array.from({ length: WAYPOINTS_PER_ROCK }, (_, index) => {
      const angle = index * 2 * Math.PI / WAYPOINTS_PER_ROCK;
      const radius = rock.clearance * vertexScale;
      return { x: rock.x + radius * Math.cos(angle), y: rock.y + radius * Math.sin(angle) };
    })).filter((point) => rocks.every((rock) => (point.x - rock.x) ** 2 + (point.y - rock.y) ** 2 >= rock.clearanceSquared));
    edges = new Array(nodes.length);
  }

  // Destroying or respawning a rock invalidates the field's graph. Only compute
  // visibility for nodes A* actually visits, then reuse it on subsequent trips.
  function neighbors(index) {
    if (edges[index]) return edges[index];
    const visible = [];
    for (let neighbor = 0; neighbor < nodes.length; neighbor++) {
      if (neighbor === index) continue;
      const point = nodes[Math.min(index, neighbor)];
      const next = nodes[Math.max(index, neighbor)];
      if (!segmentClear(point, next, rocks)) continue;
      visible.push([neighbor, Math.hypot(next.x - point.x, next.y - point.y)]);
    }
    edges[index] = visible;
    return visible;
  }

  function findPath(start, goal) {
    const arrivalRocks = rocks.map((rock) => {
      const dx = goal.x - rock.x;
      const dy = goal.y - rock.y;
      if (dx * dx + dy * dy >= rock.clearanceSquared) return rock;
      return bufferedRock(rock, Math.max(rock.radius + DESTINATION_CLEARANCE, Math.hypot(dx, dy)));
    });
    if (segmentClear(start, goal, arrivalRocks)) return [goal];
    ensureGraph();
    const distances = new Float64Array(nodes.length).fill(Infinity);
    const previous = new Int32Array(nodes.length).fill(-1);
    const visited = new Uint8Array(nodes.length);
    const remaining = nodes.map((point) => Math.hypot(point.x - goal.x, point.y - goal.y));
    for (const [index, point] of nodes.entries()) {
      if (segmentClear(start, point, rocks)) distances[index] = Math.hypot(point.x - start.x, point.y - start.y);
    }
    for (;;) {
      let nearest = -1;
      let score = Infinity;
      for (let index = 0; index < nodes.length; index++) {
        const estimate = distances[index] + remaining[index];
        if (visited[index] || estimate >= score) continue;
        nearest = index;
        score = estimate;
      }
      if (nearest < 0) return [];
      if (segmentClear(nodes[nearest], goal, arrivalRocks)) {
        const path = [goal];
        for (let index = nearest; index >= 0; index = previous[index]) path.push(nodes[index]);
        return path.reverse();
      }
      visited[nearest] = 1;
      for (const [neighbor, length] of neighbors(nearest)) {
        const distance = distances[nearest] + length;
        if (distance >= distances[neighbor]) continue;
        distances[neighbor] = distance;
        previous[neighbor] = nearest;
      }
    }
  }

  return (start, route) => {
    const result = [];
    let from = start;
    for (const waypoint of route) {
      const goal = outsideRocks(waypoint, destinationRocks);
      const path = findPath(from, goal);
      if (!path.length) break;
      result.push(...path);
      from = goal;
    }
    return result;
  };
}
