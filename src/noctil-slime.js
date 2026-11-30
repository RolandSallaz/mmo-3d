const BUBBLES = [
  [-6, -2, 1.25], [-3.9, 2.8, .65], [-1.7, -3.6, .85],
  [.5, 1.4, 1.6], [3.7, -2.2, .7], [5.2, 1.8, 1.05],
  [7.3, -1.5, .4], [-1.1, 5, .55], [-7.3, 1.2, .4],
];
const TAU = Math.PI * 2;
export const SLIME_PICKUP_MS = 620;

export function paintNoctilSlime(context, phase, floating = false) {
  const flex = .6 * Math.sin(phase);
  const tug = .48 * Math.sin(phase - 1.05);
  context.save();
  if (floating) {
    const stretch = 1 + .035 * Math.sin(phase);
    context.scale(stretch, 1 / stretch);
  }
  context.beginPath();
  context.moveTo(-11.5, -1.6);
  context.bezierCurveTo(-11.9, -4.5, -8.2, -5.1, -6.3, -5 + flex);
  context.bezierCurveTo(-3.8, -5.1, -4.3, -8.2, -.4, -7.8);
  context.bezierCurveTo(2.8, -7.9, 2.9, -4.4, 5.8, -5.4 - tug);
  context.bezierCurveTo(9.4, -7, 11.5, -3.3, 10.5, -.6);
  context.bezierCurveTo(9.4, 1.7, 11.1, 4.5, 7.2, 5.6);
  context.bezierCurveTo(4.2, 6.7, 3.5, 4.5, .8, 6.1 - flex);
  context.bezierCurveTo(-2.1, 8, -7.3, 7.5, -8.1, 4.2);
  context.bezierCurveTo(-8.8, 1.1, -11.5, 1, -11.5, -1.6);
  context.closePath();
  context.clip();

  const body = context.createLinearGradient(-6, -8, 4, 8);
  body.addColorStop(0, "#70d4f1bf");
  body.addColorStop(.28, "#287ba4dd");
  body.addColorStop(.65, "#123853e0");
  body.addColorStop(1, "#226c91c4");
  context.fillStyle = body;
  context.fillRect(-13, -10, 26, 20);
  context.strokeStyle = "#82d8f2a3";
  context.lineWidth = 1.15;
  context.stroke();

  const interior = context.createRadialGradient(-1, 0, .5, 0, 0, 10);
  interior.addColorStop(0, "#49c4e3a6");
  interior.addColorStop(.53, "#277baa85");
  interior.addColorStop(1, "#174f7a00");
  context.fillStyle = interior;
  context.fillRect(-11, -9, 22, 18);

  context.lineCap = "round";
  context.strokeStyle = "#7bd6f060";
  context.lineWidth = .65;
  context.beginPath();
  context.moveTo(-10, -.8);
  context.bezierCurveTo(-5.2, 1.8, -4.6, -4.8 + flex, -.5, -4.1);
  context.bezierCurveTo(2.6, -3.7, 3.1, 1.6 + tug, 8.7, -.6);
  context.moveTo(-5.6, 3.4);
  context.bezierCurveTo(-2, 6, 1.4, 2.5 - flex, 4.8, 3.5);
  context.stroke();

  for (const [x, y, radius] of BUBBLES) {
    const drift = .23 * Math.sin(phase - .14 * x);
    context.beginPath();
    context.ellipse(x + drift, y, radius, radius * .82, -.35, 0, TAU);
    context.fillStyle = "#142e498c";
    context.fill();
    context.strokeStyle = "#8fcbe471";
    context.lineWidth = .38;
    context.stroke();
    context.fillStyle = "#c8edffa3";
    context.fillRect(x + drift - radius * .47, y - radius * .48, radius * .43, radius * .3);
  }

  context.strokeStyle = "#def6ffbc";
  context.lineWidth = .8;
  context.beginPath();
  context.moveTo(-3.4, -6.1);
  context.quadraticCurveTo(-1.6, -7.5, .4, -6.8);
  context.moveTo(6.2, -4.9 - tug);
  context.quadraticCurveTo(8.5, -5.6 - tug, 9.4, -3.6);
  context.stroke();
  context.restore();
}

export function drawSlimePickup(context, x, y, shipX, shipY, age, phase, paint = paintNoctilSlime) {
  const dx = x - shipX;
  const dy = y - shipY;
  const length = Math.hypot(dx, dy);
  const opening = Math.min(1, age / 95);
  const pull = Math.max(0, Math.min(1, (age - 85) / 415));
  const travel = 1 - pull ** 1.85;
  const reach = length * (travel + .12 * Math.sin(Math.PI * pull)) * opening;
  const taper = (3 + 8 * travel) * opening;
  const fade = opening * (1 - pull ** 3);

  context.save();
  context.translate(shipX, shipY);
  context.rotate(Math.atan2(dy, dx));
  if (reach > .1 && fade > 0) {
    const cone = context.createLinearGradient(0, 0, reach, 0);
    cone.addColorStop(0, "#cbf8ffcc");
    cone.addColorStop(.22, "#45bceca8");
    cone.addColorStop(1, "#2a9ee928");
    context.globalAlpha = fade;
    context.fillStyle = cone;
    context.beginPath();
    context.moveTo(0, -1.5);
    context.quadraticCurveTo(reach * .65, -taper * .32, reach, -taper);
    context.quadraticCurveTo(reach + 4, 0, reach, taper);
    context.quadraticCurveTo(reach * .65, taper * .32, 0, 1.5);
    context.closePath();
    context.fill();

    context.strokeStyle = "#a8eaff";
    context.lineWidth = .75;
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(reach, 0);
    context.stroke();
    for (let i = 0; i < 8; i++) {
      const position = 1 - ((age / 260 + i / 8) % 1);
      const side = Math.sin(i * 2.4 + age / 65) * taper * position * .8;
      context.fillStyle = i % 2 ? "#8edfff" : "#e4fcff";
      context.fillRect(reach * position, side, 1.4 + position, .75);
    }
  }

  if (pull < 1) {
    context.save();
    context.globalAlpha = 1 - pull ** 4;
    context.translate(length * travel, 0);
    const size = 1 - .9 * pull ** 1.3;
    context.scale(size * (1 + .5 * pull), size * (1 - .45 * pull));
    paint(context, phase);
    context.restore();
  }

  const flash = Math.max(0, 1 - Math.abs(age - 500) / 100);
  if (flash > 0) {
    const glow = context.createRadialGradient(0, 0, 0, 0, 0, 11);
    glow.addColorStop(0, "#ebfbff");
    glow.addColorStop(.34, "#59c9f6a8");
    glow.addColorStop(1, "#36b2e900");
    context.globalAlpha = flash;
    context.fillStyle = glow;
    context.fillRect(-11, -11, 22, 22);
  }
  context.restore();
}
