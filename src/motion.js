const snapshots = new WeakMap();
export const MOTION_BUFFER_MS = 85;

export function sampleMotion(sprite, state, time, reset = false) {
  const sample = { time, x: state.x, y: state.y, heading: state.heading };
  const history = snapshots.get(sprite);
  const last = history?.at(-1);
  if (reset || !last || time < last.time) {
    snapshots.set(sprite, [sample]);
    sprite.x = sample.x;
    sprite.y = sample.y;
    if (sample.heading !== undefined) sprite.heading = sample.heading;
  } else if (time === last.time) {
    history[history.length - 1] = sample;
  } else {
    history.push(sample);
    if (history.length > 16) history.shift();
  }
  sprite.targetX = sample.x;
  sprite.targetY = sample.y;
  if (sample.heading !== undefined) sprite.targetHeading = sample.heading;
}

export function interpolateMotion(sprite, time) {
  const history = snapshots.get(sprite);
  if (!history?.length) return false;
  while (history.length > 2 && history[1].time <= time) history.shift();
  const from = history[0];
  const to = history[1] ?? from;
  const t = to.time > from.time ? Math.max(0, Math.min(1, (time - from.time) / (to.time - from.time))) : 0;
  const x = from.x + (to.x - from.x) * t;
  const y = from.y + (to.y - from.y) * t;
  const moved = Math.hypot(sprite.x - x, sprite.y - y) > .001;
  sprite.x = x;
  sprite.y = y;
  if (from.heading !== undefined && to.heading !== undefined) {
    const turn = to.heading - from.heading;
    sprite.heading = from.heading + Math.atan2(Math.sin(turn), Math.cos(turn)) * t;
  }
  return moved;
}
