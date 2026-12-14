const DETAIL = 160;
export const PALETTES = [
  [34, 91, 182], [108, 67, 192], [181, 68, 124], [212, 111, 63],
  [146, 151, 79], [33, 159, 147], [45, 113, 191], [100, 64, 172],
];

export function hash(x, y, seed) {
  let value = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

export function smooth(t) {
  return t * t * (3 - 2 * t);
}

function noise(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const sx = smooth(x - ix);
  const sy = smooth(y - iy);
  return mix(mix(hash(ix, iy, seed), hash(ix + 1, iy, seed), sx),
    mix(hash(ix, iy + 1, seed), hash(ix + 1, iy + 1, seed), sx), sy);
}

function cloud(x, y, seed) {
  return .55 * noise(x, y, seed) + .28 * noise(x * 2.1, y * 2.1, seed + 17) +
    .12 * noise(x * 4.3, y * 4.3, seed + 31) + .05 * noise(x * 9, y * 9, seed + 53);
}

function paintNebula(tile, tileX, tileY, seed) {
  const image = tile.createImageData(DETAIL, DETAIL);
  for (let row = 0; row < DETAIL; row++) {
    const y = tileY + row / (DETAIL - 1);
    for (let col = 0; col < DETAIL; col++) {
      const x = tileX + col / (DETAIL - 1);
      const bendX = noise(x * .6, y * .6, seed + 3) - .5;
      const bendY = cloud(x * .65, y * .65, seed + 5) - .5;
      const gasX = x * .66 + bendX * 1.65;
      const gasY = (y + x * .34) * 1.25 + bendY * 2.8;
      const gas = cloud(gasX, gasY, seed);
      const dust = cloud(gasX * 2, gasY * 3.5, seed + 7);
      const density = Math.max(0, (gas - .34) * 1.7) ** 1.7;
      const dustLane = Math.min(1, Math.max(0, (dust - .26) * 3.2));
      const edge = Math.max(0, 1 - 19 * Math.abs(dust - .53));
      const intensity = density * (.22 + .92 * dustLane);
      const filament = density * edge ** 2 * .43;
      const scatteredLight = Math.max(0, (gas - .25) * 8) * 2;
      const hue = noise(x * .43, y * .43, seed + 11) * PALETTES.length;
      const first = PALETTES[Math.floor(hue)];
      const next = PALETTES[(Math.floor(hue) + 1) % PALETTES.length];
      const blend = smooth(hue % 1);
      const offset = (row * DETAIL + col) * 4;
      image.data[offset] = 2 + intensity * mix(first[0], next[0], blend) + 100 * filament;
      image.data[offset + 1] = 3 + intensity * mix(first[1], next[1], blend) + 168 * filament;
      image.data[offset + 2] = 10 + intensity * mix(first[2], next[2], blend) + 204 * filament + scatteredLight;
      image.data[offset + 3] = 255;
    }
  }
  tile.putImageData(image, 0, 0);
}

export const PLANET_FILL = 97 / 128;
export function paintPlanet(seed, color, canvas = document.createElement("canvas"), size = 256) {
  canvas.width = canvas.height = size;
  const radius = size * PLANET_FILL / 2;
  const context = canvas.getContext("2d");
  const image = context.createImageData(canvas.width, canvas.height);
  for (let row = 0; row < canvas.height; row++) {
    const y = (row + .5 - size / 2) / radius;
    for (let col = 0; col < canvas.width; col++) {
      const x = (col + .5 - size / 2) / radius;
      const distance = Math.hypot(x, y);
      const offset = (row * canvas.width + col) * 4;
      const z = Math.sqrt(Math.max(0, 1 - distance * distance));
      const light = Math.max(0, -.79 * x - .49 * y + .23 * z);
      const surface = distance < 1;
      if (distance > 1.22) continue;
      const longitude = Math.atan2(x, z);
      const latitude = Math.asin(Math.max(-1, Math.min(1, y)));
      const clouds = surface ? cloud(longitude * 3, latitude * 7 + longitude, seed) : 0;
      const bands = .5 + .5 * Math.sin(latitude * 24 + longitude * 4 + clouds * 8);
      // Fine wisps follow the same cloud field at every zoom level.
      const detail = surface && size > 256
        ? (cloud(longitude * 21 + clouds * 6, latitude * 49 + longitude * 7, seed + 83) - .5) * .32
        : 0;
      const atmosphere = (.18 + .82 * light) * Math.exp(-Math.abs(1 - distance) * (size > 256 ? 56 : 32));
      for (let channel = 0; channel < 3; channel++) {
        image.data[offset + channel] = 3 + color[channel] * (light * (.12 + (clouds + detail) * (.52 + .37 * bands)) + atmosphere * .7);
      }
      image.data[offset + 3] = surface ? 255 : 215 * atmosphere;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function paintClusters(tile, x, y, seed) {
  const count = Math.floor(12 + 50 * noise(x * .37, y * .37, seed + 29));
  const centerX = 29 + 70 * hash(x, y, seed + 71);
  const centerY = 29 + 70 * hash(x, y, seed + 73);
  for (let i = 0; i < count; i++) {
    const radius = 22 * hash(x, y, seed + 83 + i * 3) ** 1.6;
    const angle = Math.PI * 2 * hash(x, y, seed + 84 + i * 3);
    const brightness = hash(x, y, seed + 85 + i * 3);
    tile.fillStyle = `rgba(200, 220, 255, ${.13 + brightness * .38})`;
    tile.fillRect(centerX + Math.cos(angle) * radius, centerY + Math.sin(angle) * radius * .66,
      .13 + brightness * .18, .13 + brightness * .18);
  }
}

export function paintNebulaTile(canvas, x, y, seed) {
  canvas.width = canvas.height = DETAIL;
  const context = canvas.getContext("2d");
  paintNebula(context, x, y, seed);
  paintClusters(context, x, y, seed);
}
