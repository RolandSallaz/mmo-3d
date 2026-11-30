export function paintOre(context, phase, color) {
  context.save();
  context.rotate(.22 * Math.sin(phase));
  const outline = new Path2D("M-9 -2 L-4 -8 L4 -7 L9 -2 L6 6 L-3 8 L-8 4 Z");
  context.fillStyle = "#40434b";
  context.fill(outline);
  context.strokeStyle = "#191d24";
  context.lineWidth = 1;
  context.stroke(outline);
  context.fillStyle = color;
  context.fill(new Path2D("M-6 -2 L-2 -6 L2 -3 L-2 1 Z M1 2 L5 -2 L7 0 L5 5 Z M-6 4 L-3 2 L-1 6 Z"));
  context.restore();
}
