import { ICE } from "./cryonite.js";
import { engineModel } from "./equipment.js";
import { BUILDABLE_HULLS, COURIER_HULL, STARTER_HULL } from "./inventory.js";

export const FLIGHT_TICK_MS = 1000 / 30;

export function getShipSpeed(model, engineSpeed, secondaryEngine) {
  if (model === COURIER_HULL) {
    return 80 + engineSpeed - engineModel().speed + (engineModel(secondaryEngine).speedBonus ?? 0);
  }
  return model === STARTER_HULL ? engineSpeed - 160 : engineSpeed + (BUILDABLE_HULLS[model]?.speedDelta ?? 0);
}

function headingDifference(from, to) {
  const difference = to - from;
  return Math.atan2(Math.sin(difference), Math.cos(difference));
}

export function estimateRouteSeconds(ship, route) {
  const engine = engineModel(ship.engineModel);
  const speed = getShipSpeed(ship.model, engine.speed, ship.secondaryEngineModel);
  let previous = ship;
  let heading = ship.heading;
  let seconds = 0;
  for (const point of route) {
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 0.08) continue;
    const nextHeading = Math.atan2(dx, -dy);
    seconds += distance / speed + Math.abs(headingDifference(heading, nextHeading)) / engine.turnSpeed;
    previous = point;
    heading = nextHeading;
  }
  return seconds;
}

export function advanceFlight(ship, destination, seconds, worldSize) {
  const dx = destination.x - ship.x;
  const dy = destination.y - ship.y;
  const distance = Math.hypot(dx, dy);
  const heading = Math.atan2(dx, -dy);
  const turn = headingDifference(ship.heading, heading);
  const engine = engineModel(ship.engineModel);
  const turnLimit = engine.turnSpeed * seconds;
  const steering = Math.max(-turnLimit, Math.min(turnLimit, turn));
  const aligned = Math.abs(turn) <= turnLimit;
  const step = getShipSpeed(ship.model, engine.speed, ship.secondaryEngineModel) * seconds *
    (ship.frozenUntil ? 1 - ICE.slow : 1);

  if (distance < 0.08 || (aligned && distance <= step)) {
    if (distance >= 0.08) ship.heading = heading;
    ship.x = destination.x;
    ship.y = destination.y;
    return true;
  }

  const direction = aligned ? heading : ship.heading + steering / 2;
  const advance = aligned
    ? step
    : Math.min(step * (0.55 + 0.45 * Math.cos(turn / 2) ** 2), distance * Math.sin(turnLimit) * 0.72);
  ship.heading = aligned ? heading : ship.heading + steering;
  ship.x = Math.max(0, Math.min(worldSize, ship.x + Math.sin(direction) * advance));
  ship.y = Math.max(0, Math.min(worldSize, ship.y - Math.cos(direction) * advance));
  return false;
}
