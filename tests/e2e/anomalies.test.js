import assert from "node:assert/strict";
import { test } from "node:test";
import { WORLD_SIZE, miningSystems } from "../../shared/world.js";
import { connectPilot, createPilot, startGame, waitFor } from "./game.js";

test("a pilot receives a local anomaly signal and collects its iridium in flight", { timeout: 125_000 }, async () => {
  const game = await startGame();
  let pilot;
  try {
    const [field] = miningSystems(WORLD_SIZE);
    const position = { x: field.x + field.radius + 800, y: field.y, heading: 0 };
    const character = await createPilot(game, { nickname: "Геолог", position });
    pilot = await connectPilot(game, character);
    const signals = [];
    pilot.room.onMessage("loot:notice", message => signals.push(message));
    const [id, drop] = await waitFor(() => [...(pilot.room.state?.spaceLoot ?? [])]
      .find(([, loot]) => loot.anomalyUntil && loot.item === "iridiumOre"), "iridium anomaly", 75_000);
    assert.ok(drop.anomalyUntil > pilot.room.state.simulationMs);
    assert.ok(signals.some(message => message.includes(field.label)));
    pilot.room.send("loot:collect", id);
    await waitFor(() => !pilot.room.state.spaceLoot.has(id), "autopilot collection", 30_000);
    const inventory = await pilot.inventory();
    assert.ok(inventory.cargo.includes("iridiumOre"));
  } finally {
    await pilot?.room.leave();
    await game.close();
  }
});
