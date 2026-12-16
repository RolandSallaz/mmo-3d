import { circleVisible, segmentVisible } from "./camera.js";
import { drawExplosion, EXPLOSION_MS } from "./explosion-effect.js";
import { sampleMotion } from "./motion.js";

export function syncMissiles(sprites, state, time) {
  for (const id of sprites.keys()) {
    if (!state.has(id)) sprites.delete(id);
  }
  for (const [id, missile] of state) {
    let sprite = sprites.get(id);
    if (!sprite) {
      sprite = { id: `missile:${id}`, x: missile.x, y: missile.y, trail: [], owner: missile.owner, missile: true, nickname: "Ракета «Вихрь»" };
      sprites.set(id, sprite);
    }
    sprite.hp = missile.hp;
    sampleMotion(sprite, missile, time);
  }
}

export function drawMissiles(context, sprites, impacts, originX, originY, time, view) {
  if (!sprites.size && !impacts.length) return false;
  const { width, height, particleStep } = view;
  context.save();
  context.lineCap = "round";
  let visible = false;
  for (const missile of sprites.values()) {
    const x = originX + missile.x;
    const y = originY + missile.y;
    const trail = missile.trail;
    const near = circleVisible(x, y, 70, width, height);
    if (!near && !trail.length) continue;
    const last = trail.at(-1);
    if (!last || (missile.x - last.x) ** 2 + (missile.y - last.y) ** 2 > 25) {
      trail.push({ x: missile.x, y: missile.y });
      if (trail.length > 11) trail.shift();
    }
    let inView = near;
    for (let i = trail.length - 1; i > 0; i -= particleStep) {
      const previous = trail[Math.max(0, i - particleStep)];
      if (!segmentVisible(originX + previous.x, originY + previous.y,
        originX + trail[i].x, originY + trail[i].y, 2, width, height)) continue;
      inView = true;
      context.strokeStyle = `rgba(179, 211, 180, ${0.45 * i / trail.length})`;
      context.lineWidth = 3 - 1.5 * i / trail.length;
      context.beginPath();
      context.moveTo(originX + previous.x, originY + previous.y);
      context.lineTo(originX + trail[i].x, originY + trail[i].y);
      context.stroke();
    }
    if (!inView) trail.length = 0;
    else visible = true;
  }
  context.restore();

  for (let i = impacts.length - 1; i >= 0; i--) {
    const impact = impacts[i];
    const age = Math.max(0, time - impact.time);
    if (age >= (impact.explosion ? EXPLOSION_MS : 240)) {
      impacts.splice(i, 1);
    } else if (impact.explosion) {
      if (drawExplosion(context, originX + impact.explosion.x, originY + impact.explosion.y, age, impact.time / 1000, view)) visible = true;
    } else if (circleVisible(originX + impact.x, originY + impact.y, 35, width, height)) {
      visible = true;
      context.save();
      context.globalCompositeOperation = "lighter";
      context.globalAlpha = (1 - age / 240) ** 1.6;
      context.fillStyle = "#ffc879";
      context.shadowColor = "#ff8b36";
      if (particleStep === 1) context.shadowBlur = 10;
      context.beginPath();
      context.arc(originX + impact.x, originY + impact.y, 3 + age / 28, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
  }
  return visible;
}
