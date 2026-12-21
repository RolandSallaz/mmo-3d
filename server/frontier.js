import { advanceNoctil } from "./noctil-ai.js";
import { ACTIVE_MODULES, VARIANTS, sectorEvent, phased } from "../shared/frontier.js";
import { WORLD_SIZE } from "../shared/world.js";
import { CRYONITE, FROST_HEART } from "../shared/cryonite.js";
import { NOCTIL_MATRIARCH } from "../shared/noctils.js";

export function addFrontierSpawns(spawns, fields) {
  for (const field of fields) {
    // Two sentries on opposite flanks, then an elite and a boss deeper inside.
    const entry = Math.atan2(field.entryY, field.entryX);
    for (const [slot, [suffix, angle, distance]] of [
      ["", .72, 1200], ["", -.72, 1200], ["Elite", Math.PI / 2, 520], ["Boss", Math.PI, 1150],
    ].entries()) {
      const home = { x: field.x + Math.cos(entry + angle) * distance,
        y: field.y + Math.sin(entry + angle) * distance };
      spawns.push({ field, slot, kind: field.species + suffix, home });
    }
  }
}
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);

export function createFrontier(room, fields, loadouts, stars, gates) {
  const cooldown = new Map(), burns = new Map(), mines = new Map();
  const boost = new WeakMap(), cloak = new WeakMap(), stun = new WeakMap(), anchor = new WeakMap();
  const lastRequest = new WeakMap();
  let event = sectorEvent(room.state.simulationMs,fields), nextDrop = 0;
  const tell = (client,text) => client.send("flight:notice",text);
  const sync = client => client.send("frontier:state", {
    event, remaining:Math.max(0,(cooldown.get(client.auth.characterId) ?? 0)-performance.now()),
    duration:event.endsAt-room.state.simulationMs,
  });
  function activate(client, targetId) {
    const now = performance.now(), id = client.sessionId;
    if ((lastRequest.get(client) ?? 0) > now) return;
    lastRequest.set(client,now+300);
    const actor = client.auth.characterId;
    const ship = room.state.players.get(id), key = loadouts.get(actor)?.module;
    if (!ship?.online || !ship.hp || ship.landing || !Object.hasOwn(ACTIVE_MODULES,key)) return;
    if (key === "mineLayer" && mines.has(id)) return tell(client,"Предыдущая мина ещё активна.");
    if (cooldown.get(actor) > now) return sync(client);
    const [name,seconds] = ACTIVE_MODULES[key];
    if (key === "afterburner") boost.set(ship,now+4000);
    if (key === "shieldSurge") {
      if (ship.maxShield <= ship.shield) return tell(client,"Установите щит или дождитесь повреждения.");
      ship.shield = Math.min(ship.maxShield,ship.shield+35);
    }
    if (key === "cloak") {
      ship.attackTarget = "";
      cloak.set(ship,now+6000);
    }
    if (key === "empPulse") {
      let count = 0;
      for (const alien of room.state.wildNoctils.values()) if (distance(ship,alien) <= 300) {
        const brain = room.noctilBrains.get(alien);
        brain.windup = 0;
        alien.charging = false;
        stun.set(alien,now+4000);
        count++;
      }
      if (!count) return tell(client,"В радиусе ЭМИ нет существ.");
    }
    if (key === "gravityWell") {
      const target = room.findAttackTarget(id,targetId);
      if (!target?.alien || distance(ship,target.ship)>360) return tell(client,"Выберите существо не дальше 360 ед.");
      anchor.set(target.ship,now+5000);
    }
    if (key === "decoy") {
      for (const [mid,{target}] of room.missileTargets) if (target.ship === ship) {
        room.state.missiles.delete(mid);
        room.missileTargets.delete(mid);
      }
      for (const [cid,charge] of room.slimeTargets) if (charge.targetId === id) {
        room.state.slimeCharges.delete(cid);
        room.slimeTargets.delete(cid);
      }
    }
    if (key === "mineLayer") {
      mines.set(id,{x:ship.x,y:ship.y,armed:now+1000,expires:now+30000});
      client.send("frontier:mine",{x:ship.x,y:ship.y});
    }
    if (key === "blink") {
      if (ship.frozenUntil) return tell(client,"Прыжок заблокирован заморозкой.");
      const dx = Math.sin(ship.heading), dy = -Math.cos(ship.heading);
      const obstacles = [...stars,...gates,...room.asteroidGrid.nearby(ship,230)];
      for (let step=10; step<=200; step+=10) {
        const p = {x:ship.x+dx*step,y:ship.y+dy*step};
        if (Math.min(p.x,p.y,WORLD_SIZE-p.x,WORLD_SIZE-p.y)<20 ||
            obstacles.some(o => distance(p,o) < (o.heatRadius ?? o.radius ?? 200)+24))
          return tell(client,"На пути препятствие. Измените курс.");
      }
      ship.x += dx*200;
      ship.y += dy*200;
      room.destinations.delete(id);
      client.send("flight:route",[]);
    }
    cooldown.set(actor,now+seconds*1000);
    sync(client);
    tell(client,"Активирован модуль «"+name+"»");
  }
  room.onMessage("frontier:get",sync);
  room.onMessage("module:activate",activate);

  function tick(now) {
    const ms = room.state.simulationMs;
    if (ms >= event.endsAt) {
      event = sectorEvent(ms,fields);
      for (const client of room.clients) sync(client);
    }
    if (event.type === "wreck" && now >= nextDrop) {
      nextDrop = now+45000;
      const field = fields.find(f => f.id === event.sector);
      for (const [i,item] of ["alloy","cobaltOre","iridiumOre"].entries())
        room.spawnSpaceLoot(field.x+80*(i-1),field.y,item,now);
    }
    for (const [id,burn] of burns) {
      const ship = room.state.players.get(id);
      if (!ship?.hp || ship.landing || !ship.online) burns.delete(id);
      else if (now >= burn.next) {
        room.hitPilot(ship,id,1,false,now);
        burn.next = now+1000;
        if (!--burn.left) burns.delete(id);
      }
    }
    for (const [id,mine] of mines) {
      const owner = room.state.players.get(id);
      if (!owner?.online || !owner.hp || owner.landing || now>=mine.expires || distance(owner,mine)>1500) {
        mines.delete(id);
        room.clients.getById(id)?.send("frontier:mine",false);
        continue;
      }
      if (now<mine.armed) continue;
      for (const [wildId,ship] of room.state.wildNoctils) if (distance(ship,mine)<120) {
        if (mines.delete(id)) room.clients.getById(id)?.send("frontier:mine",false);
        room.damageShip({ship,wildId,alien:true,effectId:"npc:noctil:"+wildId},32,now,id);
      }
    }
  }
  room.clock.setInterval(() => {
    for (const [id,expires] of cooldown) if (expires<=performance.now()) cooldown.delete(id);
  },60000);
  return {
    tick,
    active: (type,sector) => event.type === type && event.sector === sector,
    boosted: (ship,now) => boost.get(ship)>now,
    hidden(ship,now) {
      if (ship.attackTarget) cloak.delete(ship);
      return cloak.get(ship)>now;
    },
    advance(alien,brain,now,pilots,seconds) {
      if (stun.get(alien)>now || phased(alien.kind,room.state.simulationMs)) return;
      if (VARIANTS[alien.kind]?.species === "ferrite" && alien.hp<alien.maxHp && now>=(brain.healAt ?? 0)) {
        alien.hp++;
        brain.healAt = now+1000;
      }
      if (!(anchor.get(alien)>now)) return advanceNoctil(alien,brain,pilots,room.asteroidGrid,seconds);
      const {x,y} = alien;
      const target = advanceNoctil(alien,brain,pilots,room.asteroidGrid,seconds);
      alien.x = x;
      alien.y = y;
      return target;
    },
    impact(alien,ship,id,now) {
      const species = VARIANTS[alien?.kind]?.species;
      if (species === "ignid") burns.set(id,{left:3,next:now+1000});
      if (species === "devourer" && alien.hp) {
        const energy = Math.min(5,Math.floor(ship.shield));
        ship.shield -= energy;
        alien.hp = Math.min(alien.maxHp,alien.hp+energy);
      }
    },
    loot(ship,now,sector) {
      const variant = VARIANTS[ship.kind];
      if (variant) {
        room.spawnSpaceLoot(ship.x,ship.y,variant.item,now);
        if (variant.elite) room.spawnSpaceLoot(ship.x+32,ship.y,variant.item,now);
      }
      if (ship.kind === CRYONITE || ship.kind === FROST_HEART)
        room.spawnSpaceLoot(ship.x,ship.y+36,"frostShard",now);
      if (variant?.boss || ship.kind === FROST_HEART || ship.kind === NOCTIL_MATRIARCH)
        room.spawnSpaceLoot(ship.x,ship.y-40,"sovereignCore",now);
      if (event.type === "hunt" && event.sector === sector) room.spawnSpaceLoot(ship.x,ship.y+70,"alloy",now);
    },
  };
}
