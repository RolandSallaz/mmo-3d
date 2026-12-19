const snapshots = new WeakMap();
export const MOTION_BUFFER_MS = 85;

// A bounded ring keeps the network history allocation-free after warmup.
const CAPACITY = 16;
export function sampleMotion(sprite, state, time, reset = false) {
  let history = snapshots.get(sprite);
  if (!history) {
    history = { head: 0, length: 0, samples: new Array(CAPACITY) };
    snapshots.set(sprite, history);
  }
  const { samples, head, length } = history;
  const last = samples[(head + length - 1) % CAPACITY];
  let slot;
  if (reset || !length || time < last.time) {
    history.head = slot = 0;
    history.length = 1;
    sprite.x = state.x;
    sprite.y = state.y;
    if (state.heading !== undefined) sprite.heading = state.heading;
  } else if (time === last.time) {
    slot = (head + length - 1) % CAPACITY;
  } else {
    // Retain both edges of a stationary interval, including its last
    // timestamp so interpolation cannot start the next movement early.
    if (length >= 2 && last.x === state.x && last.y === state.y && last.heading === state.heading) {
      const previous = samples[(head + length - 2) % CAPACITY];
      if (previous.x === last.x && previous.y === last.y && previous.heading === last.heading) {
        last.time = time;
        return;
      }
    }
    slot = (head + length) % CAPACITY;
    if (length === CAPACITY) history.head = (head + 1) % CAPACITY;
    else history.length++;
  }
  const sample = samples[slot] ??= {};
  sample.time = time;
  sprite.targetX = sample.x = state.x;
  sprite.targetY = sample.y = state.y;
  sample.heading = state.heading;
  if (state.heading !== undefined) sprite.targetHeading = state.heading;
}

export function interpolateMotion(sprite, time) {
  const history = snapshots.get(sprite);
  if (!history?.length) return false;
  const { samples } = history;
  while (history.length > 2 && samples[(history.head + 1) % CAPACITY].time <= time) {
    history.head = (history.head + 1) % CAPACITY;
    history.length--;
  }
  const from = samples[history.head];
  const to = history.length > 1 ? samples[(history.head + 1) % CAPACITY] : from;
  const t = to.time > from.time ? Math.max(0, Math.min(1, (time - from.time) / (to.time - from.time))) : 0;
  const x = from.x + (to.x - from.x) * t;
  const y = from.y + (to.y - from.y) * t;
  const moved = (sprite.x - x) ** 2 + (sprite.y - y) ** 2 > .001 ** 2;
  sprite.x = x;
  sprite.y = y;
  if (from.heading !== undefined && to.heading !== undefined) {
    const turn = to.heading - from.heading;
    sprite.heading = turn === 0 ? from.heading : from.heading + Math.atan2(Math.sin(turn), Math.cos(turn)) * t;
  }
  return moved;
}
