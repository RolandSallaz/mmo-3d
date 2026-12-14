import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { Client } from "@colyseus/sdk";
import { createInventory } from "../../server/inventory.js";
import { connectPilot, createPilot, startGame, waitFor } from "./game.js";

test("the workshop persists upgrades and a one-time transfer keeps the same pilot and invalidates the old token", { timeout: 60_000 }, async () => {
  const game = await startGame();
  try {
    const inventory = { ...createInventory(), credits: 100, pilotXp: 10,
      cargo: ["ironOre", "copperOre", null, null], cargoExtras: { ironOre: 2, copperOre: 1 } };
    const pilot = await createPilot(game, { nickname: "Инженер", inventory });
    const first = await connectPilot(game, pilot);
    let { revision } = await first.inventory();
    for (const [side, item, total] of [["train", "engineer", 0], ["craft", "engine30", 14], ["insure", "initial", 25]]) {
      const updated = await first.inventory("market:trade", { side, item, quantity: 1, total, revision });
      assert.equal(updated.revision, ++revision);
    }
    const { rows: [{ inventory: saved }] } = await game.pool.query(
      "SELECT inventory FROM player_inventory WHERE character_id = $1", [pilot.id]);
    assert.deepEqual(saved.skills, { engineer: 1 });
    assert.equal(saved.credits, 100 - 14 - 25);
    assert.deepEqual(saved.cargo, ["ironOre", "engine30", null, null]);
    assert.equal(saved.pilotXp, 15);
    assert.deepEqual(saved.orePolicies, [saved.activeShipId]);

    let code;
    first.room.onMessage("pilot:code", message => { code = message.code; });
    async function issue() {
      code = undefined;
      first.room.send("pilot:transfer");
      return waitFor(() => code, "transfer code");
    }
    const tokens = [0, 1].map(() => "v2-" + randomBytes(32).toString("hex"));
    const claim = (transferCode, inventoryToken) =>
      new Client(game.endpoint).joinOrCreate("world", { nickname: pilot.nickname, inventoryToken, transferCode });
    const expired = await issue();
    await assert.rejects(claim(expired, tokens[0]));
    await first.room.leave();
    await game.pool.query("UPDATE pilot_access SET expires_at = now() - interval '1 minute'");
    await assert.rejects(claim(expired, tokens[0]));
    const source = await connectPilot(game, pilot);
    let active;
    source.room.onMessage("pilot:code", message => { active = message.code; });
    source.room.send("pilot:transfer");
    await waitFor(() => active, "valid transfer code");
    await source.room.leave();
    const results = await Promise.allSettled(tokens.map(token => claim(active, token)));
    assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
    const winner = results.findIndex(({ status }) => status === "fulfilled");
    await results[winner].value.leave();
    await assert.rejects(connectPilot(game, pilot));
    await assert.rejects(claim(active, tokens[1 - winner]));
    const next = await connectPilot(game, { ...pilot, token: tokens[winner] });
    assert.equal((await next.inventory()).credits, saved.credits);
    await next.room.leave();
  } finally {
    await game.close();
  }
});

test("switching frontier hulls updates health and shield capacity on the server", async t => {
  const game = await startGame();
  const inventory = createInventory();
  for (const model of ["falcon", "atlasFreighter"]) {
    inventory.ownedShips.push({ id: "built-" + model, model, cargo: Array(model === "falcon" ? 12 : 36).fill(null),
      equipment: { module: "capacitor", shield: model === "falcon" ? "shield" : null } });
  }
  const client = await connectPilot(game, await createPilot(game, { nickname: "Пилот рубежа", inventory }));
  t.after(async () => { await client.room.leave(); await game.close(); });
  let state = await client.inventory();
  for (const [model, hp, shield] of [["falcon", 80, 95], ["atlasFreighter", 145, 0]]) {
    state = await client.inventory("hangar:select", { shipId: "built-" + model, revision: state.revision });
    await waitFor(() => client.player?.model === model, model);
    assert.equal(client.player.maxHp, hp);
    assert.equal(client.player.maxShield, shield);
  }
});
