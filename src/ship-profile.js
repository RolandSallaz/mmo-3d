import { COURIER_HULL, STARTER_HULL } from "../shared/inventory.js";
import { SHIP_SPRITE_SIZE } from "../shared/ship-geometry.js";
import capsule from "./capsule-profile.webp";
import courier from "./courier-profile.webp";
import scout from "./ship-profile.webp";

import vega from "./vega-profile.webp";
import falcon from "./falcon-profile.webp";
import atlasFreighter from "./atlasFreighter-profile.webp";

const hullProfiles = { [STARTER_HULL]: capsule, [COURIER_HULL]: courier, vega, falcon, atlasFreighter };

export function shipProfile(model) {
  return hullProfiles[model] ?? scout;
}

const profiles = new Map();

export function preloadShipProfile(model) {
  const url = shipProfile(model);
  if (!profiles.has(url)) {
    const image = new Image();
    image.src = url;
    profiles.set(url, image);
  }
  return profiles.get(url);
}

// Keep the pilot visible during a slow GLB request or a WebGL context reset.
export function drawPilotProfile(ctx, sprite, x, y) {
  if (!sprite.hp) return;
  const image = preloadShipProfile(sprite.model);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(sprite.heading);
  if (image.naturalWidth) {
    const size = SHIP_SPRITE_SIZE;
    ctx.drawImage(image, -size / 2, -size / 2, size, size);
  } else {
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(10, 11);
    ctx.lineTo(0, 7);
    ctx.lineTo(-10, 11);
    ctx.closePath();
    ctx.fillStyle = "#182033";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#bcb0ff";
    ctx.stroke();
  }
  ctx.restore();
}
