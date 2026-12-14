import test from "node:test";
import assert from "node:assert/strict";
import { jumpGates, WORLD_SIZE } from "../../shared/world.js";
import { updateView, sendNearby } from "../../server/interest.js";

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
    contacts:new Set(), pendingContacts:new Set(), send:(_,data)=>messages.push(data),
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
