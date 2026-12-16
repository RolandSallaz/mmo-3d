import { circleVisible } from "./camera.js";
import { CORONA_SCALE, hash, paintSunTexture } from "./sun-texture.js";

const ROTATION_MS = 120_000;
const TWO_PI = 2 * Math.PI;
export const SUN_GLOW_SCALE = CORONA_SCALE;

function drawStreamers(ctx, radius, seconds, streamers, x, y, rotation, width, height, cold) {
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (const { angle, length, bend, phase, width: strandWidth, brightness } of streamers) {
    const wave = seconds * 0.62 + phase;
    const reach = radius * length * (0.87 + 0.13 * Math.sin(wave));
    const drift = radius * (bend + 0.036 * Math.sin(wave * 1.21));
    const thickness = radius * strandWidth;
    const middle = radius + reach / 2;
    if (!circleVisible(x + middle * Math.cos(rotation + angle), y + middle * Math.sin(rotation + angle),
      reach / 2 + Math.abs(drift) + 4 * thickness, width, height)) continue;
    const pulse = 0.28 + 0.3 * (0.5 + 0.5 * Math.sin(wave - 1));
    ctx.save();
    ctx.rotate(angle);
    const light = ctx.createLinearGradient(radius, 0, radius + reach, 0);
    light.addColorStop(0, cold ? "#a8edff14" : "rgba(255, 220, 164, 0.08)");
    light.addColorStop(0.08, cold ? "#9fe2ff8a" : "rgba(255, 211, 148, 0.54)");
    light.addColorStop(pulse - 0.12, cold ? "#58caff3d" : "rgba(255, 154, 80, 0.24)");
    light.addColorStop(pulse, cold ? "#7edaff6b" : "rgba(255, 188, 116, 0.42)");
    light.addColorStop(pulse + 0.19, cold ? "#39aaff1f" : "rgba(255, 121, 57, 0.12)");
    light.addColorStop(1, cold ? "#2299ff00" : "rgba(255, 94, 44, 0)");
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
  // Show a small textured disk immediately while the worker generates the full corona.
  let disk = paintSunTexture(document.createElement("canvas"), 256);
  if (typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined") {
    let worker;
    try {
      worker = new Worker(new URL("./sun-worker.js", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }) => {
        disk = data;
        worker.terminate();
      };
      worker.onerror = worker.onmessageerror = () => worker.terminate();
      worker.postMessage(2048);
    } catch {
      worker?.terminate();
    }
  }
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
  const sparse = streamers.filter((_, index) => index % 4 === 0);
  let blueDisk;
  return (ctx, x, y, radius, time, lowDetail, width, viewHeight, cold = false) => {
    // Tint once for Nival instead of filtering the entire corona every frame.
    if (cold && blueDisk?.width !== disk.width) {
      blueDisk = document.createElement("canvas");
      blueDisk.width = blueDisk.height = disk.width;
      const paint = blueDisk.getContext("2d");
      paint.filter = "hue-rotate(175deg)";
      paint.drawImage(disk, 0, 0);
    }
    const angle = (time % ROTATION_MS) * TWO_PI / ROTATION_MS;
    const glow = radius * CORONA_SCALE;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(cold ? blueDisk : disk, -glow, -glow, glow * 2, glow * 2);
    drawStreamers(ctx, radius, time / 1000, lowDetail ? sparse : streamers, x, y, angle, width, viewHeight, cold);
    if (!lowDetail) {
      // Loops rise from two points on the limb and slowly fade back into the corona.
      ctx.globalCompositeOperation = "screen";
      for (let i = 0; i < 5; i++) {
        ctx.rotate(2.4);
        const phase = (time / 18000 + i * .37) % 1;
        const height = radius * (.09 + .24 * phase);
        const direction = angle + (i + 1) * 2.4;
        if (!circleVisible(x + radius * Math.cos(direction), y + radius * Math.sin(direction),
          height * 1.5 + radius * .04, width, viewHeight)) continue;
        ctx.strokeStyle = cold ? "#49baff" : "#ff913b";
        for (const spread of [1, 4, 10]) {
          ctx.lineWidth = radius * .004 * spread;
          ctx.globalAlpha = Math.sin(phase * Math.PI) * .66 / Math.sqrt(spread);
          ctx.beginPath();
          ctx.moveTo(radius * .99, -radius * .09);
          ctx.bezierCurveTo(radius + height, -height, radius + height, height, radius * .99, radius * .09);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  };
}
