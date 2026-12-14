import test from "node:test";
import assert from "node:assert/strict";
import { startGame, createPilot, connectPilot, waitFor } from "./game.js";
import { createInventory } from "../../server/inventory.js";
import { remotePlanets, WORLD_SIZE } from "../../shared/world.js";

test("faction allies cannot shoot one another and patrols intercept an enemy after damage", async t => {
  const game = await startGame();
  const pilots = [];
  t.after(async () => {
    await Promise.allSettled(pilots.map(p => p.room.leave()));
    await game.close();
  });
  const planet = remotePlanets(WORLD_SIZE, 0).find(p => p.id === "planet:nival:0");
  async function spawn(nickname, faction, offset) {
    const inventory = createInventory();
    inventory.faction = faction;
    inventory.equipment["weapon-nose"] = "starterLaser";
    const position = { x: planet.x + 450, y: planet.y + offset, heading: 0 };
    const pilot = await connectPilot(game, await createPilot(game, { nickname, inventory, position }));
    pilots.push(pilot);
    return pilot;
  }
  const victim = await spawn("Мира", "polar", 0);
  const ally = await spawn("Иней", "polar", 100);
  const enemy = await spawn("Искра", "amber", 150);
  const id = victim.room.sessionId;
  const patrol = "npc:patrol:2";
  await waitFor(() => victim.room.state.players.get(patrol) && ally.room.state.players.get(id), "contacts");
  for (const target of [id, patrol]) {
    ally.room.send("attack", target);
    await ally.inventory();
    assert.equal(ally.player.attackTarget, "");
  }
  assert.equal(victim.player.hp, victim.player.maxHp);
  assert.notEqual(victim.room.state.players.get(patrol).attackTarget, enemy.room.sessionId);
  enemy.room.send("attack", id);
  await waitFor(() => victim.player.hp < victim.player.maxHp, "enemy hit");
  await waitFor(() => victim.room.state.players.get(patrol)?.attackTarget === enemy.room.sessionId, "patrol defense");
});
