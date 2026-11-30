const TILE_SIZE = 760;
const DETAIL = 128;
const PARALLAX = .36;
const CACHE_LIMIT = 64;
const PALETTES = [
  [25, 56, 109], [46, 27, 90], [110, 45, 78], [143, 77, 48],
  [82, 109, 81], [19, 97, 111], [28, 73, 128], [66, 45, 111],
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

function paintNebula(tile, tileX, tileY, seed, landmark) {
  const image = tile.createImageData(DETAIL, DETAIL);
  for (let row = 0; row < DETAIL; row++) {
    const y = tileY + row / (DETAIL - 1);
    for (let col = 0; col < DETAIL; col++) {
      const x = tileX + col / (DETAIL - 1);
      const bendX = noise(x * .72, y * .72, seed + 3) - .5;
      const bendY = noise(x * .72, y * .72, seed + 5) - .5;
      const gas = cloud(x * .95 + bendX * 1.6, y * 1.5 + bendY * 1.6, seed);
      const dust = noise(x * 3.9 + bendY, y * 5.4, seed + 7);
      const ridge = Math.max(0, 1 - 8 * Math.abs(gas - .64));
      const density = Math.max(0, (gas - .31) * 1.35) ** 1.7;
      const intensity = density * (.54 + .46 * dust) + .11 * ridge * dust;
      const hue = noise(x * .43, y * .43, seed + 11) * PALETTES.length;
      const first = PALETTES[Math.floor(hue)];
      const next = PALETTES[(Math.floor(hue) + 1) % PALETTES.length];
      const blend = smooth(hue % 1);
      const nearLumena = landmark ? Math.max(0, 1 -
        Math.hypot((x - landmark.x) * .75, (y - landmark.y) * 1.2) / 1.7) ** 2 : 0;
      const offset = (row * DETAIL + col) * 4;
      image.data[offset] = 3 + intensity * mix(mix(first[0], next[0], blend), 36, nearLumena);
      image.data[offset + 1] = 5 + intensity * mix(mix(first[1], next[1], blend), 101, nearLumena) + 5 * nearLumena;
      image.data[offset + 2] = 13 + intensity * mix(mix(first[2], next[2], blend), 154, nearLumena) + 9 * nearLumena;
      image.data[offset + 3] = 255;
    }
  }
  tile.putImageData(image, 0, 0);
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

export function createSpaceBackdrop({ seed = 0x4c756d65, lumena } = {}) {
  const cache = new Map();
  const landmark = lumena && { x: lumena.x * PARALLAX / TILE_SIZE, y: lumena.y * PARALLAX / TILE_SIZE };
  function tileAt(x, y) {
    const key = `${x},${y}`;
    let canvas = cache.get(key);
    if (canvas) {
      cache.delete(key);
    } else {
      canvas = document.createElement("canvas");
      canvas.width = canvas.height = DETAIL;
      const tile = canvas.getContext("2d");
      paintNebula(tile, x, y, seed, landmark);
      paintClusters(tile, x, y, seed);
    }
    cache.set(key, canvas);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    return canvas;
  }

  return (context, width, height, x, y) => {
    const left = x * PARALLAX - width / 2;
    const top = y * PARALLAX - height / 2;
    for (let row = Math.floor(top / TILE_SIZE); row <= Math.floor((top + height) / TILE_SIZE); row++) {
      for (let col = Math.floor(left / TILE_SIZE); col <= Math.floor((left + width) / TILE_SIZE); col++) {
        context.drawImage(tileAt(col, row), col * TILE_SIZE - left, row * TILE_SIZE - top, TILE_SIZE + 1, TILE_SIZE + 1);
      }
    }
  };
}
