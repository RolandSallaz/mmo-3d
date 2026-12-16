import { circleVisible } from "./camera.js";
const DURATION = 1100;
const TAU = Math.PI * 2;

export function createNoctilBurst({ x, y, radius }, time) {
  return { x, y, radius, time };
}

function canvasFragments(radius) {
  return Array.from({ length: 27 }, (_, index) => ({
    angle: index / 27 * TAU + Math.random() * .26,
    reach: radius * (1.25 + Math.random() * 2.2),
    size: 1.5 + Math.random() * 3,
    spin: (Math.random() - .5) * 12,
    shell: index % 3 === 0,
  }));
}

export function drawNoctilBursts(context, bursts, originX, originY, time, view) {
  let visible = false;
  for (let i = bursts.length - 1; i >= 0; i--) {
    const { x, y, radius, time: start } = bursts[i];
    const age = Math.max(0, time - start);
    const progress = age / DURATION;
    if (progress >= 1) {
      bursts.splice(i, 1);
      continue;
    }

    if (!circleVisible(originX + x, originY + y, radius * 3.6 + 9, view.width, view.height)) continue;
    visible = true;
    context.save();
    context.translate(originX + x, originY + y);
    const expansion = 1 - (1 - progress) ** 3;
    const flash = Math.max(0, 1 - age / 220) ** 2;
    const glowRadius = radius * (.85 + expansion * 2.3);
    const glow = context.createRadialGradient(0, 0, 0, 0, 0, glowRadius);
    glow.addColorStop(0, `rgba(215, 255, 247, ${flash})`);
    glow.addColorStop(.32, `rgba(60, 220, 215, ${.65 * flash + .18 * (1 - progress) ** 2})`);
    glow.addColorStop(1, "#104e6200");
    context.fillStyle = glow;
    context.fillRect(-glowRadius, -glowRadius, glowRadius * 2, glowRadius * 2);

    if (view.bursts?.noctil(originX + x, originY + y, progress, start / 1000, radius)) {
      context.restore();
      continue;
    }
    const fragments = bursts[i].fragments ??= canvasFragments(radius);
    const count = view.particleStep === 3 ? 10 : Math.ceil(fragments.length / view.particleStep);
    for (let j = 0; j < count; j++) {
      const { angle, reach, size, spin, shell } = fragments[Math.floor(j * fragments.length / count)];
      const travel = shell ? progress * .55 + expansion * .45 : expansion;
      const distance = radius * .15 + reach * travel;
      context.save();
      context.translate(Math.cos(angle) * distance, Math.sin(angle) * distance);
      context.rotate(shell ? angle + spin * progress : angle);
      context.globalAlpha = (1 - progress) ** (shell ? 1.15 : 1.65);
      context.beginPath();
      if (shell) {
        context.moveTo(-size, -size * .3);
        context.lineTo(size * .45, -size * .85);
        context.lineTo(size, size * .35);
        context.lineTo(-size * .4, size * .75);
        context.closePath();
        context.fillStyle = "#203c50";
        context.strokeStyle = "#80c7d0";
      } else {
        const stretch = 1.65 - progress * .65;
        context.ellipse(0, 0, size * stretch, size * .6, 0, 0, TAU);
        context.fillStyle = "#429da6";
        context.strokeStyle = "#a5ede5";
      }
      context.fill();
      context.lineWidth = .7;
      context.stroke();
      context.restore();
    }
    context.restore();
  }
  return visible;
}
