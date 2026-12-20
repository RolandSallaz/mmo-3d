import { glow, streak, drawSkyObject } from "./sky-objects.js";
import { createParticleRenderer } from "./particles-gl.js";
import { createSpiral, spiralPoints } from "./spiral.js";
import { createNebula } from "./nebula-gl.js";
import { hash } from "./space-textures.js";

const zones = { veil: 1, drift: 1, crucible: 2, ochre: 2, nival: 1, "frost-belt": 1, saffron: 2, "copper-belt": 2, "quiet-harbor": 3, "deep-field": 4 };
const accents = ["#ffd89c", "#81fff0", "#ffba62", "#ff6151", "#59ffc1"];
const colors = accents.map(hex => new Float32Array(hex.slice(1).match(/../g).map(value => parseInt(value, 16) / 255)));
const wrap = (n, size) => n - Math.floor(n / size) * size;
const points = Array.from({ length: 180 }, (_, i) => ({
  u: hash(i, 1, 23), v: hash(i, 2, 87), depth: hash(i, 3, 92), phase: hash(i, 4, 17) * 6.28,
}));

function event(c, w, h, t, zone) {
  const index = Math.floor(t / 19);
  const age = t % 19;
  if (age > 8) return;
  const x = (.15 + hash(index, zone, 4) * .7) * w;
  const y = (.13 + hash(index, zone, 7) * .62) * h;
  const color = accents[zone];
  const kind = index % 5;
  if (kind === 0 || kind === 2) {
    // Comet or a loose meteor shower.
    for (let i = 0; i < (kind ? 13 : 1); i++) {
      const p = kind ? (age - points[i].u * 6) / 1.4 : age / 8;
      if (p <= 0 || p >= 1) continue;
      const a = Math.sin(p * Math.PI);
      const px = x + (p - .5) * w * .6 + (kind ? (points[i].v - .5) * w : 0);
      const py = y + (p - .5) * h * .35;
      streak(c, px, py, w * .1, h * .058, "#aadfff", a * .55, kind ? 1 : 2);
      glow(c, px, py, kind ? 4 : 11, "#ceeeff", a);
    }
  } else if (kind === 1 || zone === 3) {
    // Sheet lightning in the clouds, or distant exchanges over the pirate port.
    for (let i = 0; i < 4; i++) {
      const a = Math.exp(-Math.abs(age - i * 1.3 - 1) * 4);
      if (a < .01) continue;
      const px = x + points[i].u * 130;
      glow(c, px, y, zone === 3 ? 36 : 180, color, a * .4);
      if (zone === 3) streak(c, px, y, i % 2 ? 80 : -80, 14, color, a * .7);
      else {
        c.beginPath();
        c.moveTo(px, y);
        for (let j = 1; j < 12; j++) c.lineTo(px + j * 5, y + j * 3 + points[j+i].v * 14);
        c.strokeStyle = "#eceaff";
        c.lineWidth = .8;
        c.globalAlpha = a * .42;
        c.stroke();
      }
    }
  } else if (kind === 3) {
    const a = Math.sin(Math.PI * age / 8) ** 6;
    glow(c, x, y, 95, color, a * .5);
    glow(c, x, y, 15, "#ffffff", a);
    for (const sign of [-1, 1]) streak(c, x, y, sign * 88, 0, color, a);
  } else if (age < 5) {
    const p = age / 5;
    const px = x + 120 * p + 600 * p ** 22;
    const a = Math.sin(p * Math.PI) ** .4;
    streak(c, px, y, 9 + 340 * p ** 20, 0, "#9cdfff", a, 2);
    glow(c, px, y, 5 + 23 * p ** 9, "#dcefff", a);
  }
}

const skySettings = {
  performance: { limit: 480, interval: .25, particles: 28 },
  low: { limit: 480, interval: .125, particles: 52 },
  medium: { limit: 720, interval: .08, particles: points.length },
  high: { limit: 1080, interval: .05, particles: points.length },
  ultra: { limit: 1600, interval: .033, particles: points.length },
};

