import { createDamageEvents } from "../../server/damage-events.js";
import test from "node:test";
import assert from "node:assert/strict";
import { jumpGates, WORLD_SIZE } from "../../shared/world.js";
import { contactIndex, updateView, sendNearby, flushLaserShots } from "../../server/interest.js";

test("gate previews include only contacts near the exit and disappear when flying away", () => {
  const gates = jumpGates(WORLD_SIZE);
  const gate = gates[0];
  const exit = gates.find(candidate => candidate.id === gate.exitId);
  const pilot = { x:gate.x, y:gate.y };
  const contact = { x:exit.x+150, y:exit.y };
  const distant = { x:exit.x+2400, y:exit.y };
  const visible = new Set();
  const messages = [];
  const client = {
    sessionId:"p", view:{ add: item=>visible.add(item), remove:item=>visible.delete(item) },
    contacts:new Map(), send:(_,data)=>messages.push(data),
  };
  const state = {
    players:new Map([["p",pilot],["near",contact],["far",distant]]),
    meteorites:new Map(), missiles:new Map(), slimeCharges:new Map(), spaceLoot:new Map(), wildNoctils:new Map(),
  };
  const room = { state, clients:[client], parties:{ teammates:()=>[] } };
  updateView(room,client);
  assert.deepEqual(visible,new Set([pilot,contact]));
  sendNearby(room,"laser:shots",[contact,distant]);
  assert.deepEqual(messages,[[contact]]);
  pilot.x += 6000;
  updateView(room,client);
  assert.deepEqual(visible,new Set([pilot]));
});

test("patches keep contacts stable, filter docked combat and forget deleted entities", () => {
  const pilot = { x: 100, y: 100 };
  const other = { x: 14000, y: 100 };
  const missile = { x: 500, y: 100 };
  const charge = { x: 700, y: 100 };
  const added = [], removed = [], sent = [];
  const client = { sessionId: "p", contacts: new Map(),
    view: { add: e => added.push(e), remove: e => removed.push(e) }, send: type => sent.push(type) };
  const state = { players: new Map([["p",pilot],["other",other]]), meteorites: new Map(), spaceLoot: new Map(),
    wildNoctils: new Map(), missiles: new Map([["m",missile]]), slimeCharges: new Map([["c",charge]]) };
  const team = new Set(["other"]);
  const room = { state, clients: [client], parties: { teammates: () => team } };
  let index;
  const patch = () => updateView(room, client, index = contactIndex(state, index));
  patch();
  team.clear();
  other.x = 15100;
  patch();
  assert.deepEqual(added, [pilot, other, missile, charge]);
  assert.deepEqual(removed, []);
  pilot.landing = "landed";
  patch();
  sendNearby(room, "laser:shots", [missile]);
  assert.deepEqual(sent, []);
  assert.deepEqual(removed, [missile, charge]);
  pilot.landing = "launching";
  other.x = 20000;
  state.slimeCharges.clear();
  patch();
  assert.deepEqual(removed, [missile, charge, other]);
  assert.deepEqual(added, [pilot, other, missile, charge, missile]);
  state.missiles.clear();
  patch();
  assert.deepEqual([...client.contacts.keys()], [pilot]);
  assert.deepEqual(removed, [missile, charge, other]);
});

test("32 simultaneous shooters deliver one ordered volley per observer per tick", () => {
  const players = new Map(), messages = [];
  const clients = Array.from({ length: 32 }, (_, sessionId) => {
    players.set(sessionId, { x: 500 + sessionId, y: 500 });
    return { sessionId, send: (type, shots) => messages.push({ type, shots }) };
  });
  const shots = clients.flatMap(({ sessionId }) => [0, 1].map(slotIndex =>
    ({ ...players.get(sessionId), shooterId: sessionId, slotIndex })));
  const room = { clients, state: { players }, laserShots: [...shots, { x: 9999999, y: 9999999 }] };
  flushLaserShots(room);
  flushLaserShots(room);
  assert.equal(messages.length, 32);
  assert.deepEqual(room.laserShots, []);
  for (const message of messages) {
    assert.equal(message.type, "laser:shots");
    assert.deepEqual(message.shots, shots);
  }
});

test("damage batches preserve per-client order and old clients still see individual hits", () => {
  const events = createDamageEvents();
  const receiver = (damageBatches) => ({
    auth: { damageBatches }, messages: [],
    send(type, body) { assert.equal(type, "damage:number"); this.messages.push(body); },
  });
  const pilot = receiver(true), other = receiver(true), legacy = receiver(false);
  const shield = { target: "p", shield: 9, hull: 0, x: 0, y: 0, incoming: true };
  const hull = { target: "q", shield: 0, hull: 8, x: 43, y: 12 };
  events.queue(pilot, shield);
  events.queue(other, hull);
  events.queue(pilot, hull);
  events.queue(legacy, shield);
  assert.deepEqual(pilot.messages, []);
  assert.deepEqual(legacy.messages, [shield]);
  events.flush();
  events.flush();
  assert.deepEqual(pilot.messages, [[shield, hull]]);
  assert.deepEqual(other.messages, [[hull]]);
  events.queue(pilot, hull);
  events.flush();
  assert.deepEqual(pilot.messages, [[shield, hull], [hull]]);
});
