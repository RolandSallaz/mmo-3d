import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@colyseus/sdk";
import { startGame, createPilot, connectPilot, waitFor } from "./game.js";

test("a restored session sees nearby objects and checkpoints position and market before logout", { timeout: 50_000 }, async () => {
  const game = await startGame();
  let active;
  try {
    const pilot = await createPilot(game, { nickname:"Навигатор" });
    const first = await connectPilot(game,pilot);
    active = first.room;
    await waitFor(() => first.player, "initial roster");
    const id = active.sessionId;
    const token = active.reconnectionToken;
    active.reconnection.enabled = false;
    await active.leave(false);
    active = await new Client(game.endpoint).reconnect(token);
    active.onMessage("*", () => {});
    await waitFor(() => active.state?.players?.get(id)?.online, "pilot reconnected");
    assert.equal(active.state.meteorites.size,4);
    active.send("planet:launch");
    await waitFor(() => active.state.players.get(id).landing === "", "launch");
    await waitFor(async () => {
      const result = await game.pool.query("SELECT flight_position FROM player_inventory WHERE character_id=$1", [pilot.id]);
      return Number.isFinite(result.rows[0].flight_position?.x);
    }, "in-flight checkpoint", 20000);
    const { rows } = await game.pool.query("SELECT quotes FROM world_markets");
    assert.equal(Object.keys(rows[0].quotes).length,36);
  } finally {
    if (active?.connection.isOpen) await active.leave();
    await game.close();
  }
});
