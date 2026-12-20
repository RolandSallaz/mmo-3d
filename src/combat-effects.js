// Only a handful of weapon colors are possible. Never blur a separate canvas
// layer per muzzle or impact, even on the Canvas 2D fallback.
const halos = new Map();
export function drawFlash(ctx, x, y, color, radius) {
  let halo = halos.get(color);
  if (!halo) {
    halo = document.createElement("canvas");
    halo.width = halo.height = 48;
    const surface = halo.getContext("2d");
    const gradient = surface.createRadialGradient(24, 24, 0, 24, 24, 24);
    gradient.addColorStop(0, "#fffbea");
    gradient.addColorStop(.18, color);
    gradient.addColorStop(1, color + "00");
    surface.fillStyle = gradient;
    surface.fillRect(0, 0, 48, 48);
    halos.set(color, halo);
  }
  ctx.drawImage(halo, x - radius, y - radius, radius * 2, radius * 2);
}

// Unordered removal is safe for short additive effects. The caller walks
// backwards so the moved entry was already processed for this frame.
export function recycleEffect(list, index, pool) {
  const item = list[index];
  list[index] = list[list.length - 1];
  list.pop();
  if (pool.length < 512) pool.push(item);
}
