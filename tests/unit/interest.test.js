import test from "node:test";
import assert from "node:assert/strict";
import { jumpGates, WORLD_SIZE } from "../../shared/world.js";
import { contactIndex, updateView, sendNearby } from "../../server/interest.js";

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
