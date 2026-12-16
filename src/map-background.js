import { drawLocationGrid } from "./minimap-window.js";
import { PLANET_ORBIT_RADIUS, DESERT_ORBIT_RADIUS, SUN_HEAT_RADIUS, SUN_RADIUS, PIRATE_STATION_ID } from "../shared/world.js";

// Cache a padded world-space view, snapped to physical pixels. The visible
// rectangle moves inside it without rerasterizing thin orbits on every tick.
export function drawMapBackground(target, cache, { size, pixels, left, top, range, topology, stars, layers, opacity, sun, extras }) {
  const scale = pixels / range;
  const margin = Math.ceil(pixels / 8);
  const x = Math.round(left * scale), y = Math.round(top * scale);
  let layer = cache.background;
  if (!layer || layer.size !== size || layer.pixels !== pixels || layer.range !== range ||
      layer.topology !== topology || layer.stars !== stars || layer.layers !== layers ||
      x < layer.x || y < layer.y || x > layer.x + 2 * margin || y > layer.y + 2 * margin) {
    const image = layer?.image ?? document.createElement("canvas");
    const side = pixels + 2 * margin;
    if (image.width !== side || image.height !== side) image.width = image.height = side;
    const ctx = image.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, side, side);
    const ratio = pixels / size;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const originX = (x - margin) / scale, originY = (y - margin) / scale;
    paintBackground(ctx, side / ratio, originX, originY, size / range, topology, stars, layers, opacity, sun, extras);
    layer = cache.background = { image, x: x - margin, y: y - margin, size, pixels, range, topology, stars, layers };
  }
  target.drawImage(layer.image, x - layer.x, y - layer.y, pixels, pixels, 0, 0, size, size);
}

function paintBackground(ctx, size, left, top, scale, topology, stars, layers, opacity, sun, extras) {
  // Anchor the star pattern to the grid so crossing a cache boundary is seamless.
  if (stars) {
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(-left * scale, -top * scale);
    for (let i = 0; i < layers; i++) {
      ctx.fillStyle = stars[i].mapPattern;
      ctx.fillRect(left * scale, top * scale, size, size);
    }
    ctx.restore();
  }
  drawLocationGrid(ctx, size, left, top, scale);
  function circle(body, radius, color, fill = false) {
    const x = (body.x - left) * scale, y = (body.y - top) * scale;
    if (x < -radius - 2 || y < -radius - 2 || x > size + radius + 2 || y > size + radius + 2) return;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    if (fill) {
      ctx.fillStyle = color;
      ctx.fill();
    } else {
      ctx.strokeStyle = color;
      ctx.stroke();
    }
  }
  ctx.lineWidth = 1;
  circle(sun, PLANET_ORBIT_RADIUS * scale, "#ffc48455");
  circle(sun, DESERT_ORBIT_RADIUS * scale, "#dca37955");
  circle(sun, SUN_HEAT_RADIUS * scale, "#ff875bc0");
  circle(sun, Math.max(2, SUN_RADIUS * scale), "#ffad4b", true);
  ctx.lineWidth = 1.5;
  for (const body of extras) {
    if (body.exitId) circle(body, 4.5, "#80e9ff");
    else if (body.id !== PIRATE_STATION_ID && !body.station) {
      circle(body.system ?? body, (body.orbit ?? body.heatRadius) * scale, body.color + "55");
      if (body.heatRadius) circle(body, Math.max(2, body.radius * scale), body.color, true);
    }
  }
  for (const zone of topology.zones) {
    circle(zone, Math.max(6, zone.radius * scale), zone.color);
    ctx.fillStyle = zone.color;
    ctx.fillRect((zone.x - left) * scale - 2, (zone.y - top) * scale - 2, 4, 4);
  }
}
