import { segmentVisible } from "./camera.js";
import { engineModel } from "../shared/equipment.js";
import { PATROL_HULL, PATROL_NOZZLE, PIRATE_NOZZLE, SHIP_HULL_Y, projectShipPoint, shipYaw } from "../shared/ship-geometry.js";

const LIFETIME = 280;
const SAMPLE_MS = 20;
const CAPACITY = Math.ceil(LIFETIME / SAMPLE_MS) + 1;

// Store world positions so a turn bends the wake and moving the camera never stretches it.
function createTrail() {
  return { points: Array.from({ length: CAPACITY }, () => ({})), head: 0, count: 0, last: -Infinity };
}

function drawTrail(ctx, trail, time, x, y, originX, originY, color, thrust, width, height) {
  const { points, head } = trail;
  const previous = points[head];
  if (time - trail.last > LIFETIME || Math.abs(previous.x - x) > 160 || Math.abs(previous.y - y) > 160) {
    trail.count = 0;
  }
  if (thrust && time - trail.last >= SAMPLE_MS) {
    trail.head = (head + 1) % CAPACITY;
    const point = points[trail.head];
    point.x = x;
    point.y = y;
    point.time = trail.last = time;
    trail.count = Math.min(CAPACITY, trail.count + 1);
  }
  ctx.strokeStyle = color;
  for (let i = 0; i < trail.count; i++) {
    const point = points[(trail.head + CAPACITY - i) % CAPACITY];
    const power = 1 - (time - point.time) / LIFETIME;
    if (power <= 0) break;
    if ((i || thrust) && segmentVisible(originX + x, originY + y, originX + point.x, originY + point.y, 5, width, height)) {
      ctx.beginPath();
      ctx.moveTo(originX + x, originY + y);
      ctx.lineTo(originX + point.x, originY + point.y);
      ctx.globalAlpha = power * .13;
      ctx.lineWidth = 9 * power;
      ctx.stroke();
      ctx.globalAlpha = power * power * .58;
      ctx.lineWidth = 3 * power;
      ctx.stroke();
    }
    x = point.x;
    y = point.y;
  }
}

export function createEngineTrails() {
  const trails = new WeakMap();
  return (ctx, entries, observer, width, height, time) => {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (const sprite of entries) {
      const thrust = time < sprite.thrustUntil;
      let pair = trails.get(sprite);
      if (!thrust && (!pair || time - pair[0].last > LIFETIME)) continue;
      if (!pair) {
        pair = [createTrail(), createTrail()];
        trails.set(sprite, pair);
      }
      const capsule = sprite.model === "capsule";
      const pirate = sprite.model === "pirate";
      const nozzle = pirate ? PIRATE_NOZZLE : sprite.model === PATROL_HULL ? PATROL_NOZZLE : undefined;
      const yaw = shipYaw(sprite.heading);
      for (let i = 0; i < (capsule ? 1 : 2); i++) {
        const offset = projectShipPoint(capsule ? 0 : (nozzle?.x ?? .69) * (i ? 1 : -1),
          nozzle?.y ?? (SHIP_HULL_Y + (capsule ? 0 : .06)), (nozzle?.z ?? (capsule ? 1.3 : 1.75)) + .65, yaw);
        const engine = i && sprite.model === "courier" ? sprite.secondaryEngineModel : sprite.engineModel;
        drawTrail(ctx, pair[i], time, sprite.x + offset.x, sprite.y + offset.y,
          width / 2 - observer.x, height / 2 - observer.y, pirate ? "#ff902c" : engineModel(engine).exhaust[0], thrust, width, height);
      }
    }
    ctx.restore();
  };
}
