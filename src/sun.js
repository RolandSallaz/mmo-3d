const TEXTURE_SIZE = 2048;
const CORONA_SCALE = 1.85;
const ROTATION_MS = 120_000;
const TWO_PI = 2 * Math.PI;
export const SUN_GLOW_SCALE = CORONA_SCALE;

function hash(x, y) {
  const bits = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0;
  return (Math.imul(bits ^ (bits >>> 13), 1274126177) >>> 0) / 4294967296;
}

function noise(x, y) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const s = x - i;
  const t = y - j;
  const u = s * s * (3 - 2 * s);
  const v = t * t * (3 - 2 * t);
  const top = hash(i, j) * (1 - u) + hash(i + 1, j) * u;
  const bottom = hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u;
  return top * (1 - v) + bottom * v;
}

function createSunTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = TEXTURE_SIZE;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(TEXTURE_SIZE, TEXTURE_SIZE);
  const { data } = image;
  const unit = 2 * CORONA_SCALE / TEXTURE_SIZE;

  for (let row = 0, index = 0; row < TEXTURE_SIZE; row++) {
    const y = (row + 0.5) * unit - CORONA_SCALE;
    for (let column = 0; column < TEXTURE_SIZE; column++, index += 4) {
      const x = (column + 0.5) * unit - CORONA_SCALE;
      const radius = Math.hypot(x, y);
      if (radius >= CORONA_SCALE) continue;

      data[index] = 255;
      if (radius < 1) {
        const depth = Math.sqrt(1 - radius * radius);
        const flow = noise(x * 8 + 34, y * 8 + 28);
        const bands = noise(x * 27 + flow * 3, y * 35 - flow * 3);
        const granules = Math.abs(2 * noise(x * 125 + bands, y * 125) - 1);
        const heat = flow * 0.34 + bands * 0.34 + granules * 0.32;
        const rim = Math.exp((radius - 1) * 145);
        data[index + 1] = 74 + 74 * depth + 106 * heat + 75 * rim;
        data[index + 2] = 12 + 40 * depth + 92 * heat ** 2 + 83 * rim;
        data[index + 3] = 110 + 145 * Math.min(1, (1 - radius) / unit);
      } else {
        const distance = radius - 1;
        const angle = Math.atan2(y, x);
        // Sample around a circle so the corona has no seam across the angle wrap.
        const activity = noise(41 + Math.cos(angle) * 3.5, 41 + Math.sin(angle) * 3.5);
        const flowAngle = angle + distance * (activity - 0.5) * 0.7;
        const flowX = Math.cos(flowAngle);
        const flowY = Math.sin(flowAngle);
        const plume = noise(67 + flowX * 9, 67 + flowY * 9);
        const fineScale = 45 / (1 + 1.5 * distance);
        const fibers = noise(103 + flowX * fineScale, 103 + flowY * fineScale);
        const rim = 88 * Math.exp(-distance * 27);
        const haze = 22 * Math.exp(-distance * 7);
        const stream = 225 * (activity * 0.55 + plume * 0.45) ** 3 *
          (0.35 + 0.65 * fibers ** 2) * Math.exp(-distance * (4.5 + 5 * (1 - plume)));
        const edge = 1 - distance / (CORONA_SCALE - 1);
        data[index + 1] = 91 + 104 * Math.exp(-distance * 12);
        data[index + 2] = 27 + 110 * Math.exp(-distance * 17);
        data[index + 3] = (rim + haze + stream) * edge ** 2;
      }
    }
  }

  ctx.putImageData(image, 0, 0);
  return canvas;
}

function drawStreamers(ctx, radius, seconds, streamers) {
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (const { angle, length, bend, phase, width, brightness } of streamers) {
    const wave = seconds * 0.62 + phase;
    const reach = radius * length * (0.87 + 0.13 * Math.sin(wave));
    const drift = radius * (bend + 0.036 * Math.sin(wave * 1.21));
    const thickness = radius * width;
    const pulse = 0.28 + 0.3 * (0.5 + 0.5 * Math.sin(wave - 1));
    ctx.save();
    ctx.rotate(angle);
    const light = ctx.createLinearGradient(radius, 0, radius + reach, 0);
    light.addColorStop(0, "rgba(255, 220, 164, 0.08)");
    light.addColorStop(0.08, "rgba(255, 211, 148, 0.54)");
    light.addColorStop(pulse - 0.12, "rgba(255, 154, 80, 0.24)");
    light.addColorStop(pulse, "rgba(255, 188, 116, 0.42)");
    light.addColorStop(pulse + 0.19, "rgba(255, 121, 57, 0.12)");
    light.addColorStop(1, "rgba(255, 94, 44, 0)");
    ctx.fillStyle = light;
    const intensity = brightness * (0.76 + 0.24 * Math.sin(wave + 0.8));
    for (const spread of [3.6, 1.8, 0.85]) {
      const halfWidth = thickness * spread;
      ctx.globalAlpha = intensity / spread;
      ctx.beginPath();
      ctx.moveTo(radius, -halfWidth * 0.35);
      ctx.bezierCurveTo(radius + reach * 0.24, drift * 0.05 - halfWidth,
        radius + reach * 0.60, drift * 0.40 - halfWidth * 0.65, radius + reach, drift);
      ctx.bezierCurveTo(radius + reach * 0.60, drift * 0.40 + halfWidth * 0.65,
        radius + reach * 0.24, drift * 0.05 + halfWidth, radius, halfWidth * 0.35);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
}

export function createSunRenderer() {
  const disk = createSunTexture();
  const streamers = Array.from({ length: 64 }, (_, index) => {
    // Group fine strands into uneven fans with shared curvature and motion.
    const group = Math.floor(index / 8);
    const angle = (group + hash(group, 19) * 0.7) * TWO_PI / 8;
    return {
      angle: angle + (hash(index, 23) - 0.5) * 0.23,
      length: 0.10 + 0.41 * hash(index, 27) ** 1.6,
      bend: (hash(group, 31) - 0.5) * 0.44 + (hash(index, 35) - 0.5) * 0.085,
      phase: TWO_PI * hash(group, 39) + hash(index, 43),
      width: 0.001 + 0.0032 * hash(index, 47),
      brightness: 0.16 + 0.38 * hash(index, 51),
    };
  });
  return (ctx, x, y, radius, time) => {
    const angle = (time % ROTATION_MS) * TWO_PI / ROTATION_MS;
    const glow = radius * CORONA_SCALE;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(disk, -glow, -glow, glow * 2, glow * 2);
    drawStreamers(ctx, radius, time / 1000, streamers);
    ctx.restore();
  };
}
