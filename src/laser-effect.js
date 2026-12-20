import { drawFlash, recycleEffect } from "./combat-effects.js";
import { circleVisible, segmentVisible } from "./camera.js";
import { LASER_MODELS } from "../shared/equipment.js";

import { drawExplosion, EXPLOSION_MS } from "./explosion-effect.js";

const recycled = [];

export function receiveLaserShots(effects, shots, time) {
  for (const shot of shots) {
    const model = LASER_MODELS[shot.model];
    if (!model) continue;
    const effect = recycled.pop() ?? {};
    effect.time = time;
    effect.modelId = shot.model;
    effect.model = model;
    effect.x = shot.x;
    effect.y = shot.y;
    effect.endX = shot.endX;
    effect.endY = shot.endY;
    effect.targetX = shot.targetX;
    effect.targetY = shot.targetY;
    effect.slotIndex = shot.slotIndex;
    effect.shooterId = shot.shooterId;
    effect.hit = shot.hit;
    effect.explosion = shot.explosion;
    effects.push(effect);
  }
}

export function drawLaserShots(context, effects, originX, originY, time, getMuzzle, view) {
  let visible = false;
  const { width, height, particleStep } = view;
  for (let index = effects.length - 1; index >= 0; index--) {
    const shot = effects[index];
    const age = Math.max(0, time - shot.time);
    const lifetime = shot.explosion ? EXPLOSION_MS : shot.model.lifetime;
    if (age >= lifetime) {
      recycleEffect(effects, index, recycled);
      continue;
    }

    if (shot.explosion) {
      if (drawExplosion(context, originX + shot.explosion.x, originY + shot.explosion.y, age, shot.time / 1000, view)) visible = true;
    }
    const progress = age / shot.model.lifetime;
    if (progress >= 1) continue;

    const muzzle = getMuzzle(shot);
    const startX = originX + muzzle.x;
    const startY = originY + muzzle.y;
    const x = originX + shot.endX;
    const y = originY + shot.endY;
    if (!segmentVisible(startX, startY, x, y, 24, width, height)) continue;
    visible = true;
    const opacity = (1 - progress) ** 1.35;
    const flash = 1 - age / 75;
    const hitRadius = shot.hit && !shot.explosion ? 18 * progress + 3 : 0;
    if (view.bursts?.combat?.laser(startX, startY, x, y, shot.model.color, opacity,
      flash, hitRadius, shot.time / 1000)) continue;
    context.save();
    context.globalCompositeOperation = "lighter";
    context.lineCap = "round";
    context.strokeStyle = shot.model.color;
    context.beginPath();
    context.moveTo(startX, startY);
    context.lineTo(x, y);
    context.lineWidth = 11;
    context.globalAlpha = 0.12 * opacity;
    context.stroke();
    context.lineWidth = 4;
    context.globalAlpha = 0.65 * opacity;
    context.stroke();
    context.strokeStyle = "#fff8ee";
    context.lineWidth = 1.4;
    context.globalAlpha = opacity;
    context.stroke();

    if (flash > 0 && circleVisible(startX, startY, 24, width, height)) {
      context.globalAlpha = flash;
      drawFlash(context, startX, startY, shot.model.color, 10 + 6 * flash);
      context.globalAlpha = opacity;
    }

    if (hitRadius && circleVisible(x, y, 23, width, height)) {
      const radius = hitRadius;
      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.strokeStyle = shot.model.color;
      context.lineWidth = 1.2;
      context.stroke();

      context.beginPath();
      for (let spark = 0; spark < 5; spark += particleStep) {
        const angle = spark * 2.4 + shot.time / 1000;
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        context.moveTo(x + dx * radius * 0.45, y + dy * radius * 0.45);
        context.lineTo(x + dx * radius, y + dy * radius);
      }
      context.stroke();
    }
    context.restore();
  }
  return visible;
}
