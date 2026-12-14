import test from "node:test";
import assert from "node:assert/strict";
import { startGame, createPilot, connectPilot, waitFor } from "./game.js";
import { createInventory } from "../../server/inventory.js";
import { pirateStationPosition, WORLD_SIZE } from "../../shared/world.js";

test("the entire pirate fleet respects the same pass after a new login", { timeout: 30000 }, async t => {
  const game = await startGame();
  const base = pirateStationPosition(WORLD_SIZE);
  const inventory = createInventory();
  inventory.credits = 200;
  let pilot;
  t.after(async () => {
    await pilot?.room.leave();
    await game.close();
  });
  const account = await createPilot(game, {
    nickname: "Транзит", inventory, position: { x: base.x + 1000, y: base.y, heading: 0 },
  });
  pilot = await connectPilot(game, account);
  const call = await waitFor(() => pilot.messages.find(m => m.type === "pirate:call")?.body, "toll requested");
  const answer = { id: call.id, choice: "pay", price: 1 };
  pilot.room.send("pirate:answer", answer);
  pilot.room.send("pirate:answer", answer);
  await waitFor(() => pilot.messages.some(m => m.type === "pirate:end"), "pirate confirmation");
  await pilot.room.leave();
  pilot = await connectPilot(game, account);
  const fresh = await pilot.inventory();
  assert.equal(fresh.credits, 200 - call.price);
  assert.ok(fresh.piratePassUntil > Date.now());
  await waitFor(() => pilot.room.state?.players?.get("npc:raider:0")?.hp, "pirates visible");
  assert.equal(pilot.messages.some(m => m.type === "pirate:call"), false);
  for (const [id, ship] of pilot.room.state.players) {
    if (id.startsWith("npc:raider:")) assert.notEqual(ship.attackTarget, pilot.room.sessionId);
  }
});
