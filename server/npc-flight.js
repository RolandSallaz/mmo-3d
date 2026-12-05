import { engineModel } from "../shared/equipment.js";
import { getShipSpeed } from "../shared/flight.js";
import { advanceSafeFlight, planFlight } from "../shared/solar-navigation.js";
import { WORLD_SIZE } from "../shared/world.js";

export function canInterceptShip(ship) {
  return ship?.hp && ship.online !== false && (!ship.landing || ship.landing === "approach");
}

export function closestNpcTarget(targets, ship) {
  let closest;
  let best = Infinity;
  for (const target of targets) {
    const [id, candidate] = target;
    if (id === ship.attackTarget) return target;
    const distance = Math.hypot(ship.x - candidate.x, ship.y - candidate.y);
    if (distance < best) {
      closest = target;
      best = distance;
    }
  }
  return closest;
}

export function flyNpc(ship, destination, seconds) {
  const [waypoint] = planFlight(ship, destination, WORLD_SIZE);
  if (waypoint) advanceSafeFlight(ship, waypoint, seconds, WORLD_SIZE);
}

export function interceptNpc(ship, target, previous, seconds, range) {
  const dx = target.x - ship.x;
  const dy = target.y - ship.y;
  const distance = Math.hypot(dx, dy);
  const speed = getShipSpeed(ship.model, engineModel(ship.engineModel).speed, ship.secondaryEngineModel);
  const vx = (target.x - previous.x) / seconds;
  const vy = (target.y - previous.y) / seconds;
  // Position samples can straddle a jump gate or respawn.
  const moving = Math.hypot(vx, vy) < 600;
  if (distance <= range * 0.72 && (!moving || Math.hypot(vx, vy) < 10)) {
    const bearing = Math.atan2(dx, -dy);
    const delta = bearing - ship.heading;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    const limit = engineModel(ship.engineModel).turnSpeed * seconds;
    ship.heading += Math.max(-limit, Math.min(limit, turn));
    return;
  }
  const closingSpeed = Math.max(speed * .45, speed - (dx * vx + dy * vy) / Math.max(1, distance));
  const lead = moving ? Math.min(2, Math.max(0, distance - range * .55) / closingSpeed) : 0;
  flyNpc(ship, { x: target.x + vx * lead, y: target.y + vy * lead }, seconds);
}