export function createLiveSpace() {
  let galaxy, spiral, particles, gpu = false, combined = false;
  const background = { version: 0 };
  const staticStars = {};
  let nebula, lastX, lastY, lastTime, vx = 0, vy = 0;
  // Slow distant effects share a surface. Nearby particles and parallax
  // remain at display rate, independent of the sky's refresh interval.
  const sky = document.createElement("canvas");
  const paint = sky.getContext("2d", { alpha: false });
  let previousSystem, previousQuality, lastPaint = -Infinity;
  function drawSky(target, w, h, x, y, t, zone, system, quality, low) {
    const { limit, interval } = skySettings[quality];
    const ratio = Math.min(target.getTransform().a, limit / Math.max(w, h));
    // The landmark is anchored in the upper left. Keep full texel density
    // but omit the empty margins from the animated Canvas upload.
    const fullWidth = Math.max(1, Math.round(w * ratio));
    const fullHeight = Math.max(1, Math.round(h * ratio));
    const crop = combined && !low && system !== "frost-belt";
    background.remnant = combined && !low && system === "copper-belt";
    const blank = crop && (system === "lumena" || background.remnant);
    const reach = system === "drift" || system === "ochre" ? 240 : 190;
    const pad = reach * Math.min(fullWidth / 680, fullHeight / 425);
    const width = !crop ? fullWidth : blank ? 1 : Math.ceil(fullWidth * .25 + pad);
    const height = !crop ? fullHeight : blank ? 1 : Math.ceil(fullHeight * .31 + pad);
    background.uScale = fullWidth / width;
    background.vScale = fullHeight / height;
    if (sky.width !== width || sky.height !== height) {
      sky.width = width;
      sky.height = height;
      lastPaint = -Infinity;
    }
    if (system !== previousSystem || quality !== previousQuality || t - lastPaint >= interval - .001) {
      previousSystem = system;
      previousQuality = quality;
      lastPaint = t;
      paint.save();
      paint.setTransform(fullWidth / w, 0, 0, fullHeight / h, 0, 0);
      paint.clearRect(0, 0, w, h);
      paint.globalCompositeOperation = "lighter";
      paintSky(paint, w, h, x, y, t, zone, system, quality, low);
      paint.restore();
      // Fully GPU-rendered systems share one blank landmark texel.
      if (!blank || !background.blank) background.version++;
      background.blank = blank;
    }
    if (!combined) target.drawImage(sky, 0, 0, w, h);
  }

  function paintSky(c, w, h, x, y, t, zone, system, quality, low) {
    const px = w * (.215 - Math.sin(x / 16000) * .035);
    const py = h * (.255 - Math.sin(y / 16000) * .055);
    const scale = Math.min(w / 680, h / 425);
    background.field = low ? null : [w, h, x, y, t, zone, quality, px, py, scale];
    if (!combined || low) {
      if (!low) nebula ??= createNebula() ?? (() => null);
      const field = !low && nebula(...background.field);
      if (field) {
        c.globalAlpha = zone === 3 ? .95 : .86;
        c.drawImage(field, 0, 0, w, h);
      } else {
        glow(c, w * (.5 + .3 * Math.sin(t * .04)), h * .35, h * .6, accents[zone], .13);
      }
    }
    spiral = undefined;
    if (system === "lumena" || (!low && system === "belt")) {
      galaxy ??= createSpiral();
      const home = system === "lumena";
      const galaxyX = w * ((home ? .19 : .72) - Math.sin(x / 16000) * .035);
      const galaxyY = h * (.23 - Math.sin(y / 16000) * .055);
      const radius = Math.min(w * .34, h * .53) * (home ? 1 : .35);
      const count = low ? 160 : spiralPoints.length;
      spiral = { x: galaxyX, y: galaxyY, radius, count, width: w, height: h };
      if (combined) spiral.disks = galaxy;
      else galaxy(c, galaxyX, galaxyY, radius, t, gpu ? 0 : count);
    }
    if (!background.remnant) drawSkyObject(c, system, px, py, scale, t, low);
  }

  function renderer() {
    if (particles === undefined) particles = createParticleRenderer(points, spiralPoints) ?? null;
    return particles;
  }

  function draw(c, w, h, x, y, time, system, quality, layers, layerCount, opacity, busy) {
    const zone = zones[system] ?? 0;
    const low = quality === "low" || quality === "performance";
    const t = time / 1000;
    const dt = t - lastTime;
    if (dt > 0 && dt < .25 && Math.hypot(x - lastX, y - lastY) < 400) {
      const blend = 1 - Math.exp(-dt * 9);
      vx += ((x - lastX) / dt - vx) * blend;
      vy += ((y - lastY) / dt - vy) * blend;
    } else vx = vy = 0;
    lastTime = t;
    lastX = x;
    lastY = y;
    c.save();
    c.globalCompositeOperation = "lighter";
    const ready = Boolean(renderer()?.ready);
    const merge = Boolean(particles?.hasSky);
    if (gpu !== ready || combined !== merge) {
      gpu = ready;
      combined = merge;
      lastPaint = -Infinity;
    }
    drawSky(c, w, h, x, y, t, zone, system, quality, low);
    const count = Math.ceil(skySettings[quality].particles * (busy ? .55 : 1));
    if (gpu) {
      // Zoom can change the world bounds between cached sky refreshes.
      if (spiral && (spiral.width !== w || spiral.height !== h)) {
        spiral.x *= w / spiral.width;
        spiral.y *= h / spiral.height;
        spiral.radius *= w / spiral.width;
        spiral.width = w;
        spiral.height = h;
      }
      background.spiral = spiral;
      background.time = t;
      background.image = sky;
      background.layers = layers;
      background.count = layerCount;
      background.opacity = opacity;
      particles.draw(c, w, h, x, y, vx, vy, t, colors[zone], zone === 3, count, spiral,
        combined ? background : undefined);
    } else drawCanvasParticles(c, w, h, x, y, t, zone, count);
    event(c, w, h, t, zone);
    c.restore();
  }

  function drawCanvasParticles(c, w, h, x, y, t, zone, count) {
    const speed = Math.hypot(vx, vy);
    const stretch = Math.min(24, speed * .038) / Math.max(1, speed);
    for (let i = 0; i < count; i++) {
      const { u, v, depth, phase } = points[i];
      const dust = i % 3 !== 0;
      const z = dust ? .35 + depth * .58 : .09;
      const px = wrap(u * w - x * z + (dust ? t * (depth * 10 - 4) : 0), w + 40) - 20;
      const py = wrap(v * h - y * z + (dust ? t * 3 : 0), h + 40) - 20;
      const a = .5 + .44 * Math.sin(phase + t * (.45 + depth));
      if (!dust) glow(c, px, py, 2 + depth * 4, i % 2 ? accents[zone] : "#cbeaff", a * .8);
      c.fillStyle = dust ? accents[zone] : "#ffffff";
      c.globalAlpha = dust ? .11 + .26 * depth : a;
      const size = .6 + depth;
      c.fillRect(px, py, size, size);
      if (speed > 45) streak(c, px, py, -vx * stretch * z, -vy * stretch * z,
        dust ? accents[zone] : "#dfedff", Math.min(.38, (speed - 45) / 690), size);
      if (dust && i % 23 === 1) {
        c.save();
        c.translate(px, py);
        c.rotate(phase + t * .24);
        c.fillStyle = zone === 3 ? "#935f59" : "#8997bc";
        const r = zone === 3 ? 9 : 3;
        c.fillRect(-r, -1, r * 2, 2);
        c.fillRect(-r * .5, -r * .6, r * .4, r);
        c.restore();
      }
    }
  }
  draw.hasSky = () => Boolean(renderer()?.hasSky);
  draw.stars = (ctx, w, h, x, y, layers, count, opacity) => {
    staticStars.layers = layers;
    staticStars.count = count;
    staticStars.opacity = opacity;
    particles.drawStars(ctx, w, h, x, y, staticStars);
  };
  draw.tunnel = (ctx, x, y, w, h, progress) => drawTunnel(ctx, x, y, w, h, progress, renderer());
  draw.beginBursts = (ctx, scale) => renderer()?.beginBursts(ctx, scale);
  return draw;
}

export function drawTunnel(c, x, y, width, height, progress, particles) {
  const extent = Math.hypot(width, height);
  c.save();
  c.translate(x, y);
  c.globalCompositeOperation = "lighter";
  c.globalAlpha = Math.sin(progress * Math.PI) * .68;
  if (particles?.drawTunnel(c, x, y, width, height, progress)) {
    c.restore();
    return;
  }
  c.strokeStyle = "#96ddff";
  for (const { u, depth, phase } of points) {
    const d = wrap(u + progress * 1.35, 1);
    const radius = extent * (.025 + .66 * d ** 3);
    const dx = Math.cos(phase) * radius, dy = Math.sin(phase) * radius;
    c.lineWidth = .45 + depth * d * 2;
    c.beginPath();
    c.moveTo(dx, dy);
    c.lineTo(dx * .64, dy * .64);
    c.stroke();
  }
  c.restore();
}
