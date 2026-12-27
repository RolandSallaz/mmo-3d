import test from "node:test";
import assert from "node:assert/strict";
import { startGame, createPilot, connectPilot, waitFor } from "./game.js";
import { createInventory } from "../../server/inventory.js";

function network({ room }) {
  let response;
  room.onMessage("port:error", error => { response = { error }; });
  room.onMessage("port:state", state => { response = state; });
  return async (action, data = {}) => {
    response = null;
    room.send("port:action", { action, ...data });
    return waitFor(() => response, action);
  };
}

test("escrow is settled once, corporation shares local ore and alliances require consent", async t => {
  const game = await startGame();
  const pilots = [];
  t.after(async () => {
    await Promise.allSettled(pilots.map(p => p.room.leave()));
    await game.close();
  });
  const cargo = ["ironOre","copperOre","cobaltOre","iridiumOre"];
  for (const nickname of ["Марс","Мира","Сириус"]) {
    const inventory = { ...createInventory(), credits: 100, shipModel: "courier",
      ownedShips: [{ id: "initial", model: "courier" }], cargo,
      cargoExtras: Object.fromEntries(cargo.map(item => [item,9])) };
    pilots.push(await connectPilot(game, await createPilot(game, { nickname, inventory })));
  }
  const [a,b,c] = pilots.map(network);
  const lot = { item:"ironOre", quantity:2, total:24 };
  const id = (await a("offer",lot)).orders[0].id;
  const results = await Promise.all([b("fill",{id}),c("fill",{id})]);
  assert.equal(results.filter(r => r.error).length,1);
  assert.deepEqual((await a("settle",{id,filled:true})).orders,[]);
  assert.equal((await pilots[0].inventory()).credits,124);
  const request = (await a("request",lot)).orders[0];
  assert.ok(!(await b("fill",request)).error);
  assert.deepEqual((await a("settle",{id:request.id,filled:true})).orders,[]);
  assert.equal((await pilots[0].inventory()).cargoExtras.ironOre,9);
  const { corp } = await a("create",{ name:"Полюс" });
  assert.equal((await b("join",{name:corp.invite})).corp.members,2);
  for (const item of cargo) assert.ok(!(await b("deposit",{item,quantity:5})).error);
  assert.ok((await b("build")).error);
  assert.equal((await a("build")).sites[0].level,1);
  assert.ok((await a("withdraw",{item:"ironOre",quantity:1})).error);
  const other = (await c("create",{name:"Астра"})).corp;
  assert.equal((await a("ally",{id:other.id})).corp.allied,null);
  assert.equal((await c("ally",{id:corp.id})).corp.allied,true);
});

test("players in different systems share the roster but only see nearby contacts", async t => {
  const game = await startGame();
  const pilots = [];
  t.after(async () => {
    await Promise.allSettled(pilots.map(p => p.room.leave()));
    await game.close();
  });
  for (const base of ["planet","planet:nival:0"]) {
    pilots.push(await connectPilot(game, await createPilot(game, { nickname: base, base })));
  }
  const [home, remote] = pilots;
  await waitFor(() => home.room.state?.roster?.size === 2 && remote.player, "roster");
  assert.equal(home.room.state.players.has(remote.room.sessionId),false);
  assert.equal(remote.room.state.players.has(home.room.sessionId),false);
  assert.equal(home.room.state.meteorites.size,4);
  assert.equal(remote.room.state.meteorites.size,0);
  let invited = false;
  remote.room.onMessage("party:state", state => { invited = !!state.invites.length; });
  home.room.send("party:action",{action:"create"});
  home.room.send("party:action",{action:"invite",target:remote.room.sessionId});
  await waitFor(() => invited, "party invite");
  remote.room.send("party:action",{action:"accept",target:home.room.sessionId});
  await waitFor(() => home.room.state.players.has(remote.room.sessionId), "remote teammate");
});

test("pilot-made equipment trades settle in both directions with a single seller fee", async t => {
  const game = await startGame();
  const pilots = [];
  t.after(async () => {
    await Promise.allSettled(pilots.map(p => p.room.leave()));
    await game.close();
  });
  for (const nickname of ["Оружейник","Покупатель"]) {
    const inventory = { ...createInventory(), credits: 2000 };
    if (!pilots.length) inventory.cargo[0] = "ion";
    pilots.push(await connectPilot(game, await createPilot(game, { nickname, inventory })));
  }
  const [a,b] = pilots.map(network);
  const item = { item:"ion", quantity:1, total:1500 };
  assert.ok((await a("offer",{ ...item, quantity:2 })).error);
  assert.ok((await a("request",{ ...item, item:"missile" })).error);
  assert.ok((await a("request",{ ...item, item:"lumenaFreight" })).error);
  const { id } = (await a("offer",item)).orders[0];
  assert.ok(!(await pilots[0].inventory()).cargo.includes("ion"));
  assert.ok(!(await b("fill",{id})).error);
  assert.ok((await pilots[1].inventory()).cargo.includes("ion"));
  assert.equal((await pilots[1].inventory()).credits,500);
  assert.ok(!(await a("settle",{id,filled:true})).error);
  assert.equal((await pilots[0].inventory()).credits,3455);
  const request = (await a("request",item)).orders[0];
  assert.ok(!(await b("fill",{id:request.id})).error);
  assert.equal((await pilots[1].inventory()).credits,1955);
  assert.ok(!(await a("settle",{id:request.id,filled:true})).error);
  assert.ok((await pilots[0].inventory()).cargo.includes("ion"));
  assert.equal((await pilots[0].inventory()).credits,1955);
});

test("worn equipment keeps its condition in escrow and only completed trades enter local history", async t => {
  const game = await startGame();
  const inventory = createInventory();
  inventory.cargo[0] = "ion";
  inventory.wear = { 0: 45 };
  const seller = await connectPilot(game, await createPilot(game, { nickname:"Механик", inventory }));
  const buyer = await connectPilot(game, await createPilot(game, { nickname:"Техник", inventory:{ ...createInventory(), credits:2000 } }));
  t.after(async () => {
    await Promise.allSettled([seller.room.leave(), buyer.room.leave()]);
    await game.close();
  });
  const a = network(seller), b = network(buyer);
  const order = { item:"ion", quantity:1, total:800 };
  assert.ok((await a("offer", order)).error);
  const request = (await b("request", order)).orders[0];
  assert.ok((await a("fill", { id:request.id })).error);
  await b("settle", request);
  const lot = (await a("offer", { ...order, wear:45 })).orders[0];
  assert.equal(lot.wear, 45);
  assert.deepEqual((await a("settle", lot)).sales, []);
  assert.equal((await seller.inventory()).wear[0], 45);
  const { id } = (await a("offer", { ...order, wear:45 })).orders[0];
  const { sales } = await b("fill", { id });
  assert.equal(sales.length, 1);
  assert.deepEqual(sales[0], { ...order, wear:45, time:sales[0].time });
  assert.equal((await buyer.inventory()).wear[0], 45);
  assert.equal((await a("settle", { id, filled:true })).sales.length, 1);
});
