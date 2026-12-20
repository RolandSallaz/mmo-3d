import { COURIER_HULL, STARTER_HULL, repairDroidDeployed } from "../shared/inventory.js";

const flights = new WeakMap();
const ESCORT_ANGLE = 2.35;
const MAX_SPEED = 440;
const RESET_DISTANCE = 225;
const REPAIR_SECONDS = 2;
const REPAIR_SPOT_ANGLE = Math.PI / 2;
const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
const ease = (rate, seconds) => -Math.expm1(-rate * seconds);

function angleBetween(from, to) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export function resetRepairDroidFlight(ship) {
  flights.delete(ship);
}

// Compact escorts simulate at 20 Hz. Interpolate in the ship frame so a
// fast-moving owner cannot leave its droid behind between updates.
export function advanceRepairDroidFlight(ship, time, compact = false) {
  const last = flights.get(ship);
  if (!compact || !last || !repairDroidDeployed(ship) || last.hullModel !== ship.model ||
      time < last.time || time - last.time > 300 ||
      (ship.x - last.shipX) ** 2 + (ship.y - last.shipY) ** 2 > RESET_DISTANCE ** 2) {
    if (last) last.view = undefined;
    return simulateFlight(ship, time);
  }
  if (!last.view) {
    last.view = Object.create(last);
    last.view.fromX = last.x - last.shipX;
    last.view.fromY = last.y - last.shipY;
    last.view.fromHeading = last.heading;
  }
  const view = last.view;
  if (time - last.time >= 49) {
    view.fromX = last.x - last.shipX;
    view.fromY = last.y - last.shipY;
    view.fromHeading = last.heading;
    simulateFlight(ship, time);
  }
  const t = Math.min(1, (time - last.time) / 50);
  view.x = ship.x + view.fromX + (last.x - last.shipX - view.fromX) * t;
  view.y = ship.y + view.fromY + (last.y - last.shipY - view.fromY) * t;
  view.heading = view.fromHeading + (last.heading - view.fromHeading) * t;
  return view;
}

