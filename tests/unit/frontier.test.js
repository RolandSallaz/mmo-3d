import test from "node:test";
import assert from "node:assert/strict";
import { addFrontierSpawns, createFrontier } from "../../server/frontier.js";
import { ACTIVE_MODULES, EVENT_MS, VARIANTS, phased, sectorEvent } from "../../shared/frontier.js";
import { WORLD_SIZE, miningSystems, huntingSystems, jumpGates } from "../../shared/world.js";
import { createInventory } from "../../server/inventory.js";
import { workshopOrder } from "../../server/workshop.js";
import { ITEMS } from "../../shared/inventory.js";

const fields = miningSystems(WORLD_SIZE);
test("frontier spawns and event locations resolve to actual systems",()=>{
  const spawns = [];
  const grounds = huntingSystems(WORLD_SIZE);
  addFrontierSpawns(spawns,grounds);
  for (const site of grounds) {
    assert.ok(!fields.some(f=>f.id===site.id));
    const gates = jumpGates(WORLD_SIZE).filter(g=>g.from===site.id);
    assert.deepEqual(gates.map(g=>g.to),[site.entrance]);
    const locals = spawns.filter(s=>s.field===site);
    assert.equal(locals.length,4);
    for (const {home,kind} of locals) {
      assert.equal(VARIANTS[kind].species,site.species);
      assert.ok(Math.hypot(home.x-gates[0].x,home.y-gates[0].y)>1500);
    }
  }
  assert.equal(spawns.filter(s=>VARIANTS[s.kind].boss).length,5);
  for (const spawn of spawns) {
    assert.ok(spawn.field);
    assert.ok(ITEMS[VARIANTS[spawn.kind].item].stackable);
  }
  assert.equal(phased("phantomBoss",8100),true);
  assert.equal(phased("phantom",10000),false);
  const unique = new Set();
  for (let i=0;i<30;i++) {
    const event = sectorEvent(i*EVENT_MS,fields);
    assert.ok((event.type==="hunt"?grounds:fields).some(s=>s.id===event.sector));
    unique.add(event.type+event.sector);
    assert.equal(event.endsAt,(i+1)*EVENT_MS);
  }
  assert.equal(unique.size,25);
});

test("every active module consumes its recipe and fits into cargo",()=>{
  for (const [item,[,,,,total,needs]] of Object.entries(ACTIVE_MODULES)) {
    const inventory = createInventory();
    inventory.credits = total;
    inventory.cargo = Object.keys(needs);
    inventory.cargoExtras = Object.fromEntries(Object.entries(needs).map(([id,n])=>[id,n-1]));
    assert.equal(workshopOrder(inventory,{item,total,side:"craft",quantity:1}),undefined);
    assert.equal(inventory.credits,0);
    assert.deepEqual(inventory.cargo.filter(Boolean),[item]);
    assert.equal(ITEMS[item].slot,"module");
  }
});

test("module is selected server-side and cooldown survives changing equipment",()=>{
  const handlers = {};
  const player = {online:true,hp:10,shield:1,maxShield:45};
  const room = {state:{simulationMs:0,players:new Map([["s",player]])},
    onMessage:(name,fn)=>handlers[name]=fn,clock:{setInterval(){}}};
  const loadout = {module:"shieldSurge"};
  const api = createFrontier(room,fields,new Map([["pilot",loadout]]),[],[]);
  const client = {sessionId:"s",auth:{characterId:"pilot"},send(){}};
  handlers["module:activate"](client,"blink");
  assert.equal(player.shield,36);
  loadout.module = "afterburner";
  handlers["module:activate"]({...client},"");
  assert.equal(api.boosted(player,performance.now()),false);
});
