// Ratios are ceilings on physical pixels per CSS pixel. World coordinates stay unchanged.
const presets = [
  { id: "low", label: "Низкое", pixelRatio: .8, mapMs: 100, stars: 2, nearRadius: 84, tentacleMs: 100, trails: false },
  { id: "medium", label: "Среднее", pixelRatio: 1, mapMs: 50, stars: 3, nearRadius: 54, tentacleMs: 50, trails: true },
  { id: "high", label: "Высокое", pixelRatio: 1.5, mapMs: 33, stars: 3, nearRadius: 38, tentacleMs: 33, trails: true },
  { id: "ultra", label: "Ультра", pixelRatio: 2, mapMs: 33, stars: 3, nearRadius: 30, tentacleMs: 0, trails: true },
];
const AUTO_MAX = 2;

export function createGraphics(initialMode) {
  let mode, level, previous, duration, count, slowMs, fastMs;
  function reset() {
    previous = undefined;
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
      slowMs = frameMs > 25 ? slowMs + duration : 0;
      fastMs = frameMs < 18.5 ? fastMs + duration : 0;
      if (slowMs >= 2000 && level > 0) {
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
  };
}
