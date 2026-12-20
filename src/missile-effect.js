import { drawFlash, recycleEffect } from "./combat-effects.js";
import { circleVisible, segmentVisible } from "./camera.js";
import { drawExplosion, EXPLOSION_MS } from "./explosion-effect.js";
import { sampleMotion } from "./motion.js";

const HISTORY = 11;
const spareMissiles = [];
const spareImpacts = [];

export function addImpact(impacts, impact, time, explosion = impact.explosion) {
  const item = spareImpacts.pop() ?? {};
  item.explosion = explosion;
  item.x = impact.x;
  item.y = impact.y;
  item.time = time;
  impacts.push(item);
}

export function syncMissiles(sprites, state, time) {
  for (const id of sprites.keys()) {
    if (state.has(id)) continue;
    if (spareMissiles.length < 640) spareMissiles.push(sprites.get(id));
    sprites.delete(id);
  }
  for (const [id, missile] of state) {
    let sprite = sprites.get(id);
    const fresh = !sprite;
    if (fresh) {
      sprite = spareMissiles.pop() ?? { missile: true, nickname: "Ракета «Вихрь»" };
      sprite.id = `missile:${id}`;
      sprite.owner = missile.owner;
      sprite.count = sprite.head = 0;
      sprite.heading = 0;
      sprites.set(id, sprite);
    }
    sprite.hp = missile.hp;
    sampleMotion(sprite, missile, time, fresh);
  }
}

export function drawMissiles(context, sprites, impacts, originX, originY, time, view) {
  if (!sprites.size && !impacts.length) return false;
  const { width, height, particleStep } = view;
  context.save();
  context.lineCap = "round";
  let visible = false;
  // Canvas fallback batches equal-age segments, keeping the number of
  // strokes bounded for large salvos on devices without GPU particles.
  let paths;
  for (const missile of sprites.values()) {
    const x = originX + missile.x;
    const y = originY + missile.y;
    const near = circleVisible(x, y, 70, width, height);
    if (!near && !missile.count) continue;
    const trail = missile.points ??= new Float64Array(HISTORY * 2);
    let head = missile.head ?? 0;
    if (!missile.count || (missile.x - trail[head]) ** 2 + (missile.y - trail[head+1]) ** 2 > 25) {
      missile.head = head = (head + 2) % trail.length;
      trail[head] = missile.x;
      trail[head+1] = missile.y;
      missile.count = Math.min(HISTORY, (missile.count ?? 0) + 1);
    }
    let inView = near;
    const far = Math.abs(x - width / 2) > width * .35 || Math.abs(y - height / 2) > height * .35;
    const stride = particleStep > 1 && far && sprites.size >= 12 ? Math.max(3, particleStep) : particleStep;
    for (let i = missile.count - 1; i > 0; i -= stride) {
      const previous = (head + trail.length - 2 * Math.min(i, stride)) % trail.length;
      const ax = originX + trail[previous], ay = originY + trail[previous+1];
      const bx = originX + trail[head], by = originY + trail[head+1];
      head = previous;
      if (!segmentVisible(ax, ay, bx, by, 2, width, height)) continue;
      inView = true;
      const power = i / missile.count;
      if (view.bursts?.combat?.trail(ax, ay, bx, by, power)) continue;
      if (sprites.size >= 4) {
        paths ??= [];
        const path = paths[Math.round(power * HISTORY)] ??= new Path2D();
        path.moveTo(ax, ay);
        path.lineTo(bx, by);
        continue;
      }
      context.strokeStyle = "#b3d3b4";
      context.globalAlpha = .45 * power;
      context.lineWidth = 3 - 1.5 * power;
      context.beginPath();
      context.moveTo(ax, ay);
      context.lineTo(bx, by);
      context.stroke();
    }
    if (!inView) missile.count = 0;
    else visible = true;
  }
  if (paths) {
    context.strokeStyle = "#b3d3b4";
    for (let i = 0; i < paths.length; i++) {
      if (!paths[i]) continue;
      const power = i / HISTORY;
      context.globalAlpha = .45 * power;
      context.lineWidth = 3 - 1.5 * power;
      context.stroke(paths[i]);
    }
  }
  context.restore();

  for (let i = impacts.length - 1; i >= 0; i--) {
    const impact = impacts[i];
    const age = Math.max(0, time - impact.time);
    if (age >= (impact.explosion ? EXPLOSION_MS : 240)) {
      recycleEffect(impacts, i, spareImpacts);
    } else if (impact.explosion) {
      if (drawExplosion(context, originX + impact.explosion.x, originY + impact.explosion.y, age, impact.time / 1000, view)) visible = true;
    } else if (circleVisible(originX + impact.x, originY + impact.y, 35, width, height)) {
      visible = true;
      context.save();
      context.globalCompositeOperation = "lighter";
      context.globalAlpha = (1 - age / 240) ** 1.6;
      context.fillStyle = "#ffc879";
      drawFlash(context, originX + impact.x, originY + impact.y, "#ff8b36", 16 + age / 28);
      context.beginPath();
      context.arc(originX + impact.x, originY + impact.y, 3 + age / 28, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
  }
  return visible;
}
