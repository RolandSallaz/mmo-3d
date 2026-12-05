export const LOOT_PICKUP_MS = 620;

export function drawLootPickup(context, x, y, shipX, shipY, age, phase, paint) {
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
