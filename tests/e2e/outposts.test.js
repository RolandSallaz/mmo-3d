import test from "node:test";
import assert from "node:assert/strict";
import { startGame, createPilot, connectPilot, waitFor } from "./game.js";
import { OUTPOSTS, cargoAmount } from "../../shared/outposts.js";

test("outposts require proximity and persist one supply per cooldown", async t => {
  const game = await startGame();
  const site = OUTPOSTS.get("outpost:lumena");
  const pilot = await createPilot(game, {
    nickname: "Парус", position: { x: site.x, y: site.y + 90, heading: 0 },
  });
  const client = await connectPilot(game, pilot);
  t.after(async () => { await client.room.leave(); await game.close(); });
  const notices = [];
  client.room.onMessage("outpost:result", text => notices.push(text));
  const { revision } = await client.inventory();
  client.room.send("outpost:use", { id: "outpost:nival", revision });
  await waitFor(() => notices.length, "out of range");
  assert.match(notices[0], /ближе/);
  const first = await client.inventory("outpost:use", { id: site.id, revision });
  assert.equal(cargoAmount(first, "ironOre"), 4);
  const next = await client.inventory("outpost:use", { id: site.id, revision: first.revision });
  assert.equal(next.revision, first.revision);
  assert.equal(cargoAmount(next, "ironOre"), 4);
  assert.ok(next.outpostTimers.lumena > Date.now());
});