function simulateFlight(ship, time) {
  if (!repairDroidDeployed(ship)) {
    resetRepairDroidFlight(ship);
    return;
  }
  const clearance = ship.model === STARTER_HULL ? 22 : ship.model === COURIER_HULL ? 29 : 34;
  let droid = flights.get(ship);
  const gap = droid ? time - droid.time : Infinity;
  if (!droid || gap > 300 || gap < 0 || droid.hullModel !== ship.model ||
      Math.hypot(ship.x - droid.shipX, ship.y - droid.shipY) > RESET_DISTANCE) {
    const orbit = ship.heading + ESCORT_ANGLE;
    droid = {
      x: ship.x + Math.sin(orbit) * (clearance + 7),
      y: ship.y - Math.cos(orbit) * (clearance + 7),
      dx: 0, dy: 0, shipX: ship.x, shipY: ship.y, shipDx: 0, shipDy: 0, time,
      heading: ship.heading, orbit, repairSpot: undefined, repairTime: 0, seamZ: 0,
      altitude: .3, bank: 0, pitch: 0, thrust: 0, welding: false,
      hullModel: ship.model, startedAt: time, toolDeploy: 0, beamPower: 0, lastHp: ship.hp, lastHeal: -Infinity,
    };
    flights.set(ship, droid);
    return droid;
  }
  if (gap === 0) return droid;

  const seconds = Math.min(gap / 1000, .08);
  const velocityBlend = ease(11, seconds);
  droid.shipDx += ((ship.x - droid.shipX) / (gap / 1000) - droid.shipDx) * velocityBlend;
  droid.shipDy += ((ship.y - droid.shipY) / (gap / 1000) - droid.shipDy) * velocityBlend;
  droid.shipX = ship.x;
  droid.shipY = ship.y;
  droid.time = time;

  const speed = Math.hypot(droid.shipDx, droid.shipDy);
  const offsetX = droid.x - ship.x;
  const offsetY = droid.y - ship.y;
  const azimuth = Math.atan2(offsetX, -offsetY);
  const damaged = ship.hp < ship.maxHp;
  if (!damaged) {
    if (droid.repairSpot !== undefined) droid.orbit = azimuth;
    droid.repairSpot = undefined;
    droid.repairTime = 0;
  } else if (droid.repairSpot === undefined) {
    // Begin in the ship's nearest quadrant. Each pass then advances one quadrant.
    const relativeAngle = angleBetween(ship.heading, azimuth);
    droid.repairSpot = (Math.floor(relativeAngle / REPAIR_SPOT_ANGLE) + 4) % 4;
  } else if (droid.repairTime >= REPAIR_SECONDS) {
    droid.repairSpot = (droid.repairSpot + 1) % 4;
    droid.repairTime = 0;
    droid.welding = false;
    droid.beamPower = 0;
  }

  // Keep the idle orbit in motion but turn it into an escort position when the ship accelerates.
  const traveling = Math.min(1, speed / 48);
  droid.orbit += (.9 * (1 - traveling) +
    clamp(angleBetween(droid.orbit, ship.heading + ESCORT_ANGLE) * 4.8, 5) * traveling) * seconds;
  const repairAngle = damaged ? (droid.repairSpot + .5) * REPAIR_SPOT_ANGLE : 0;
  const destination = damaged ? ship.heading + repairAngle : droid.orbit;
  droid.seamZ += ((damaged ? -.8 * Math.cos(repairAngle) : 0) - droid.seamZ) * ease(8, seconds);
  // Step around the hull when the desired side changes, instead of taking a shortcut through it.
  const turn = angleBetween(azimuth, destination);
  const radius = clearance + (damaged ? 2 + 8 * Math.min(1, Math.abs(turn)) : 17 + Math.min(14, speed * .05));
  const waypoint = azimuth + clamp(turn, .70);
  const targetX = ship.x + Math.sin(waypoint) * radius;
  const targetY = ship.y - Math.cos(waypoint) * radius;
  const desiredDx = droid.shipDx + (targetX - droid.x) * 5.6;
  const desiredDy = droid.shipDy + (targetY - droid.y) * 5.6;
  const limit = Math.max(1, Math.hypot(desiredDx, desiredDy) / MAX_SPEED);
  droid.dx += (desiredDx / limit - droid.dx) * ease(8, seconds);
  droid.dy += (desiredDy / limit - droid.dy) * ease(8, seconds);
  droid.x += droid.dx * seconds;
  droid.y += droid.dy * seconds;

  const distance = Math.hypot(droid.x - ship.x, droid.y - ship.y);
  if (distance < clearance) {
    const outward = distance ? Math.atan2(droid.x - ship.x, ship.y - droid.y) : azimuth;
    const nx = Math.sin(outward);
    const ny = -Math.cos(outward);
    droid.x = ship.x + nx * clearance;
    droid.y = ship.y + ny * clearance;
    const inward = Math.min(0, (droid.dx - droid.shipDx) * nx + (droid.dy - droid.shipDy) * ny);
    droid.dx -= nx * inward;
    droid.dy -= ny * inward;
  }

  const relativeX = ship.x - droid.x;
  const relativeY = ship.y - droid.y;
  const weldHeading = Math.atan2(relativeX, -relativeY);
  const approach = damaged && Math.hypot(relativeX, relativeY) <= clearance + (droid.welding ? 13 : 10) &&
    Math.abs(angleBetween(weldHeading + Math.PI, destination)) < (droid.welding ? .48 : .25);
  const flightSpeed = Math.hypot(droid.dx, droid.dy);
  const heading = approach ? weldHeading : flightSpeed > 8 ? Math.atan2(droid.dx, -droid.dy) : ship.heading;
  const steering = clamp(angleBetween(droid.heading, heading) * 8.5, 6.4);
  droid.heading += steering * seconds;
  const bank = clamp(-steering * .058, .28) * (1 - .75 * droid.toolDeploy);
  droid.bank += (bank - droid.bank) * ease(7, seconds);
  const pitch = Math.min(.19, flightSpeed / 850) * (1 - droid.toolDeploy) - .12 * droid.toolDeploy;
  droid.pitch += (pitch - droid.pitch) * ease(6, seconds);
  const altitude = approach ? .12 : .60 + .12 * Math.sin(droid.orbit * 2);
  droid.altitude += (altitude - droid.altitude) * ease(5, seconds);
  droid.thrust += (Math.min(1, flightSpeed / 190) - droid.thrust) * ease(9, seconds);
  const alignment = Math.abs(angleBetween(droid.heading, weldHeading));
  const wasWelding = droid.welding;
  droid.welding = approach && alignment < (wasWelding ? .54 : .36);
  droid.toolDeploy += (Number(approach) - droid.toolDeploy) * ease(6, seconds);
  const power = droid.welding ? droid.toolDeploy : 0;
  droid.beamPower += (power - droid.beamPower) * ease(power > droid.beamPower ? 13 : 18, seconds);
  if (droid.welding && droid.beamPower > .2) droid.repairTime += seconds;
  if ((wasWelding || droid.welding) && ship.hp > droid.lastHp) droid.lastHeal = time;
  droid.lastHp = ship.hp;
  return droid;
}
