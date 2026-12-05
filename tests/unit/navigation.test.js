import assert from "node:assert/strict";
import { test } from "node:test";
import { planFlight } from "../../shared/solar-navigation.js";
import {
  JUMP_GATE_APERTURE_RADIUS, SYSTEM_CONNECTIONS, WORLD_SIZE, jumpGateCapture, jumpGateCrossing,
  jumpGates, solarSystems, systemRoute, travelSystems,
} from "../../shared/world.js";

test("every sector is reachable and every route has a reciprocal exit for each gate", () => {
  const systems = travelSystems(WORLD_SIZE);
  const gates = new Map(jumpGates(WORLD_SIZE).map((gate) => [gate.id, gate]));
  assert.equal(gates.size, SYSTEM_CONNECTIONS.length * 2);
  for (const origin of systems) {
    for (const destination of systems) {
      if (origin === destination) continue;
      const route = systemRoute(origin.id, destination.id);
      assert.equal(route[0], origin.id);
      assert.equal(route.at(-1), destination.id);
      assert.equal(new Set(route).size, route.length);
      for (let i = 1; i < route.length; i++) {
        const gate = gates.get(`gate:${route[i - 1]}:${route[i]}`);
        assert.ok(gate);
        assert.equal(gates.get(gate.exitId)?.exitId, gate.id);
      }
    }
  }
  assert.deepEqual(systemRoute("nival", "saffron"), ["nival", "lumena", "saffron"]);
});

test("fast movement crosses every gate from either side and a flight outside the aperture misses", () => {
  for (const gate of jumpGates(WORLD_SIZE)) {
    const point = (longitudinal, lateral) => ({
      x: gate.x + gate.exitX * longitudinal - gate.exitY * lateral,
      y: gate.y + gate.exitY * longitudinal + gate.exitX * lateral,
    });
    const start = point(200, 15);
    const end = point(-200, 15);
    for (const [a, b, side] of [[start, end, 1], [end, start, -1]]) {
      const crossing = jumpGateCrossing(gate, a, b);
      assert.equal(crossing?.side, side, gate.id);
      assert.ok(Math.abs(crossing.lateral - 15) < 1e-8, gate.id);
    }
    const outside = JUMP_GATE_APERTURE_RADIUS + 5;
    assert.equal(jumpGateCapture(gate, point(200, outside), point(-200, outside)), undefined);
    assert.equal(jumpGateCrossing(gate, start, start), undefined);
  }
});

test("the autopilot steers around the heat zone instead of cutting through it", () => {
  const [star] = solarSystems(WORLD_SIZE);
  const start = { x: star.x - 2400, y: star.y };
  const finish = { x: star.x + 2400, y: star.y };
  const route = planFlight(start, finish, WORLD_SIZE);
  assert.ok(route.length > 1);
  assert.deepEqual(route.at(-1), finish);
  for (const [i, from] of [start, ...route.slice(0, -1)].entries()) {
    const to = route[i];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const closest = Math.max(0, Math.min(1, ((star.x - from.x) * dx + (star.y - from.y) * dy) / (dx * dx + dy * dy)));
    assert.ok(Math.hypot(from.x + dx * closest - star.x, from.y + dy * closest - star.y) >= star.heatRadius);
  }
});
