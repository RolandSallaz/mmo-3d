export const CORONA_SCALE = 1.85;


export function hash(x, y) {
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

export function paintSunTexture(canvas, size) {
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(size, size);
  const { data } = image;
  const unit = 2 * CORONA_SCALE / size;

  for (let row = 0, index = 0; row < size; row++) {
    const y = (row + 0.5) * unit - CORONA_SCALE;
    for (let column = 0; column < size; column++, index += 4) {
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
        const haze = 38 * Math.exp(-distance * 4.5);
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
