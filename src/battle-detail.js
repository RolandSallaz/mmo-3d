// Score visible contacts only. Never reorder render slots (they own the
// Three.js models), or simplify the player's and selected ship's equipment.
export function setBattleDetail(entries, width, height, selection, pressure, state = {}) {
  let escorts = 0, closest, best = Infinity;
  // Hold the current mode at 10–11 ships when a contact crosses the screen edge.
  const crowded = state.crowded = entries.length >= (state.crowded ? 10 : 12);
  // At fleet scale use one shared hull LOD per type. Keep a gap between
  // entry and exit thresholds to avoid changing every hull at the boundary.
  // Actual triangle counts include missiles, escorts and nearby scenery.
  // Latch the limit until contacts leave so the savings don't undo the LOD.
  if (state.limit && entries.length < state.limit) state.limit = 0;
  if (!state.limit && entries.length >= 24 &&
      (state.triangles >= 170000 ||
       ((pressure > 0 || state.calls >= 90) && state.triangles >= 110000))) {
    state.limit = Math.min(40, entries.length - 6);
  }
  const dense = state.dense = Boolean(state.limit) || entries.length >= (state.dense ? 40 : 48);
  for (const entry of entries) {
    const { sprite, droid, x, y } = entry;
    const distance = (x - width / 2) ** 2 + (y - height / 2) ** 2;
    entry.focus = sprite.local || (selection != null && sprite.id === selection);
    // Avoid repeated hull clones at the boundary of two detail levels.
    const range = entry.distant ? 405 : 495;
    entry.distant = !entry.focus && crowded && (dense || distance > range * range);
    const farRange = entry.farPirate ? 570 : 660;
    entry.farPirate = entry.distant && sprite.model === "pirate" &&
      (dense || pressure > 0 || distance > farRange * farRange);
    if (!droid || entry.focus) continue;
    escorts++;
    const score = distance * (droid.simple ? 1.35 : 1);
    if (score < best) {
      best = score;
      closest = entry;
    }
  }
  const simplify = crowded || escorts > 3 || pressure > 0;
  let welding = false;
  for (const entry of entries) {
    const { droid } = entry;
    if (!droid) continue;
    droid.simple = simplify && !entry.focus && (entry !== closest || pressure > 0);
    if (droid.simple && droid.flight.beamPower > .025) welding = true;
  }
  return welding;
}

// Compact droids keep their true flight positions. Their torches use a
// projected contact near the visible edge instead of raycasting hull triangles.
export function drawRepairBeams(ctx, entries, batch, time) {
  for (const { droid, x, y, sprite } of entries) {
    if (!droid?.simple || droid.flight.beamPower <= .025) continue;
    const dx = droid.x - x, dy = droid.drawY - y;
    const length = Math.hypot(dx, dy);
    if (length < 9) continue;
    const radius = sprite.model === "capsule" ? 11 : sprite.model === "courier" ? 18 : 22;
    const fraction = Math.min(.8, radius / length);
    const endX = x + dx * fraction, endY = y + dy * fraction;
    const power = droid.flight.beamPower;
    if (batch?.repair(droid.x, droid.drawY, endX, endY, power, time - droid.flight.startedAt)) continue;
    ctx.save();
    ctx.globalAlpha = power;
    ctx.strokeStyle = "#8eeaff";
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(droid.x, droid.drawY);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.fillStyle = "#ffe0aa";
    ctx.fillRect(endX - 1, endY - 1, 2, 2);
    ctx.restore();
  }
}
