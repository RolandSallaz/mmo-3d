import assert from "node:assert/strict";
import { test } from "node:test";
import { planFlight } from "../../shared/solar-navigation.js";
import {
  FRONTIERS, HOME_BELTS, JUMP_GATE_APERTURE_RADIUS, JUMP_GATE_RADIUS, SYSTEM_CONNECTIONS, WORLD_SIZE, jumpGateCapture, jumpGateCrossing,
  jumpGates, miningSystems, pirateStationPosition, remoteCelestials, solarSystems, systemRoute, travelSystems,
} from "../../shared/world.js";

test("the closest belt to each star is its own, and stellar coordinates are sector centers", () => {
  const stars = solarSystems(WORLD_SIZE);
  const belts = miningSystems(WORLD_SIZE);
  const stellarBodies = remoteCelestials(WORLD_SIZE, 0).filter(({ id }) => id.startsWith("star:"));
  assert.deepEqual({ x: stars[0].x, y: stars[0].y }, { x: WORLD_SIZE / 2, y: WORLD_SIZE / 2 });
  for (const star of stars) {
    const distance = ({ x, y }) => Math.hypot(x - star.x, y - star.y);
    const ownBelt = belts.find(({ id }) => id === HOME_BELTS[star.id]);
    assert.ok(belts.every((belt) => belt === ownBelt || distance(ownBelt) < distance(belt)));
    const body = stellarBodies.find(({ id }) => id === `star:${star.id}`);
    if (star.id !== "lumena") assert.deepEqual({ x: body.x, y: body.y }, { x: star.x, y: star.y });
  }
});

test("each belt has two connected frontier sectors, a border crossing and a path to the Rift", () => {
  const homes = { lumena: "belt", nival: "frost-belt", saffron: "copper-belt" };
  const systems = travelSystems(WORLD_SIZE);
  const gates = new Map(jumpGates(WORLD_SIZE).map((gate) => [gate.id, gate]));
  assert.equal(SYSTEM_CONNECTIONS.length, 23);
  assert.equal(gates.size, 46);
  for (const [star, belt] of Object.entries(homes)) {
    const exits = (from) => [...gates.values()].filter((gate) => gate.from === from).map(({ to }) => to);
    assert.deepEqual(exits(star), [belt]);
    const { inner, outer, neighbor } = FRONTIERS[star];
    assert.deepEqual(new Set(exits(belt)), new Set([star, inner, outer]));
    const branch = systems.find(s => s.entrance === outer);
    assert.deepEqual(new Set(exits(outer)), new Set([belt, inner, FRONTIERS[neighbor].inner, branch.id]));
    assert.ok(exits(inner).includes(outer));
    assert.deepEqual(systemRoute(star, "deep-field"), [star, belt, inner, "deep-field"]);
    assert.deepEqual(systemRoute("deep-field", belt), ["deep-field", inner, belt]);
    assert.deepEqual(systemRoute(star, neighbor),
      [star, belt, outer, FRONTIERS[neighbor].inner, homes[neighbor], neighbor]);
  }
  for (const origin of systems) {
    const localGates = [...gates.values()].filter(({ from }) => from === origin.id);
    for (const [index, gate] of localGates.entries()) {
      for (const other of localGates.slice(index + 1)) {
        assert.ok(Math.hypot(gate.x - other.x, gate.y - other.y) > JUMP_GATE_RADIUS * 2, origin.id);
      }
    }
    for (const destination of systems) {
      if (origin === destination) continue;
      const route = systemRoute(origin.id, destination.id);
      if (origin.kind === "pirate" || destination.kind === "pirate") {
        assert.deepEqual(route, []);
        continue;
      }
      assert.equal(route[0], origin.id);
      assert.equal(route.at(-1), destination.id);
      assert.equal(new Set(route).size, route.length);
      for (let i = 1; i < route.length; i++) {
        const gate = gates.get(`gate:${route[i - 1]}:${route[i]}`);
        assert.ok(gate);
        assert.equal(gates.get(gate.exitId)?.from, gate.to);
        assert.equal(gates.get(gate.exitId)?.exitId, gate.id);
      }
    }
  }
  assert.deepEqual(systemRoute("frost-belt", "belt"), ["frost-belt", "drift", "halo", "belt"]);
  const dock = pirateStationPosition(WORLD_SIZE);
  const nearest = [...systems].sort((a, b) => Math.hypot(a.x - dock.x, a.y - dock.y) - Math.hypot(b.x - dock.x, b.y - dock.y))[0];
  assert.equal(nearest.id, "quiet-harbor");
  assert.ok([...gates.values()].every(({ from, to }) => from !== nearest.id && to !== nearest.id));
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
