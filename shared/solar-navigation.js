import { solarSystems } from "./world.js";
import { advanceFlight, estimateRouteSeconds } from "./flight.js";

const FULL_TURN = 2 * Math.PI;
const ARC_STEP = Math.PI / 15;
let cachedWorldSize;
let cachedStars;

function navigationStars(worldSize) {
  if (!cachedStars || worldSize !== cachedWorldSize) {
    cachedStars = solarSystems(worldSize);
    cachedWorldSize = worldSize;
  }
  return cachedStars;
}

export function estimateMovingArrival(ship, positionAfter, worldSize) {
  let seconds = 0;
  // Replan to the position the destination will occupy at the estimated arrival time.
  for (let i = 0; i < 8; i++) {
    const next = estimateRouteSeconds(ship, planFlight(ship, positionAfter(seconds), worldSize));
    if (Math.abs(next - seconds) < 0.25) return next;
    seconds = next;
  }
  return seconds;
}

function closestDistance(start, end, center) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const projection = ((center.x - start.x) * dx + (center.y - start.y) * dy) / (dx * dx + dy * dy || 1);
  const t = Math.max(0, Math.min(1, projection));
  return Math.hypot(start.x + t * dx - center.x, start.y + t * dy - center.y);
}

export function advanceSafeFlight(ship, waypoint, seconds, worldSize) {
  const start = { x: ship.x, y: ship.y };
  const arrived = advanceFlight(ship, waypoint, seconds, worldSize);
  const blocked = navigationStars(worldSize).some((star) => {
    const distance = Math.hypot(start.x - star.x, start.y - star.y);
    return closestDistance(start, ship, star) < Math.min(distance, star.heatRadius) - 1e-6;
  });
  if (!blocked) return arrived;
  Object.assign(ship, start);
  return false;
}

export function planFlight(start, destination, worldSize, direct = false) {
  if (direct) return [destination];
  let route = [destination];
  for (const star of navigationStars(worldSize)) {
    let previous = start;
    route = route.flatMap((point) => {
      const segment = planAroundStar(previous, point, star);
      previous = segment.at(-1);
      return segment;
    });
  }
  return route;
}

function planAroundStar(start, destination, sun) {
  const clearance = sun.heatRadius + 48;
  const startDistance = Math.hypot(start.x - sun.x, start.y - sun.y);
  const endDistance = Math.hypot(destination.x - sun.x, destination.y - sun.y);
  if (endDistance >= clearance && closestDistance(start, destination, sun) >= clearance) return [destination];

  const startAngle = Math.atan2(start.y - sun.y, start.x - sun.x);
  const endAngle = endDistance ? Math.atan2(destination.y - sun.y, destination.x - sun.x) : startAngle;
  const pointAt = (angle) => ({
    x: sun.x + clearance * Math.cos(angle),
    y: sun.y + clearance * Math.sin(angle),
  });
  const startOffset = Math.acos(clearance / Math.max(clearance, startDistance));
  const endOffset = Math.acos(clearance / Math.max(clearance, endDistance));
  const cw = (endAngle - endOffset - startAngle - startOffset + 2 * FULL_TURN) % FULL_TURN;
  const ccw = (startAngle - startOffset - endAngle - endOffset + 2 * FULL_TURN) % FULL_TURN;
  const direction = cw <= ccw + 1e-6 ? 1 : -1;
  const length = Math.min(cw, ccw);
  const tangent = startAngle + direction * startOffset;
  const steps = Math.max(1, Math.ceil(length / ARC_STEP));
  const route = [];
  for (let i = 0; i <= steps; i++) {
    const point = pointAt(tangent + direction * length * i / steps);
    const previous = route.at(-1) ?? start;
    if (Math.hypot(point.x - previous.x, point.y - previous.y) > 0.08) route.push(point);
  }
  if (endDistance > clearance || !route.length) route.push(endDistance >= clearance ? destination : pointAt(endAngle));
  return route;
}
