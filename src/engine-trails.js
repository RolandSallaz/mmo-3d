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

function collectTrail(paths, trail, time, x, y, originX, originY, thrust, width, height, batch, color, interval) {
  const { points, head } = trail;
  const previous = points[head];
  if (time - trail.last > LIFETIME || Math.abs(previous.x - x) > 160 || Math.abs(previous.y - y) > 160) {
    trail.count = 0;
  }
  if (thrust && time - trail.last >= interval) {
    trail.head = (head + 1) % CAPACITY;
    const point = points[trail.head];
    point.x = x;
    point.y = y;
    point.time = trail.last = time;
    trail.count = Math.min(CAPACITY, trail.count + 1);
  }
  let fallback = false;
  let startX = originX + x, startY = originY + y;
  for (let i = 0; i < trail.count; i++) {
    const point = points[(trail.head + CAPACITY - i) % CAPACITY];
    const power = 1 - (time - point.time) / LIFETIME;
    if (power <= 0) {
      trail.count = i;
      break;
    }
    const endX = originX + point.x, endY = originY + point.y;
    const inside = startX >= 0 && startX <= width && startY >= 0 && startY <= height;
    if ((i || thrust) && (inside || segmentVisible(startX, startY, endX, endY, 6, width, height)) &&
        !batch?.add(startX, startY, endX, endY, color, power)) {
      // Ships normally sample at exactly the same frame time. One shared
      // path per age and color preserves the original width and fade.
      let path = paths.get(point.time);
      if (!path) {
        path = new Path2D();
        paths.set(point.time, path);
      }
      fallback = true;
      path.moveTo(startX, startY);
      path.lineTo(endX, endY);
    }
    startX = endX;
    startY = endY;
  }
  return fallback;
}

export function createEngineTrails() {
  const trails = new WeakMap();
  const groups = new Map();
  const nozzleOffset = {};
  return (ctx, entries, observer, width, height, time, batch, selection) => {
    let fallback = false;
    for (const paths of groups.values()) paths.clear();
    for (const sprite of entries) {
      const thrust = time < sprite.thrustUntil;
      let pair = trails.get(sprite);
      if (pair && pair.model !== sprite.model) {
        trails.delete(sprite);
        pair = undefined;
      }
      if (!thrust && (!pair || time - pair.jets[0].last > LIFETIME)) continue;
      if (!pair) {
        pair = { model: sprite.model, jets: [createTrail(), createTrail()] };
        trails.set(sprite, pair);
      }
      const capsule = sprite.model === "capsule";
      const pirate = sprite.model === "pirate";
      const nozzle = pirate ? PIRATE_NOZZLE : sprite.model === PATROL_HULL ? PATROL_NOZZLE : undefined;
      const distant = !sprite.local && (selection == null || sprite.id !== selection) &&
        (sprite.x - observer.x) ** 2 + (sprite.y - observer.y) ** 2 > 495 ** 2;
      const yaw = shipYaw(sprite.heading);
      for (let i = 0; i < (capsule ? 1 : 2); i++) {
        const offset = projectShipPoint(capsule ? 0 : (nozzle?.x ?? .69) * (i ? 1 : -1),
          nozzle?.y ?? (SHIP_HULL_Y + (capsule ? 0 : .06)), (nozzle?.z ?? (capsule ? 1.3 : 1.75)) + .65, yaw, nozzleOffset);
        const engine = i && sprite.model === "courier" ? sprite.secondaryEngineModel : sprite.engineModel;
        const color = pirate ? "#ff902c" : engineModel(engine).exhaust[0];
        if (!groups.has(color)) groups.set(color, new Map());
        if (collectTrail(groups.get(color), pair.jets[i], time, sprite.x + offset.x, sprite.y + offset.y,
          width / 2 - observer.x, height / 2 - observer.y, thrust, width, height, batch, color, distant ? 50 : SAMPLE_MS)) fallback = true;
      }
    }
    if (!fallback) return;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (const [color, paths] of groups) {
      if (!paths.size) continue;
      ctx.strokeStyle = color;
      for (const [when, path] of paths) {
        const power = 1 - (time - when) / LIFETIME;
        ctx.globalAlpha = power * .13;
        ctx.lineWidth = 9 * power;
        ctx.stroke(path);
        ctx.globalAlpha = power * power * .58;
        ctx.lineWidth = 3 * power;
        ctx.stroke(path);
      }
    }
    ctx.restore();
  };
}
