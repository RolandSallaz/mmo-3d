import { circleVisible } from "./camera.js";
const IMPACT_DURATION = 1150;
let dustTexture;

function noise(seed) {
  const bits = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967296;
}

function dust(ctx, x, y, size) {
  if (!dustTexture) {
    dustTexture = document.createElement("canvas");
    dustTexture.width = dustTexture.height = 48;
    const paint = dustTexture.getContext("2d");
    const gradient = paint.createRadialGradient(24, 24, 1, 24, 24, 24);
    gradient.addColorStop(0, "#a99984a0");
    gradient.addColorStop(.45, "#7f746870");
    gradient.addColorStop(1, "#655d5700");
    paint.fillStyle = gradient;
    paint.fillRect(0, 0, 48, 48);
  }
  ctx.drawImage(dustTexture, x - size, y - size, size * 2, size * 2);
}

export function drawMeteoriteWake(ctx, rock, id, x, y, time, step) {
  const speed = Math.hypot(rock.vx, rock.vy);
  if (!speed) return;
  const nx = -rock.vy / speed;
  const ny = rock.vx / speed;
  const tick = Math.floor(time / 22);
  ctx.save();
  for (let i = 0; i < 12; i += step) {
    const emitted = tick - i;
    const seed = emitted * 317 + Number(id) * 1723;
    const age = (time - emitted * 22) / 1000;
    const side = (noise(seed + 1) - .5) * (rock.radius * .72 + age * 49);
    const distance = age * speed * (.47 + noise(seed + 2) * .34) + rock.radius * .46;
    const px = x - distance * rock.vx / speed + nx * side;
    const py = y - distance * rock.vy / speed + ny * side;
    const opacity = Math.max(0, 1 - age / .26) ** 1.4;
    ctx.globalAlpha = opacity * .21;
    dust(ctx, px, py, 2 + age * 22 + noise(seed + 3) * 3);
    if (noise(seed + 4) < .53) {
      ctx.globalAlpha = opacity * .41;
      ctx.fillStyle = "#b7ab9c";
      const size = .55 + noise(seed + 5) * .8;
      ctx.fillRect(px - size / 2, py - size / 2, size, size);
    }
  }
  ctx.restore();
}

export function drawMeteoriteBreakups(ctx, impacts, models, width, height, originX, originY, time, step) {
  if (!impacts.length) return false;
  let visible = false;
  for (let index = impacts.length - 1; index >= 0; index--) {
    if (time - impacts[index].time >= IMPACT_DURATION) impacts.splice(index, 1);
  }
  ctx.save();
  for (const impact of impacts) {
    const age = (time - impact.time) / 1000;
    const x = originX + impact.x;
    const y = originY + impact.y;
    if (age < 0 || !circleVisible(x, y, 230, width, height)) continue;
    visible = true;
    const seed = Math.floor(impact.x * 11 + impact.y * 3);
    const bearing = Math.atan2(impact.vy, impact.vx);
    const distance = 1 - Math.exp(-age * 1.6);
    const fade = Math.max(0, 1 - age / 1.15);

    for (let i = 0; i < 14; i += step) {
      const n = noise(seed + i * 31);
      const angle = i * 2.399 + bearing;
      const spread = distance * (16 + 52 * n);
      ctx.globalAlpha = fade ** 1.7 * (.15 + n * .2);
      dust(ctx, x + Math.cos(angle) * spread, y + Math.sin(angle) * spread, 4 + n * 8 + age * 13);
    }
    for (let i = 0; i < 16; i += step) {
      const n = noise(seed + 61 + i * 25);
      const angle = bearing + i * 2.399;
      const travel = distance * (24 + n * 105);
      const px = x + Math.cos(angle) * travel;
      const py = y + Math.sin(angle) * travel;
      const hot = i < (impact.surface ? 9 : 5) && age < .38;
      ctx.globalAlpha = hot ? (1 - age / .38) ** 1.4 * .8 : fade * .64;
      ctx.fillStyle = hot ? (i % 2 ? "#ffc68a" : "#f9e2ba") : "#a39481";
      const size = .55 + n * (hot ? 1.7 : 2.25);
      ctx.beginPath();
      ctx.moveTo(px, py - size);
      ctx.lineTo(px + size, py + size * .42);
      ctx.lineTo(px - size * .6, py + size);
      ctx.closePath();
      ctx.fill();
    }
    for (let i = 0; i < 4; i += step) {
      const n = noise(seed + i * 41);
      const angle = bearing + i * 1.72;
      const travel = distance * (33 + n * 81);
      const radius = (impact.radius ?? 19) * (.24 + n * .19) * Math.min(1, fade * 3.2);
      if (radius < .4) continue;
      const px = x + Math.cos(angle) * travel + impact.vx * age * .065;
      const py = y + Math.sin(angle) * travel + impact.vy * age * .065;
      if (!circleVisible(px, py, radius * 1.6, width, height)) continue;
      models.push({
        id: i, x: px, y: py,
        radius,
        rotation: [angle + age * (3.2 + n), age * (4.5 + n) - i, -angle + age * 2.7],
        stretch: [.72 + n * .33, .58 + n * .24, 1.16 - n * .21],
      });
    }
  }
  ctx.restore();
  return visible;
}
