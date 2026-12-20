import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceRepairDroidFlight } from "../../src/repair-droid-flight.js";

function pilot() {
  return { x: 1000, y: 1000, heading: 0, hp: 20, maxHp: 20, online: true, repairDroid: true, model: "capsule" };
}

const step = 1000 / 60;
const range = (ship, droid) => Math.hypot(droid.x - ship.x, droid.y - ship.y);

test("the idle repair droid flies around both sides of a stationary ship", () => {
  const ship = pilot();
  const offsets = Array.from({ length: 481 }, (_, i) => {
    const droid = advanceRepairDroidFlight(ship, step * i);
    assert.ok(range(ship, droid) >= 22 - 1e-6);
    return droid.x - ship.x;
  });
  assert.ok(Math.min(...offsets) < -30);
  assert.ok(Math.max(...offsets) > 30);
});

test("the droid independently accelerates and follows a fast ship through a right turn", () => {
  const ship = pilot();
  const initial = advanceRepairDroidFlight(ship, 0);
  const startY = initial.y;
  ship.y -= 320 / 60;
  let droid = advanceRepairDroidFlight(ship, step);
  assert.ok(Math.abs(droid.y - startY) < 320 / 60);
  for (let i = 2; i <= 240; i++) {
    if (i > 120) {
      ship.heading = Math.PI / 2;
      ship.x += 320 / 60;
    } else {
      ship.y -= 320 / 60;
    }
    const previousHeading = droid.heading;
    droid = advanceRepairDroidFlight(ship, step * i);
    assert.ok(range(ship, droid) >= 22 - 1e-6 && range(ship, droid) < 90);
    assert.ok(Math.abs(droid.heading - previousHeading) < .12);
  }
  assert.ok(droid.x < ship.x - 20);
  assert.ok(Math.abs(droid.heading - ship.heading) < .1);
  assert.ok(droid.thrust > .85);
});

test("the droid approaches a damaged hull and resets its formation at a jump or re-equipping", () => {
  const ship = pilot();
  for (let i = 0; i < 120; i++) advanceRepairDroidFlight(ship, step * i);
  ship.hp -= 5;
  assert.equal(advanceRepairDroidFlight(ship, step * 120).welding, false);
  for (let i = 121; i < 220; i++) advanceRepairDroidFlight(ship, step * i);
  const welding = advanceRepairDroidFlight(ship, step * 220);
  assert.equal(welding.welding, true);
  assert.ok(range(ship, welding) < 27);
  assert.ok(welding.altitude < .2);

  ship.x += 65000;
  const arrived = advanceRepairDroidFlight(ship, step * 221);
  assert.equal(arrived.welding, false);
  assert.ok(range(ship, arrived) < 35);
  ship.repairDroid = false;
  assert.equal(advanceRepairDroidFlight(ship, step * 222), undefined);
  ship.repairDroid = true;
  const reequipped = advanceRepairDroidFlight(ship, step * 223);
  assert.notEqual(reequipped, arrived);
  assert.ok(range(ship, reequipped) < 35);
});

test("the droid welds for two seconds, then flies to the next quarter of the hull", () => {
  const ship = pilot();
  ship.hp = 8;
  const panels = [];
  for (let frame = 0; frame < 960; frame++) {
    const time = frame * step;
    const droid = advanceRepairDroidFlight(ship, time);
    assert.ok(range(ship, droid) >= 22 - 1e-6);
    const last = panels.at(-1);
    if (droid.beamPower > .2) {
      if (last && last.end === undefined) {
        assert.equal(droid.repairSpot, last.spot);
      } else {
        panels.push({ spot: droid.repairSpot, start: time, x: droid.x, y: droid.y });
      }
    } else if (last && last.end === undefined) {
      last.end = time;
    }
  }
  assert.ok(panels.length >= 4);
  for (let i = 0; i < 3; i++) {
    const panel = panels[i];
    const next = panels[i + 1];
    assert.ok(Math.abs(panel.end - panel.start - 2000) <= step + 1e-6);
    assert.ok(next.start - panel.end >= 300);
    assert.equal(next.spot, (panel.spot + 1) % 4);
    assert.ok(Math.hypot(next.x - panel.x, next.y - panel.y) > 22);
  }
});

test("compact escort interpolates between samples and resets on a jump", () => {
  const ship = pilot();
  const initial = advanceRepairDroidFlight(ship, 0, true);
  const x = initial.x;
  ship.x += 10;
  const first = advanceRepairDroidFlight(ship, 25, true);
  assert.equal(first.x, x + 10);
  assert.equal(first.time, 0);
  const from = advanceRepairDroidFlight(ship, 50, true).x;
  const middle = advanceRepairDroidFlight(ship, 75, true);
  assert.equal(middle.time, 50);
  assert.ok(Math.abs(middle.x - (initial.x + from) / 2) < 1e-6);
  assert.equal(advanceRepairDroidFlight(ship, 82, false).time, 82);
  ship.x += 1000;
  assert.ok(range(ship, advanceRepairDroidFlight(ship, 94, true)) < 50);
  ship.repairDroid = false;
  assert.equal(advanceRepairDroidFlight(ship, 100, true), undefined);
});
