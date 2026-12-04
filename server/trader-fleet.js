import { COURIER_HULL, SCOUT_HP } from "../shared/inventory.js";

const GOODS = { ironOre: 22, copperOre: 34, cobaltOre: 48, iridiumOre: 66 };
const PORTS = {
  planet: { ironOre: -2, copperOre: 4, cobaltOre: -2, iridiumOre: -1 },
  arid: { ironOre: 5, copperOre: -2, cobaltOre: -2, iridiumOre: -2 },
  "freight-station": { ironOre: -2, copperOre: -2, cobaltOre: 5, iridiumOre: 3 },
};
const CAPACITY = 8;
const ECONOMY_INTERVAL = 15_000;
const SERVICE_MS = 3_000;

function quote(base, stock) {
  const price = Math.round(base * (1.55 - stock / 100));
  return { ask: price + 2, bid: price - 2 };
}

export class TraderFleet {
  pilots = new Map();
  nextEconomyAt = 0;

  constructor(state, createShip, createQuote, dockPosition, now) {
    this.market = state.tradeMarkets;
    for (const [port, production] of Object.entries(PORTS)) {
      for (const [item, rate] of Object.entries(production)) {
        const stock = rate > 0 ? 64 : 16;
        this.market.set(`${port}:${item}`, createQuote({
          stock, ...quote(GOODS[item], stock), bought: 0, sold: 0,
        }));
      }
    }
    const names = ["Вега", "Тихо", "Мира", "Рей", "Сона", "Касс"];
    const ports = Object.keys(PORTS);
    names.forEach((nickname, index) => {
      const port = ports[index % ports.length];
      const id = `npc:trader:${index}`;
      const ship = createShip({
        ...dockPosition(port), nickname: `${nickname} · торговец`, model: COURIER_HULL,
        heading: 0, hp: SCOUT_HP, maxHp: SCOUT_HP, shield: 0, maxShield: 0,
        online: true, landing: "landed", dockTarget: port,
      });
      state.players.set(id, ship);
      this.pilots.set(id, { ship, port, credits: 450, readyAt: now + 2500 + index * 1600 });
    });
    this.nextEconomyAt = now + ECONOMY_INTERVAL;
  }

  setStock(row, item, stock) {
    Object.assign(row, { stock, ...quote(GOODS[item], stock) });
  }

  chooseDeal(pilot, position) {
    const from = position(pilot.port);
    let best;
    for (const port of Object.keys(PORTS)) {
      if (port === pilot.port) continue;
      const to = position(port);
      const duration = 12 + Math.hypot(to.x - from.x, to.y - from.y) / 80;
      for (const item of Object.keys(GOODS)) {
        const source = this.market.get(`${pilot.port}:${item}`);
        const destination = this.market.get(`${port}:${item}`);
        const quantity = Math.min(CAPACITY, source.stock, 80 - destination.stock, Math.floor(pilot.credits / source.ask));
        const score = quantity * (destination.bid - source.ask) / duration;
        if (score > (best?.score ?? 0)) best = { port, item, quantity, score };
      }
    }
    return best;
  }

  update(now, room, seconds) {
    if (now >= this.nextEconomyAt) {
      this.nextEconomyAt = now + ECONOMY_INTERVAL;
      for (const [port, production] of Object.entries(PORTS)) {
        for (const [item, rate] of Object.entries(production)) {
          const row = this.market.get(`${port}:${item}`);
          this.setStock(row, item, Math.max(0, Math.min(80, row.stock + rate)));
        }
      }
    }
    for (const [id, pilot] of this.pilots) {
      const { ship } = pilot;
      if (!ship.hp) continue;
      if (ship.landing === "approach") {
        room.approachDock(id, ship, seconds, now);
        if (now >= pilot.retryAt && ship.landing === "approach") {
          room.beginDockApproach(id, ship, pilot.destination);
          pilot.retryAt = now + 120_000;
        }
      } else if (!ship.landing) {
        room.beginDockApproach(id, ship, pilot.destination);
        pilot.retryAt = now + 120_000;
      } else if (ship.landing === "landed") {
        Object.assign(ship, room.dockPosition(pilot.port));
        if (now >= pilot.readyAt) this.service(pilot, room, now);
      }
      if (ship.landing !== "landed" && ship.landing !== "landing") room.applySolarDamage(ship, id, now);
    }
  }

  service(pilot, room, now) {
    const { ship, cargo, port } = pilot;
    ship.hp = ship.maxHp;
    if (cargo) {
      const row = this.market.get(`${port}:${cargo.item}`);
      const quantity = Math.min(cargo.quantity, 80 - row.stock);
      pilot.credits += quantity * row.bid;
      row.sold += quantity;
      this.setStock(row, cargo.item, row.stock + quantity);
      cargo.quantity -= quantity;
      if (!cargo.quantity) pilot.cargo = undefined;
      pilot.readyAt = now + ECONOMY_INTERVAL;
      return;
    }
    const deal = this.chooseDeal(pilot, (target) => room.dockPosition(target));
    if (deal) {
      const { item, quantity } = deal;
      const source = this.market.get(`${port}:${item}`);
      pilot.credits -= quantity * source.ask;
      source.bought += quantity;
      this.setStock(source, item, source.stock - quantity);
      pilot.cargo = { item, quantity };
    }
    const alternatives = Object.keys(PORTS).filter((target) => target !== port);
    pilot.destination = deal?.port ?? alternatives[Math.floor(Math.random() * alternatives.length)];
    room.launchShip(ship, now);
  }

  dock(id, now) {
    const pilot = this.pilots.get(id);
    pilot.port = pilot.ship.dockTarget;
    pilot.readyAt = now + SERVICE_MS;
  }

  respawn(id, room, now) {
    const pilot = this.pilots.get(id);
    const { ship, port } = pilot;
    pilot.cargo = undefined;
    pilot.credits = Math.max(100, pilot.credits);
    Object.assign(ship, room.dockPosition(port), { hp: ship.maxHp, landing: "landed", dockTarget: port });
    pilot.readyAt = now + SERVICE_MS;
  }
}

