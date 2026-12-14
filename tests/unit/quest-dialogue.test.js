import test from "node:test";
import assert from "node:assert/strict";
import { conversation } from "../../src/quest-dialogue.js";
import { FACTIONS } from "../../shared/factions.js";

test("the radio follows each faction's ports, belt and live objectives", () => {
  const cargo = new Set();
  for (const [faction, origin] of Object.entries(FACTIONS)) {
    const snapshot = { faction, equipment: {}, materialsQuestNoctils: 1 };
    const contact = id => conversation(id, { finish: id === "firstDelivery" ? origin.station : origin.second }, origin, snapshot);
    const first = contact("firstDelivery");
    assert.ok(first.offer.includes(origin.system));
    cargo.add(first.questions[0][1]);
    assert.ok(contact("aridFlight").offer.includes(origin.destination));
    assert.ok(contact("weaponFitment").offer.includes(origin.belt));
    assert.match(contact("materialsQuest").active, /1 из 2/);
  }
  assert.equal(cargo.size, 3);
});
