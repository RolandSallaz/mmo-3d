import { createHash } from "node:crypto";
import { createAsteroidNavigator } from "../../server/asteroid-navigation.js";
import { createFieldAsteroid, FIELD_ASTEROID_COUNT } from "../../server/meteorites.js";

// Time the first route after a field rebuild. Keep layouts deterministic so
// the route hash can detect changes to generated waypoints across runs.
let seed = 42;
function random() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 2 ** 32;
}

const field = { x: 0, y: 0 };
const start = { x: -3000, y: 0 };
const goal = { x: 3000, y: 0 };
const hash = createHash("sha256");
const durations = [];
for (let run = 0; run < 100; run++) {
  const rocks = Array.from({ length: FIELD_ASTEROID_COUNT }, (_, index) => createFieldAsteroid(field, index, random));
  const navigate = createAsteroidNavigator(rocks);
  const t = performance.now();
  const route = navigate(start, [goal]);
  durations.push(performance.now() - t);
  hash.update(JSON.stringify(route));
}

durations.sort((a, b) => a - b);
console.log({
  routes: durations.length,
  rocks: FIELD_ASTEROID_COUNT,
  p50ms: durations[49].toFixed(2),
  p95ms: durations[94].toFixed(2),
  routeHash: hash.digest("hex"),
});
