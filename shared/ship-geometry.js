import { COURIER_HULL } from "./inventory.js";

export const SHIP_SPRITE_SIZE = 64;
export const SHIP_VIEW_SPAN = 5.25;
export const SHIP_HULL_Y = -0.13;
export const PATROL_HULL = "patrol";
export const PIRATE_NOZZLE = { x: .74, y: SHIP_HULL_Y + .03, z: 1.99 };
export const PATROL_NOZZLE = { x: .91, y: SHIP_HULL_Y + .03, z: 1.91 };
export const CAMERA_ELEVATION_SINE = 9.87 / Math.hypot(8, 9.87);
const CAMERA_ELEVATION_COSINE = 8 / Math.hypot(8, 9.87);

export function shipYaw(heading) {
  return -Math.atan2(Math.sin(heading), Math.cos(heading) / CAMERA_ELEVATION_SINE);
}

export const WEAPON_BARREL_HEIGHT = 0.34;
export const WEAPON_BARREL_REACH = { starterLaser: 0.62, pulse: 0.78, ion: 0.91, missile: 0.84 };
export const MISSILE_TUBES = {
  3: [[-0.15, 0.27], [0, 0.43], [0.15, 0.27]],
  4: [[-0.18, 0.27], [-0.09, 0.43], [0.09, 0.43], [0.18, 0.27]],
  5: [[-0.18, 0.27], [-0.09, 0.43], [0, 0.27], [0.09, 0.43], [0.18, 0.27]],
};

export function weaponMount(shipModel, slotIndex) {
  if (shipModel === "capsule" && slotIndex === 2) return { x: 0, y: SHIP_HULL_Y - 0.89, z: -1.01 };
  if (slotIndex === 2) return { x: 0, y: SHIP_HULL_Y - 0.57, z: -1.65 };
  const side = slotIndex === 0 ? -1 : 1;
  if (shipModel === PATROL_HULL) return { x: side * .83, y: SHIP_HULL_Y + .26, z: -.06 };
  if (shipModel === COURIER_HULL) return { x: side * .78, y: SHIP_HULL_Y + .34, z: 1.28 };
  return shipModel === "pirate"
    ? { x: side * 0.96, y: SHIP_HULL_Y + 0.34, z: 0.19 }
    : { x: side * 1.78, y: SHIP_HULL_Y + 0.27, z: 0.78 };
}

export function projectShipPoint(x, y, z, yaw, out = {}) {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const scale = SHIP_SPRITE_SIZE / SHIP_VIEW_SPAN;
  out.x = (x * cos + z * sin) * scale;
  out.y = ((z * cos - x * sin) * CAMERA_ELEVATION_SINE - y * CAMERA_ELEVATION_COSINE) * scale;
  return out;
}

export function missileMuzzle(heading, slotIndex, tube, shipModel) {
  const mount = weaponMount(shipModel, slotIndex);
  const [x, y] = tube;
  return projectShipPoint(mount.x + x, mount.y + y,
    mount.z - WEAPON_BARREL_REACH.missile, shipYaw(heading));
}

export function laserAim(heading, slotIndex, weaponModel, targetX, targetY, shipModel, out = {}) {
  const mount = weaponMount(shipModel, slotIndex);
  const hullYaw = shipYaw(heading);
  const height = mount.y + WEAPON_BARREL_HEIGHT;
  const base = projectShipPoint(mount.x, height, mount.z, hullYaw, out.base);
  const dx = targetX - base.x;
  const dy = targetY - base.y;
  const hasTarget = targetX !== undefined && targetY !== undefined;
  const yaw = hasTarget && (dx || dy) ? shipYaw(Math.atan2(dx, -dy)) - hullYaw : 0;
  const reach = WEAPON_BARREL_REACH[weaponModel];
  const muzzle = projectShipPoint(mount.x - reach * Math.sin(yaw), height,
    mount.z - reach * Math.cos(yaw), hullYaw, out.muzzle);
  out.yaw = yaw;
  out.base = base;
  out.muzzle = muzzle;
  return out;
}
