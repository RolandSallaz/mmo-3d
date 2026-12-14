export function drawAnomalySignal(context, x, y, time, map = false) {
  const pulse = .5 + .5 * Math.sin(time / 420);
  const radius = map ? 6 : 16 + pulse * 3;
  context.save();
  context.translate(x, y);
  context.strokeStyle = "#ebc7ff";
  context.fillStyle = "#ab75ff";
  context.lineWidth = map ? 1.5 : 1;
  context.rotate(Math.PI / 4);
  const half = radius / Math.SQRT2;
  context.globalAlpha = map ? .75 : .13 + .1 * pulse;
  context.fillRect(-half, -half, half * 2, half * 2);
  context.globalAlpha = .65 + .35 * pulse;
  context.strokeRect(-half, -half, half * 2, half * 2);
  context.restore();
}
