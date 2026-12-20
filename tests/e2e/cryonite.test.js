import { createInventory } from "../../server/inventory.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { cryoniteSites, ICE, CRYONITE, FROST, FROST_HEART } from "../../shared/cryonite.js";
import { miningSystems, WORLD_SIZE } from "../../shared/world.js";
import { startGame, createPilot, connectPilot, waitFor } from "./game.js";

test("a cryonite telegraphs an ice shot, slows the pilot and releases the hull", async t => {
  const game = await startGame();
  let client;
  t.after(async () => { await client?.room.leave(); await game.close(); });
  const belt = miningSystems(WORLD_SIZE).find(field => field.id === "belt");
  const home = cryoniteSites([belt])[0].patrols[1];
  const position = { x: home.x, y: home.y - 130, heading: 0 };
  const pilot = await createPilot(game, { nickname: "Иней", position });
  client = await connectPilot(game, pilot);
  await waitFor(() => client.player, "initial state");
  const state = client.room.state;
  const ice = () => [...state.wildNoctils.values()].filter(a => a.kind === CRYONITE);
  await waitFor(() => ice().some(a => a.charging), "ice windup");
  assert.equal(ice().length, 4);
  const hp = client.player.hp;
  await waitFor(() => [...state.slimeCharges.values()].some(shot => shot.ice), "ice projectile");
  await waitFor(() => client.player.frozenUntil > state.simulationMs, "freeze");
  assert.equal(client.player.hp, hp - ICE.damage);
  assert.ok(client.player.frozenUntil - state.simulationMs > ICE.duration - 300);
  assert.ok(client.messages.some(m => m.type === "slime:impact" && m.body.ice));
  client.room.send("move", { x: position.x, y: position.y - 600, direct: true });
  await waitFor(() => client.player.y < position.y - 3, "movement");
  async function speed() {
    const start = state.simulationMs;
    const y = client.player.y;
    await waitFor(() => state.simulationMs - start >= 1000, "one second of flight");
    return (y - client.player.y) * 1000 / (state.simulationMs - start);
  }
  const slowed = await speed();
  await waitFor(() => !client.player.frozenUntil, "thaw");
  const normal = await speed();
  assert.ok(Math.abs(slowed / normal - (1 - ICE.slow)) < .08, JSON.stringify({ slowed, normal }));
});

test("the Frost Heart strikes, drops ore and awards boss credit on defeat", async t => {
  const game = await startGame();
  let client;
  t.after(async () => { await client?.room.leave(); await game.close(); });
  const belt = miningSystems(WORLD_SIZE).find(field => field.id === FROST.sector);
  const position = { x: belt.x + FROST.offsetX + 345, y: belt.y, heading: -Math.PI / 2 };
  const inventory = { ...createInventory(), shipModel: "vega",
    equipment: { "weapon-left": "ion", "weapon-right": "ion", "weapon-nose": "ion" } };
  const pilot = await createPilot(game, { nickname: "Полярник", inventory, position });
  client = await connectPilot(game, pilot);
  const boss = () => client.room.state.wildNoctils?.get(FROST_HEART);
  await waitFor(() => boss()?.strikeAt, "warning");
  assert.equal(boss().hp, FROST.hp);
  assert.equal([...client.room.state.wildNoctils.values()].filter(a => a.kind === CRYONITE).length, 6);
  const hp = client.player.hp;
  await waitFor(() => !boss().strikeAt, "area damage");
  assert.ok(client.player.hp <= hp - FROST.damage);
  assert.ok(client.player.frozenUntil > client.room.state.simulationMs);
  const beforeKill = client.messages.length;
  client.room.send("attack", "npc:noctil:" + FROST_HEART);
  await waitFor(() => !boss(), "defeat");
  // Removal is replicated independently of the database transaction. Wait
  // for the reward notification before checking the persisted inventory.
  await waitFor(() => client.messages.slice(beforeKill).some(m =>
    m.type === "inventory:state" && m.body.pilotXp === 40), "boss reward");
  const saved = await client.inventory();
  assert.equal(saved.credits, inventory.credits + 100);
  assert.equal(saved.pilotXp, 40);
  const drops = [...client.room.state.spaceLoot.values()].map(d => d.item);
  for (const item of ["alloy","iridiumOre","cobaltOre"]) assert.ok(drops.includes(item), item);
});
