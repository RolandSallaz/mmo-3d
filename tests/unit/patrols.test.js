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
  const wanted = createShip(room.planet);
  room.state.players.set("pirate", pirate);
  room.state.players.set("wanted", wanted);
  fleet.warrants.set("wanted", 2000);
  fleet.update(room, 1 / 30, 1000, new Map());
  const patrols = [...fleet.pilots.values()];
  assert.ok(patrols.some(({ ship }) => ship.attackTarget === "wanted"));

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
