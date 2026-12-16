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
  function reset() {
    previous = undefined;
    stalls = 0;
    duration = count = slowMs = fastMs = 0;
  }
  function select(value) {
    const index = presets.findIndex((entry) => entry.id === value);
    mode = index < 0 ? "auto" : value;
    level = index < 0 ? AUTO_MAX : index;
    reset();
  }
  select(initialMode);

  function sample(time, paused = false) {
    if (paused) {
      reset();
      return;
    }
    const interval = time - previous;
    previous = time;
    // A single long frame can be asset loading. Repeated stalls must not
    // leave automatic quality stuck at the highest resolution.
    stalls = interval > 1000 ? stalls + 1 : 0;
    if (stalls >= 2 && mode === "auto") level = 0;
    if (!(interval > 0) || interval > 1000) {
      duration = count = slowMs = fastMs = 0;
      return;
    }
    duration += interval;
    count++;
    if (duration < 500) return;
    const frameMs = duration / count;
    if (mode === "auto") {
      // Ignore transient loading stalls and recover more slowly than we downshift.
      // The last step trades more detail for responsiveness only below 30 FPS.
      slowMs = frameMs > (level === 1 ? 33.34 : 25) ? slowMs + duration : 0;
      fastMs = frameMs < (level === 0 ? 23 : 18.5) ? fastMs + duration : 0;
      if (level > 0 && slowMs >= (frameMs > 65 ? 1000 : 2000)) {
        level--;
        slowMs = 0;
      } else if (fastMs >= 8000 && level < AUTO_MAX) {
        level++;
        fastMs = 0;
      }
    }
    duration = count = 0;
    return { fps: Math.round(1000 / frameMs), frameMs };
  }
  return {
    select, sample, reset,
    get mode() { return mode; },
    get preset() { return presets[level]; },
    get particleStep() { return level === 0 ? 3 : level === 1 ? 2 : 1; },
    get lowDetail() { return level <= 1; },
  };
}
