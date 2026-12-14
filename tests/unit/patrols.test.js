import assert from "node:assert/strict";
import { test } from "node:test";
import { PirateFleet } from "../../server/pirate-fleet.js";
import { SecurityFleet } from "../../server/security-fleet.js";
import { closestSystem, HOME_BELTS, jumpGates, PIRATE_FACTION, pirateStationPosition, travelSystems, WORLD_SIZE } from "../../shared/world.js";

const systems = travelSystems(WORLD_SIZE);
const systemById = new Map(systems.map((system) => [system.id, system]));
const sectorAt = (ship) => closestSystem(systems, ship).id;
const createShip = (data) => ({ online: true, hp: 100, landing: "", attackTarget: "", ...data });

function createRoom() {
  const home = systemById.get("lumena");
  const ports = {
    planet: { x: home.x + 4100, y: home.y },
    arid: { x: home.x + 2400, y: home.y },
    "planet:nival:0": systemById.get("nival"),
    "planet:nival:1": systemById.get("nival"),
    "planet:saffron:0": systemById.get("saffron"),
    "planet:saffron:1": systemById.get("saffron"),
  };
  return {
    state: { players: new Map() }, destinations: new Map(), planet: ports.planet, desertPlanet: ports.arid,
    dockPosition: (port) => ports[port] ?? ports.planet,
    traders: { pilots: new Map() }, security: { pilots: new Map() },
    findAttackTarget(_, id) { return { ship: this.state.players.get(id) }; },
    updateAttack() {}, applySolarDamage() {},
  };
}

test("solar patrols prioritize an unprovoked pirate on the first tick after a gate crossing", () => {
  const room = createRoom();
  const fleet = new SecurityFleet(room, createShip, sectorAt);
  const pirate = createShip({ ...systemById.get("belt"), faction: PIRATE_FACTION });
  room.state.players.set("pirate", pirate);
  fleet.update(room, 1 / 30, 1000, new Map());
  const patrols = [...fleet.pilots.values()];

  const gates = jumpGates(WORLD_SIZE);
  for (const [sector, belt] of Object.entries(HOME_BELTS)) {
    const gate = gates.find(({ from, to }) => from === sector && to === belt);
    Object.assign(pirate, { x: gate.x, y: gate.y });
    fleet.update(room, 1 / 30, 1033, new Map());
    assert.ok(patrols.every(({ ship, sector: home }) => (ship.attackTarget === "pirate") === (home === sector)), sector);
  }
  Object.assign(pirate, systemById.get("copper-belt"));
  fleet.update(room, 1 / 30, 1066, new Map());
  assert.ok(patrols.every(({ ship }) => ship.attackTarget !== "pirate"));
});

test("Black Dock guards engage a foreign patrol on entry and stand down when it leaves", () => {
  const room = createRoom();
  const fleet = new PirateFleet(room, createShip, sectorAt);
  const outside = systemById.get("copper-belt");
  const dock = pirateStationPosition(WORLD_SIZE);
  const intruder = createShip(outside);
  room.state.players.set("foreign-patrol", intruder);
  room.security.pilots.set("foreign-patrol", { ship: intruder });
  room.state.players.set("friendly", createShip({ ...dock, faction: PIRATE_FACTION }));
  const guards = [...fleet.pilots.values()].filter(({ guardsHarbor }) => guardsHarbor);
  assert.equal(guards.length, 2);

  fleet.update(room, 1 / 30, 1000, new Map());
  assert.ok(guards.every(({ ship }) => !ship.attackTarget));
  Object.assign(intruder, { x: dock.x, y: dock.y + 3400 });
  fleet.update(room, 1 / 30, 1033, new Map());
  assert.ok(guards.every(({ ship }) => ship.attackTarget === "foreign-patrol"));
  Object.assign(intruder, outside);
  fleet.update(room, 1 / 30, 1066, new Map());
  assert.ok(guards.every(({ ship }) => !ship.attackTarget));
});

test("patrol escorts cargo and a nearby convoy can trigger a time-limited distress signal", () => {
  const room = createRoom();
  const patrols = new SecurityFleet(room, createShip, sectorAt);
  const pirates = new PirateFleet(room, createShip, sectorAt);
  const trader = createShip({ x: room.planet.x + 1500, y: room.planet.y, heading: 0, nickname: "Мира" });
  room.traders.pilots.set("trader", { ship: trader, cargo: { item: "ironOre", quantity: 3 } });
  const point = patrols.escortPoint(room, [...patrols.pilots.values()][0], room.planet, 1000);
  assert.equal(point.x, trader.x + 120);
  const raider = pirates.pilots.get("npc:raider:2");
  raider.guardsHarbor = true;
  const messages = [];
  room.clients = [{ sessionId: "pilot", send: (_, text) => messages.push(text) }];
  room.state.players.set("pilot", createShip(trader));
  pirates.raidConvoy(room, 0, [room.planet]);
  pirates.raidConvoy(room, 180000, [room.planet]);
  assert.match(messages[0], /Мира/);
  assert.equal(raider.raidUntil, 225000);
  assert.equal(raider.guardsHarbor, false);
  pirates.raidConvoy(room, 180001, [room.planet]);
  assert.equal(messages.length, 1);
});

test("faction patrols defend local allies and release the attacker after 90 seconds", () => {
  for (const [sector, faction] of Object.entries({ lumena: "dawn", nival: "polar", saffron: "amber" })) {
    const room = createRoom();
    room.clients = { getById: () => undefined };
    const fleet = new SecurityFleet(room, createShip, sectorAt);
    const location = systemById.get(sector);
    const attacker = createShip({ ...location, faction: faction === "polar" ? "amber" : "polar" });
    room.state.players.set("enemy", attacker);
    room.state.players.set("ally", createShip({ ...location, faction }));
    function check(now, defending) {
      fleet.update(room, 1 / 30, now, new Map());
      for (const pilot of fleet.pilots.values()) {
        assert.equal(pilot.ship.attackTarget === "enemy", defending && pilot.sector === sector, sector);
      }
    }
    check(1000, false);
    fleet.report(room, "enemy", "ally", 1010);
    room.state.players.set("pirate", createShip({ ...location, faction: PIRATE_FACTION }));
    check(1050, true);
    Object.assign(attacker, systemById.get("belt"));
    check(1100, false);
    Object.assign(attacker, location);
    check(1200, true);
    check(91010, false);
  }
});

test("each home belt has a local raider who waits for an answer before pursuing a pilot", async () => {
  for (const sector of Object.values(HOME_BELTS)) {
    const room = createRoom();
    const fleet = new PirateFleet(room, createShip, sectorAt);
    const raider = [...fleet.pilots.values()].find(pilot => sectorAt(pilot.ship) === sector);
    assert.ok(raider?.local);
    const player = createShip({ x: raider.ship.x, y: raider.ship.y + 100 });
    const calls = [];
    const client = { sessionId: "visitor", send(type, message) { if (type === "pirate:call") calls.push(message); } };
    room.clients = { getById: () => client };
    room.pilots = new WeakMap([[player, {}]]);
    room.state.players.set(client.sessionId, player);
    const now = performance.now();
    fleet.update(room, 1 / 30, now, new Map());
    assert.equal(calls.length, 1);
    assert.equal(raider.ship.attackTarget, "");
    await fleet.calls.answer(room, client, { id: calls[0].id, choice: "refuse" });
    fleet.update(room, 1 / 30, now + 500, new Map());
    assert.equal(raider.ship.attackTarget, client.sessionId);
  }
});
