import assert from "node:assert/strict";
import test from "node:test";
import { createInventory } from "../../server/inventory.js";
import { initializeAuction, listings, tradeLot } from "../../server/auction.js";
import { createPilot, startGame, connectPilot, waitFor } from "./game.js";

test("auction reserves cargo, refunds outbid pilots and settles exactly once", async t => {
  const game = await startGame();
  t.after(()=>game.close());
  const db = game.pool;
  await initializeAuction(db);
  const [seller,a,b] = await Promise.all(["Seller","Alpha","Beta"].map(async nickname=>{
    const inventory = createInventory();
    inventory.credits = 100;
    inventory.stationStorage = nickname === "Seller" ? {frostShard:2,missile3:1} : {};
    return (await createPilot(game,{nickname,inventory})).id;
  }));
  const read = async id => (await db.query("SELECT inventory,revision FROM player_inventory WHERE character_id=$1",[id])).rows[0];
  const order = async (actor,data) => tradeLot(db,actor,{revision:(await read(actor)).revision,...data});
  await order(seller,{action:"list",item:"frostShard",amount:2,price:10});
  const [{id}] = await listings(db,a);
  assert.equal((await read(seller)).inventory.stationStorage.frostShard,undefined);
  await assert.rejects(order(seller,{action:"bid",id,price:10}),/ставку/);
  await order(a,{action:"bid",id,price:10});
  assert.equal((await read(a)).inventory.credits,90);
  await assert.rejects(order(seller,{action:"cancel",id}),/Отмена/);
  await order(b,{action:"bid",id,price:11});
  assert.equal((await read(a)).inventory.credits,100);
  await db.query("UPDATE pilot_auction SET ends_at=now() WHERE id=$1",[id]);
  const results = await Promise.allSettled([1,2].map(()=>tradeLot(db,null,{action:"settle",id})));
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.equal((await read(seller)).inventory.credits,111);
  assert.equal((await read(b)).inventory.credits,89);
  assert.equal((await read(b)).inventory.stationStorage.frostShard,2);
  await order(seller,{action:"list",item:"missile3",amount:1,price:20});
  const [launcher] = await listings(db,a);
  await assert.rejects(order(a,{action:"bid",id:launcher.id,price:20}),/4-го уровня/);
  assert.equal((await read(a)).inventory.credits,100);
});

test("hive contains a queen and a deployed mine yields chitin and the hunt bonus", async t=>{
  const game = await startGame();
  const clients = [];
  t.after(async()=>{
    for (const c of clients) await c.room.leave();
    await game.close();
  });
  const {huntingSystems,WORLD_SIZE} = await import("../../shared/world.js");
  const hive = huntingSystems(WORLD_SIZE).find(f=>f.id==="hive");
  async function join(nickname,x,y) {
    const inventory = createInventory();
    inventory.equipment.module = "mineLayer";
    const pilot = await createPilot(game,{nickname,position:{x,y,heading:0},inventory});
    const client = await connectPilot(game,pilot);
    clients.push(client);
    await waitFor(()=>client.player?.online,"pilot in hive");
    return client;
  }
  const scout = await join("Наблюдатель",hive.x,hive.y);
  const creatures = ()=>[...scout.room.state.wildNoctils.values()];
  await waitFor(()=>creatures().some(a=>a.kind==="vespidBoss"),"queen");
  assert.ok(creatures().every(a=>a.kind.startsWith("vespid")));
  const vespid = await waitFor(()=>creatures().find(a=>a.kind==="vespid"),"worker");
  const hunter = await join("Минёр",vespid.x,vespid.y);
  hunter.room.send("module:activate","");
  const drops = ()=>[...hunter.room.state.spaceLoot.values()].map(d=>d.item);
  await waitFor(()=>drops().includes("vespidPart"),"chitin");
  assert.ok(drops().includes("alloy"));
});
