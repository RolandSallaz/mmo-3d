// Exercise a live room and the actual wire format, separately from renderer FPS.
// Every client sees the same 16 pairs of opponents and their ordered volleys.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { createInventory } from "../../server/inventory.js";
import { WORLD_SIZE } from "../../shared/world.js";
import { startGame, createPilot, connectPilot, waitFor } from "../e2e/game.js";

const game = await startGame();
const pilots = [];
const ticks = [];
try {
  for (let i = 0; i < 32; i++) {
    const inventory = createInventory();
    inventory.faction = i % 2 ? "polar" : "dawn";
    inventory.shipModel = "vega";
    inventory.equipment = {
      "weapon-left": "starterLaser", "weapon-right": "starterLaser", "weapon-nose": "starterLaser",
    };
    const position = {
      x: WORLD_SIZE / 2 - 22000 + (i % 8) * 110,
      y: WORLD_SIZE / 2 - 10000 + Math.floor(i / 8) * 200,
      heading: i % 2 ? -Math.PI / 2 : Math.PI / 2,
    };
    const pilot = await connectPilot(game, await createPilot(game, { nickname: "Fight-" + i, inventory, position }));
    pilots.push(pilot);
    pilot.room.onMessage("stats:pong", ({ tick }) => ticks.push(tick));
  }
  const ids = new Set(pilots.map(p => p.room.sessionId));
  await waitFor(() => pilots.every(p => p.player && pilots.every(other =>
    p.room.state.players.has(other.room.sessionId))), "all pilots share the same view");
  for (const [i, pilot] of pilots.entries()) pilot.room.send("attack", pilots[i ^ 1].room.sessionId);
  for (let n = 0; n < 7; n++) {
    pilots[0].room.send("stats:ping", performance.now());
    await delay(500);
  }
  for (const pilot of pilots) pilot.room.send("attack", "");
  await delay(350);
  const volleys = pilots.map(p => p.messages.filter(m => m.type === "laser:shots")
    .map(m => m.body.filter(shot => ids.has(shot.shooterId))).filter(group => group.length));
  const shots = volleys[0].flat();
  assert.equal(new Set(shots.map(s => s.shooterId)).size, 32);
  assert.ok(pilots.every(p => p.player.hp < p.player.maxHp && p.room.connection.isOpen));
  assert.ok(ticks.length);
  for (const received of volleys.slice(1)) assert.deepEqual(received, volleys[0]);
  let damageMessages = 0, damageEvents = 0;
  for (const [i, pilot] of pilots.entries()) {
    const packets = pilot.messages.filter(m => m.type === "damage:number");
    assert.ok(packets.length && packets.length <= volleys[i].length);
    assert.ok(packets.every(m => Array.isArray(m.body)));
    const hits = packets.flatMap(m => m.body);
    for (const incoming of [false, true]) {
      const from = pilots[incoming ? i ^ 1 : i].room.sessionId;
      const target = pilots[incoming ? i : i ^ 1].room.sessionId;
      const group = hits.filter(hit => Boolean(hit.incoming) === incoming);
      assert.equal(group.length, shots.filter(shot => shot.shooterId === from).length);
      assert.ok(group.every(hit => hit.target === target && hit.hull > 0));
    }
    damageMessages += packets.length;
    damageEvents += hits.length;
  }
  console.log({ damageMessages, damageEvents, clients: pilots.length, shotsPerObserver: shots.length,
    messagesPerObserver: volleys[0].length, largestVolley: Math.max(...volleys[0].map(v => v.length)),
    maxWindowTickP95Ms: Math.max(...ticks) });
} finally {
  await Promise.allSettled(pilots.map(p => p.room.leave()));
  await game.close();
}
