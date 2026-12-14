import test from "node:test";
import assert from "node:assert/strict";
import { PirateCalls } from "../../server/pirate-calls.js";

function encounter() {
  const calls = new PirateCalls();
  const ship = { hp: 100, online: true };
  const pilot = {};
  const messages = [];
  const client = { sessionId: "pilot", send: (type, data) => messages.push({ type, ...data }) };
  const room = {
    pilots: new WeakMap([[ship, pilot]]),
    state: { players: new Map([[client.sessionId, ship]]) },
    clients: { getById: () => client },
  };
  const now = performance.now();
  const approach = (at = now) => calls.allowAttack(room, client.sessionId, { nickname: "Грач" }, at, () => ship.online);
  assert.equal(approach(), false);
  const { id, price, duration } = messages[0];
  const inventory = { credits: price };
  const pay = (key = id) => calls.answer(room, client, { id: key, choice: "pay", price: 0 }, async change => {
    await Promise.resolve();
    change(inventory);
    return inventory;
  });
  return { calls, ship, room, pilot, id, messages, approach, pay, inventory, price, deadline: now + duration };
}

test("all raiders share one demand and payment, ignoring stale or repeated answers", async () => {
  const e = encounter();
  assert.equal(e.approach(), false);
  assert.equal(e.messages.length, 1);
  await e.pay(e.id + 1);
  assert.equal(e.inventory.credits, e.price);
  await Promise.all([e.pay(), e.pay()]);
  assert.equal(e.inventory.credits, 0);
  assert.ok(e.pilot.piratePassUntil > Date.now());
  assert.equal(e.approach(e.deadline), false);
  assert.equal(e.messages.length, 2);
  assert.equal(e.messages[1].type, "pirate:end");
});

test("insufficient funds leave time to decide, then silence triggers hostility without charge", async () => {
  const e = encounter();
  e.inventory.credits--;
  await e.pay();
  assert.equal(e.messages.at(-1).type, "pirate:error");
  assert.equal(e.approach(), false);
  e.calls.update(e.room, e.deadline);
  assert.equal(e.approach(e.deadline), true);
  assert.equal(e.inventory.credits, e.price - 1);
});

test("a pilot who leaves before the payment lock is acquired is not charged", async () => {
  const e = encounter();
  const paying = e.pay();
  e.ship.online = false;
  await paying;
  e.calls.update(e.room, e.deadline);
  assert.equal(e.inventory.credits, e.price);
  assert.equal(e.calls.active.size, 0);
  assert.equal(e.pilot.hostileUntil, undefined);
});
