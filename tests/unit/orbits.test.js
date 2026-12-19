import test from "node:test";
import assert from "node:assert/strict";
import { createOrbitFrame, desertPlanetPosition, freightStationPosition, planetPosition,
  remoteCelestials, remoteStations, WORLD_SIZE } from "../../shared/world.js";

test("orbital frames reuse positions without changing another observer's snapshot", () => {
  const frame = createOrbitFrame(WORLD_SIZE);
  const other = createOrbitFrame(WORLD_SIZE);
  const docks = [...frame.docks.values()];
  for (const elapsed of [100, 8_500_123, 45_000]) {
    frame.update(elapsed);
    assert.deepEqual(frame.planet, planetPosition(WORLD_SIZE, elapsed));
    assert.deepEqual(frame.desert, desertPlanetPosition(WORLD_SIZE, elapsed));
    assert.deepEqual(frame.freight, freightStationPosition(frame.planet, frame.sun));
    assert.deepEqual(frame.bodies, remoteCelestials(WORLD_SIZE, elapsed));
    assert.deepEqual(frame.stations, remoteStations(WORLD_SIZE, elapsed));
    for (const dock of docks) assert.equal(frame.docks.get(dock.id), dock);
    assert.deepEqual(other.bodies, remoteCelestials(WORLD_SIZE, 0));
  }
});
