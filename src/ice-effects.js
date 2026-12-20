import { circleVisible } from "./camera.js";
import { ICE, FROST, frostZones } from "../shared/cryonite.js";

const TAU = Math.PI * 2;

const halos = new Map();
function halo(ctx, radius, color) {
  let image = halos.get(color);
  if (!image) {
    image = document.createElement("canvas");
    image.width = image.height = 128;
    const brush = image.getContext("2d");
    const gradient = brush.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, "#249fff00");
    brush.fillStyle = gradient;
    brush.fillRect(0, 0, 128, 128);
    halos.set(color, image);
  }
  ctx.drawImage(image, -radius, -radius, radius * 2, radius * 2);
}

// Two differently lit facets give the shard a bright cutting edge.
function shard(ctx, length, halfWidth) {
  ctx.beginPath();
  ctx.moveTo(-length * .45, 0);
  ctx.lineTo(0, -halfWidth);
  ctx.lineTo(length, 0);
  ctx.fillStyle = "#dcffff";
  ctx.fill();
  ctx.lineTo(0, halfWidth);
  ctx.closePath();
  ctx.strokeStyle = "#81ecff";
  ctx.lineWidth = .6;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-length * .45, 0);
  ctx.lineTo(0, halfWidth);
  ctx.lineTo(length, 0);
  ctx.fillStyle = "#499aff";
  ctx.fill();
}

export function drawIceBolt(ctx, x, y, heading, age) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  halo(ctx, 23, "#66edffeb");
  for (let i = 0; i < 7; i++) {
    const t = (age / 210 + i / 7) % 1;
    ctx.globalAlpha = 1 - t;
    ctx.fillStyle = "#c6fbff";
    ctx.fillRect(-t * 44, Math.sin(i * 8 + t * 3) * t * 8, 4, 1.5);
  }
  ctx.globalAlpha = 1;
  shard(ctx, 13, 4);
  ctx.restore();
}

export function drawIceBurst(ctx, x, y, progress, step = 1, bursts) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = 1 - progress;
  halo(ctx, 42, "#adfaff");
  if (bursts?.ice(x, y, progress)) {
    ctx.restore();
    return;
  }
  for (let i = 0; i < 18; i += step) {
    ctx.save();
    ctx.rotate(i * (step === 1 ? 2.4 : TAU / 18));
    ctx.translate((18 + i % 5 * 6) * (1 - (1 - progress) ** 3), 0);
    ctx.rotate(progress * (i % 2 ? 3 : -3));
    shard(ctx, 3 + i % 4, 1.4);
    ctx.restore();
  }
  ctx.restore();
}

export function drawIceWindup(ctx, alien, time) {
  ctx.save();
  ctx.translate(alien.x, alien.y);
  halo(ctx, alien.radius * 1.5, "#62eaffb0");
  for (let i = 0; i < 6; i++) {
    ctx.rotate(TAU / 6);
    const t = (time / 600 + i / 6) % 1;
    ctx.fillStyle = "#b4f7ff";
    ctx.fillRect((1.6 - t) * alien.radius, -1, 3, 1.5);
  }
  ctx.restore();
}

export function drawFrozenHull(ctx, sprite, x, y, remaining, demo = false) {
  if (!sprite.hp || remaining <= 0 || remaining > ICE.duration) return;
  const radius = sprite.model === "capsule" ? 17 : 28;
  const thaw = Math.max(0, 1 - remaining / 450);
  const growth = Math.min(1, (ICE.duration - remaining) / 220);
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = (1 - thaw) * growth;
  ctx.save();
  ctx.rotate(sprite.heading);
  halo(ctx, radius * 1.8, "#67dfff65");
  for (let i = 0; i < 12; i++) {
    ctx.rotate(TAU / 12);
    const r = radius * (.84 + .1 * Math.cos(i * 7)) * (1 + thaw * .65);
    ctx.beginPath();
    ctx.moveTo(r * (.25 + .19 * (i % 3)), 0);
    ctx.lineTo(r, -r * .28);
    ctx.lineTo(r, r * .28);
    ctx.fillStyle = i % 2 ? "#65bfff45" : "#ccfbff2e";
    ctx.fill();
    ctx.strokeStyle = "#ccfaff8f";
    ctx.lineWidth = .7;
    ctx.stroke();
    ctx.save();
    ctx.translate(r, 0);
    ctx.rotate(.24 * Math.sin(i * 8));
    shard(ctx, 3 + (i % 3) * 2, 1.8);
    ctx.restore();
  }
  ctx.restore();
  if (sprite.local) {
    ctx.translate(0, sprite.shield > 0 ? 144 : 122);
    ctx.font = "600 11px system-ui";
    ctx.textAlign = "center";
    ctx.fillStyle = "#071b30ef";
    ctx.beginPath();
    ctx.roundRect(-80, -64, 160, 23, 6);
    ctx.fill();
    ctx.fillStyle = "#bdf8ff";
    ctx.fillText(`❄ ${demo ? "Демо" : "Скорость"} −${ICE.slow * 100}% · ${(Math.ceil(remaining / 100) / 10).toFixed(1).replace(".", ",")} с`, 0, -49);
    ctx.fillStyle = "#68dfff";
    ctx.fillRect(-74, -43, 148 * remaining / ICE.duration, 2);
  }
  ctx.restore();
}

export function drawFrostStrike(ctx, boss, now, offsetX, offsetY, view) {
  if (!boss?.strikeAt) return;
  const left = boss.strikeAt - now;
  if (left < -480 || left > FROST.warningMs) return;
  const r = FROST.blastRadius;
  for (const zone of frostZones(boss)) {
    const x = zone.x + offsetX, y = zone.y + offsetY;
    if (!circleVisible(x, y, left > 0 ? Math.hypot(r + 32, 64) : 52, view.width, view.height)) continue;
    if (left <= 0) {
      drawIceBurst(ctx, x, y, -left / 480, view.particleStep, view.bursts);
      continue;
    }
    ctx.save();
    ctx.translate(x, y);
    const progress = 1 - left / FROST.warningMs;
    const tint = boss.triple ? "#e6a6ff" : "#82efff";
    ctx.fillStyle = tint + "22";
    ctx.strokeStyle = tint;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * (1 - progress), 0, TAU);
    ctx.strokeStyle = tint + "aa";
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 12; i++) {
      ctx.rotate(TAU / 12);
      ctx.save();
      ctx.translate(r, 0);
      ctx.rotate(Math.PI);
      shard(ctx, 5 + progress * 10, 3);
      ctx.restore();
    }
    ctx.fillStyle = "#071628ed";
    ctx.beginPath();
    ctx.roundRect(-63, -r - 31, 126, 21, 6);
    ctx.fill();
    ctx.fillStyle = tint;
    ctx.font = "600 11px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(`Ледяной удар · ${(left / 1000).toFixed(1).replace(".", ",")} с`, 0, -r - 17);
    ctx.restore();
  }
}
