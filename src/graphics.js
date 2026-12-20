// Ratios are ceilings on physical pixels per CSS pixel. World coordinates stay unchanged.
const presets = [
  { id: "performance", label: "Макс. FPS", pixelRatio: .68, mapMs: 150, stars: 1, nearRadius: 110, tentacleMs: 125, trails: false, poseMs: 200 },
  { id: "low", label: "Низкое", pixelRatio: .8, mapMs: 100, stars: 2, nearRadius: 84, tentacleMs: 100, trails: false, poseMs: 100 },
  { id: "medium", label: "Среднее", pixelRatio: 1, mapMs: 50, stars: 3, nearRadius: 54, tentacleMs: 50, trails: true, poseMs: 50 },
  { id: "high", label: "Высокое", pixelRatio: 1.5, mapMs: 33, stars: 3, nearRadius: 38, tentacleMs: 33, trails: true, poseMs: 33 },
  { id: "ultra", label: "Ультра", pixelRatio: 2, mapMs: 33, stars: 3, nearRadius: 30, tentacleMs: 0, trails: true, poseMs: 0 },
];
const AUTO_MAX = presets.findIndex(entry => entry.id === "high");

export function createGraphics(initialMode) {
  let mode, level, previous, duration, count, slowMs, fastMs, stalls;
  let scale, modelScale, pressure, misses, scaleWait, longest;
  const intervals = new Float32Array(300);
  const sorted = new Float32Array(intervals.length);
  let cursor, used;
  // Measured over up to 300 recent frames, not just the last half-second.
  function lowFps() {
    if (used < 100) return;
    sorted.set(intervals);
    sorted.sort();
    const n = Math.ceil(used / 100);
    let sum = 0;
    for (let i = 1; i <= n; i++) sum += sorted[sorted.length - i];
    return Math.round(1000 * n / sum);
  }

  function pixelRatio(width, height, device) {
    const cap = presets[level].pixelRatio;
    const area = Math.max(1, width * height);
    if (mode !== "auto") return Math.min(device, cap, level === 0 ? Math.sqrt(960000 / area) : Infinity);
    // Start around Full HD even on HiDPI displays. Small screens can use
    // their native density. Never multiply an already reduced preset twice.
    const base = Math.min(device, presets[AUTO_MAX].pixelRatio, Math.sqrt(2073600 / area));
    return Math.min(device, cap, Math.max(.5, base * scale), level === 0 ? Math.sqrt(960000 / area) : Infinity);
  }

  function reset() {
    previous = undefined;
    cursor = used = misses = scaleWait = longest = stalls = 0;
    intervals.fill(0);
    duration = count = slowMs = fastMs = 0;
  }
  function select(value) {
    const index = presets.findIndex((entry) => entry.id === value);
    mode = index < 0 ? "auto" : value;
    level = index < 0 ? AUTO_MAX : index;
    scale = modelScale = 1;
    pressure = 0;
    reset();
  }
  select(initialMode);

  function sample(time, paused = false, crowded = false) {
    if (!crowded) modelScale = 1;
    if (paused) {
      if (previous !== undefined) reset();
      return;
    }
    const interval = time - previous;
    previous = time;
    // A single long frame can be asset loading. Repeated stalls must not
    // leave automatic quality stuck at the highest resolution.
    stalls = interval > 1000 ? stalls + 1 : 0;
    if (stalls >= 2 && mode === "auto") level = 0;
    if (!(interval > 0) || interval > 1000) {
      duration = count = slowMs = fastMs = misses = longest = 0;
      return;
    }
    intervals[cursor] = interval;
    cursor = (cursor + 1) % intervals.length;
    used = Math.min(used + 1, intervals.length);
    longest = Math.max(longest, interval);
    if (interval > 22) misses++;
    duration += interval;
    count++;
    if (duration < 500) return;
    const frameMs = duration / count;
    if (mode === "auto") {
      // Ignore one loading spike per window. Repeated missed refreshes
      // also count on displays where the mean is faster than 60 Hz.
      const typical = (duration - longest) / Math.max(1, count - 1);
      const strained = typical > 1000 / 58 || misses >= Math.max(2, count * .08);
      slowMs = strained ? slowMs + duration : 0;
      const stable = !strained && frameMs <= 17 && misses === 0;
      fastMs = stable || (level === 0 && frameMs < 23) ? fastMs + duration : 0;
      scaleWait = Math.max(0, scaleWait - duration);
      if (slowMs >= 1000 && !scaleWait) {
        // First reduce the 3D target independently. Preserve the background,
        // HUD and particle buffers unless the slowdown persists.
        if (crowded && modelScale === 1 && scale === 1) {
          modelScale = typical > 24 ? .8 : .88;
        } else {
          scale = Math.max(.62, scale - (typical > 24 ? .14 : .08));
        }
        pressure = Math.min(2, pressure + 1);
        scaleWait = 1000;
      }
      if (level > 0 && slowMs >= (typical > 65 ? 1000 : 2000) &&
          (level > 1 ? typical > 22 || scale <= .7 : typical > 33.34)) {
        level--;
        slowMs = 0;
      } else if (fastMs >= 8000) {
        if (level < AUTO_MAX) level++;
        pressure = Math.max(0, pressure - 1);
        if (scale >= 1) modelScale = 1;
        scale = Math.min(1, scale + .08);
        fastMs = 0;
      }
    }
    duration = count = misses = longest = 0;
    return { fps: Math.round(1000 / frameMs), frameMs };
  }
  return {
    select, sample, reset, pixelRatio, lowFps,
    get pressure() { return pressure; },
    get modelScale() { return modelScale; },
    get mode() { return mode; },
    get preset() { return presets[level]; },
    get particleStep() { return level === 0 ? 3 : level === 1 ? 2 : 1; },
    get lowDetail() { return level <= 1; },
  };
}
