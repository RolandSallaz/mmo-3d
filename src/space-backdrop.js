const TILE_SIZE = 760;
const DETAIL = 160;
const PARALLAX = .12;
const PLANET_PARALLAX = .24;
const PLANET_SPACING = 1650;
const MAX_PLANET_SIZE = 290;
const CACHE_LIMIT = 64;
const ILLUSTRATION_RADIUS = 19_000;
const ILLUSTRATION_FADE = 6_000;
const PALETTES = [
  [34, 91, 182], [108, 67, 192], [181, 68, 124], [212, 111, 63],
  [146, 151, 79], [33, 159, 147], [45, 113, 191], [100, 64, 172],
];

function hash(x, y, seed) {
  let value = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function smooth(t) {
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

export function paintPlanet(seed, color) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d");
  const image = context.createImageData(canvas.width, canvas.height);
  for (let row = 0; row < canvas.height; row++) {
    const y = (row + .5 - 128) / 97;
    for (let col = 0; col < canvas.width; col++) {
      const x = (col + .5 - 128) / 97;
      const distance = Math.hypot(x, y);
      const offset = (row * canvas.width + col) * 4;
      const z = Math.sqrt(Math.max(0, 1 - distance * distance));
      const light = Math.max(0, -.79 * x - .49 * y + .23 * z);
      const surface = distance < 1;
      const longitude = Math.atan2(x, z);
      const latitude = Math.asin(Math.max(-1, Math.min(1, y)));
      const clouds = surface ? cloud(longitude * 3, latitude * 7 + longitude, seed) : 0;
      const bands = .5 + .5 * Math.sin(latitude * 24 + longitude * 4 + clouds * 8);
      const atmosphere = (.18 + .82 * light) * Math.exp(-Math.abs(1 - distance) * 32);
      for (let channel = 0; channel < 3; channel++) {
        image.data[offset + channel] = 3 + color[channel] * (light * (.12 + clouds * (.52 + .37 * bands)) + atmosphere * .7);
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

export function createSpaceBackdrop({ seed = 0x4c756d65, regions = [], onReady } = {}) {
  const cache = new Map();
  const planets = new Map();
  const illustrations = regions.map(({ x, y, url, empty }) => {
    if (empty) return { x, y, empty };
    const image = new Image();
    if (onReady) image.addEventListener("load", onReady, { once: true });
    image.src = url;
    return { x, y, image };
  });
  function tileAt(x, y) {
    const key = `${x},${y}`;
    let canvas = cache.get(key);
    if (canvas) {
      cache.delete(key);
    } else {
      canvas = document.createElement("canvas");
      canvas.width = canvas.height = DETAIL;
      const tile = canvas.getContext("2d");
      paintNebula(tile, x, y, seed);
      paintClusters(tile, x, y, seed);
    }
    cache.set(key, canvas);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    return canvas;
  }

  return (context, width, height, x, y, drawStars) => {
    const region = illustrations.find((entry) => (entry.empty || entry.image.naturalWidth) &&
      Math.hypot(x - entry.x, y - entry.y) < ILLUSTRATION_RADIUS);
    const distance = region ? Math.hypot(x - region.x, y - region.y) : ILLUSTRATION_RADIUS;
    const opacity = smooth(Math.min(1, (ILLUSTRATION_RADIUS - distance) / ILLUSTRATION_FADE));
    if (opacity < 1) {
      const left = x * PARALLAX - width / 2;
      const top = y * PARALLAX - height / 2;
      for (let row = Math.floor(top / TILE_SIZE); row <= Math.floor((top + height) / TILE_SIZE); row++) {
        for (let col = Math.floor(left / TILE_SIZE); col <= Math.floor((left + width) / TILE_SIZE); col++) {
          context.drawImage(tileAt(col, row), col * TILE_SIZE - left, row * TILE_SIZE - top, TILE_SIZE + 1, TILE_SIZE + 1);
        }
      }
    }

    if (region && opacity > 0) {
      context.save();
      context.globalAlpha *= opacity;
      if (region.empty) {
        context.fillStyle = "#040711";
        context.fillRect(0, 0, width, height);
      } else {
        const { image } = region;
        const ratio = Math.min(image.naturalWidth / image.naturalHeight, Math.max(1.08, width / height * 1.36));
        const imageHeight = Math.max(height, width / ratio) * 1.12;
        const imageWidth = imageHeight * ratio;
        const offsetX = Math.tanh((x - region.x) / 5000) * width * .047;
        const offsetY = Math.tanh((y - region.y) / 5000) * height * .047;
        context.drawImage(image, (width - imageWidth) / 2 - offsetX, (height - imageHeight) / 2 - offsetY,
          imageWidth, imageHeight);
      }
      context.restore();
    }
    drawStars(context, width, height, x, y, 1 - opacity * (region?.empty ? .23 : .5));
    if (opacity === 1) return;

    context.save();
    context.globalAlpha *= 1 - opacity;
    const planetLeft = x * PLANET_PARALLAX - width / 2;
    const planetTop = y * PLANET_PARALLAX - height / 2;
    const margin = MAX_PLANET_SIZE / 2;
    for (let row = Math.floor((planetTop - margin) / PLANET_SPACING);
      row <= Math.floor((planetTop + height + margin) / PLANET_SPACING); row++) {
      for (let col = Math.floor((planetLeft - margin) / PLANET_SPACING);
        col <= Math.floor((planetLeft + width + margin) / PLANET_SPACING); col++) {
        const centerX = (col + .2 + .6 * hash(col, row, seed + 101)) * PLANET_SPACING - planetLeft;
        const centerY = (row + .2 + .6 * hash(col, row, seed + 103)) * PLANET_SPACING - planetTop;
        const size = 130 + (MAX_PLANET_SIZE - 130) * hash(col, row, seed + 107);
        const leftEdge = centerX - size / 2;
        const topEdge = centerY - size / 2;
        if (leftEdge > width || topEdge > height || leftEdge + size < 0 || topEdge + size < 0) continue;

        const palette = Math.floor(hash(col, row, seed + 109) * PALETTES.length);
        if (!planets.has(palette)) planets.set(palette, paintPlanet(seed + palette, PALETTES[palette]));
        context.drawImage(planets.get(palette), leftEdge, topEdge, size, size);
      }
    }
    context.restore();
  };
}
