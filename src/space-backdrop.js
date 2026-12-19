import { hash, smooth, paintPlanet, paintNebulaTile, PALETTES } from "./space-textures.js";

const TILE_SIZE = 760;
const PARALLAX = .12;
const PLANET_PARALLAX = .24;
const PLANET_SPACING = 1650;
const MAX_PLANET_SIZE = 290;
const CACHE_LIMIT = 64;
const MAX_PENDING_TILES = 12;
const ILLUSTRATION_RADIUS = 19_000;
const ILLUSTRATION_FADE = 6_000;
export function createSpaceBackdrop({ seed = 0x4c756d65, regions = [], onReady } = {}) {
  const cache = new Map();
  const pending = new Set();
  let worker;
  let useWorker = typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined";
  const planets = new Map();
  const illustrations = regions.map(({ x, y, url, empty }) => {
    if (empty) return { x, y, empty };
    const image = new Image();
    if (onReady) image.addEventListener("load", onReady, { once: true });
    image.src = url;
    return { x, y, image };
  });
  function remember(key, tile) {
    cache.delete(key);
    cache.set(key, tile);
    if (cache.size > CACHE_LIMIT) {
      const oldest = cache.keys().next().value;
      cache.get(oldest).close?.();
      cache.delete(oldest);
    }
    return tile;
  }

  function stopWorker() {
    worker?.terminate();
    worker = undefined;
    useWorker = false;
    pending.clear();
    onReady?.();
  }

  function requestPicture(key, inputs) {
    if (!useWorker) return false;
    try {
      if (!worker) {
        worker = new Worker(new URL("./nebula-worker.js", import.meta.url), { type: "module" });
        worker.onmessage = ({ data: { key, kind, tile } }) => {
          pending.delete(key);
          if (kind === "planet") {
            planets.get(key)?.close?.();
            planets.set(key, tile);
          } else remember(key, tile);
          onReady?.();
        };
        worker.onerror = stopWorker;
        worker.onmessageerror = stopWorker;
      }
      if (!pending.has(key) && pending.size < MAX_PENDING_TILES) {
        pending.add(key);
        worker.postMessage({ key, ...inputs });
      }
      return true;
    } catch {
      stopWorker();
      return false;
    }
  }

  function tileAt(x, y) {
    const key = `${x},${y}`;
    const cached = cache.get(key);
    if (cached) return remember(key, cached);
    if (requestPicture(key, { kind: "nebula", x, y, seed })) return;
    const canvas = document.createElement("canvas");
    paintNebulaTile(canvas, x, y, seed);
    remember(key, canvas);
    return canvas;
  }

  function drawBackdrop(context, width, height, x, y, drawStars, live = false) {
    const region = illustrations.find((entry) => (live || entry.empty || entry.image.naturalWidth) &&
      Math.hypot(x - entry.x, y - entry.y) < ILLUSTRATION_RADIUS);
    const distance = region ? Math.hypot(x - region.x, y - region.y) : ILLUSTRATION_RADIUS;
    const opacity = smooth(Math.min(1, (ILLUSTRATION_RADIUS - distance) / ILLUSTRATION_FADE));
    if (opacity < 1) {
      const left = x * PARALLAX - width / 2;
      const top = y * PARALLAX - height / 2;
      context.fillStyle = "#03050d";
      context.fillRect(0, 0, width, height);
      for (let row = Math.floor(top / TILE_SIZE); row <= Math.floor((top + height) / TILE_SIZE); row++) {
        for (let col = Math.floor(left / TILE_SIZE); col <= Math.floor((left + width) / TILE_SIZE); col++) {
          const tile = tileAt(col, row);
          if (tile) context.drawImage(tile, col * TILE_SIZE - left, row * TILE_SIZE - top, TILE_SIZE + 1, TILE_SIZE + 1);
        }
      }
    }

    if (region && opacity > 0) {
      context.save();
      context.globalAlpha *= opacity;
      if (live || region.empty) {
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
    const starOpacity = 1 - opacity * (live || region?.empty ? .12 : .5);
    drawStars?.(context, width, height, x, y, starOpacity);
    if (opacity === 1) return starOpacity;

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
        let planet = planets.get(palette);
        if (!planet) {
          const inputs = { kind: "planet", seed: seed + palette, color: PALETTES[palette] };
          if (requestPicture(palette, inputs)) continue;
          planet = paintPlanet(inputs.seed, inputs.color);
          planets.set(palette, planet);
        }
        context.drawImage(planet, leftEdge, topEdge, size, size);
      }
    }
    context.restore();
    return starOpacity;
  }

  // Keep the preview visible until the worker has finished the larger texture.
  drawBackdrop.planet = (key, seed, color, pixels) => {
    let image = planets.get(key);
    if (!image) {
      image = paintPlanet(seed, color);
      planets.set(key, image);
    }
    if (!useWorker && pixels > image.width && image.width < 512) {
      image = paintPlanet(seed, color, undefined, 512);
      planets.set(key, image);
    } else if (useWorker && image.width < pixels && image.width < 2048) {
      const size = Math.min(2048, Math.ceil(pixels / 512) * 512);
      requestPicture(key, { kind:"planet", seed, color, size });
    }
    return image;
  };
  return drawBackdrop;
}
