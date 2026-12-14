import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@colyseus/sdk";
import { startGame, waitFor } from "./game.js";
import { FACTIONS } from "../../shared/factions.js";

test("accounts keep their faction and complete the same local delivery in all three systems", { timeout:90000 }, async t => {
  const game = await startGame();
  t.after(() => game.close());
  const join = options => new Client(game.endpoint).joinOrCreate("world",options);
  const pilots = [];
  for (const [faction, origin] of Object.entries(FACTIONS)) {
    const credentials = { nickname:"Test_"+faction, password:"Test-phrase-142", faction };
    await assert.rejects(join({...credentials, mode:"register"}), /ACCOUNT_PENDING/);
    await assert.rejects(join({...credentials, mode:"login"}), /ACCOUNT_PENDING/);
    const first = await join({...credentials, mode:"choose"});
    await first.leave();
    await assert.rejects(join({...credentials,mode:"register"}),/ACCOUNT_TAKEN/);
    await assert.rejects(join({...credentials,mode:"login",password:"bad-password"}),/ACCOUNT_DENIED/);
    const room = await join({...credentials,mode:"login",faction:"other"});
    const ship = () => room.state?.players?.get(room.sessionId);
    let inv;
    room.onMessage("*",()=>{});
    room.onMessage("inventory:state", state => { inv = state; });
    await waitFor(ship,"spawn");
    assert.equal(ship().faction,faction);
    assert.equal(ship().dockTarget,origin.home);
    room.send("inventory:get");
    await waitFor(()=>inv,"inventory");
    room.send("quest:accept",{revision:inv.revision});
    await waitFor(()=>inv.firstDelivery==="accepted","quest");
    pilots.push(async () => {
      room.send(origin.home==="planet" ? "planet:launch" : "remote-planet:launch",origin.home);
      await waitFor(()=>ship()?.landing==="","takeoff");
      room.send("station:dock",origin.station);
      await waitFor(()=>ship()?.landing==="landed" && ship().dockTarget===origin.station,"dock",30000);
      room.send("quest:deliver",{revision:inv.revision});
      await waitFor(()=>inv.firstDelivery==="completed","delivery");
      assert.equal(inv.credits,150);
      room.send("quest:arid:accept",{revision:inv.revision});
      await waitFor(()=>inv.aridFlight==="accepted","second mission");
      await room.leave();
    });
  }
  await Promise.all(pilots.map(run=>run()));
});
