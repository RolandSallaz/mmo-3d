import { COURIER_HULL, SCOUT_HP } from "../shared/inventory.js";
import { ORE_VALUES, ORE_PRODUCTION as PORTS, ORE_STOCK_LIMIT as STOCK_LIMIT, oreOrderTotal, oreQuote } from "../shared/ore-market.js";

const CAPACITY = 8;
const ECONOMY_INTERVAL = 15_000;
const SERVICE_MS = 3_000;

export class TraderFleet {
  pilots = new Map();
  trading = new Set();
  nextEconomyAt = 0;

  constructor(state, createShip, createQuote, dockPosition, now) {
    this.market = state.tradeMarkets;
    for (const [port, production] of Object.entries(PORTS)) {
      for (const [item, rate] of Object.entries(production)) {
        const stock = rate > 0 ? 64 : 16;
        this.market.set(`${port}:${item}`, createQuote({
          stock, ...oreQuote(port, item, stock), bought: 0, sold: 0,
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

  setStock(row, port, item, stock) {
    Object.assign(row, { stock, ...oreQuote(port, item, stock) });
  }

  async trade(port, order, fill) {
    const { item, side, quantity } = order;
    const row = Object.hasOwn(ORE_VALUES, item) && this.market.get(`${port}:${item}`);
    if (!row) return "На этой базе нет биржи для выбранного ресурса.";
    if (this.trading.has(row)) return "По этому ресурсу уже проходит сделка. Попробуйте ещё раз.";
    const buying = side === "buy";
    if (quantity > (buying ? row.stock : STOCK_LIMIT - row.stock)) {
      return buying ? "На бирже недостаточно руды." : "Склад биржи не вместит столько руды.";
    }
    const total = oreOrderTotal(port, item, row.stock, side, quantity);
    if (order.total !== total) return "Цена изменилась. Проверьте новую котировку.";
    this.trading.add(row);
    try {
      const error = await fill(total);
      if (error) return error;
      this.setStock(row, port, item, row.stock + (buying ? -quantity : quantity));
    } finally {
      this.trading.delete(row);
    }
  }

  chooseDeal(pilot, position) {
    const from = position(pilot.port);
    let best;
    for (const port of Object.keys(PORTS)) {
      if (port === pilot.port) continue;
      const to = position(port);
      const duration = 12 + Math.hypot(to.x - from.x, to.y - from.y) / 80;
      for (const item of Object.keys(ORE_VALUES)) {
        const source = this.market.get(`${pilot.port}:${item}`);
        const destination = this.market.get(`${port}:${item}`);
        if (this.trading.has(source) || this.trading.has(destination)) continue;
        const limit = Math.min(CAPACITY, source.stock, STOCK_LIMIT - destination.stock);
        for (let quantity = 1; quantity <= limit; quantity++) {
          const cost = oreOrderTotal(pilot.port, item, source.stock, "buy", quantity);
          if (cost > pilot.credits) break;
          const revenue = oreOrderTotal(port, item, destination.stock, "sell", quantity);
          const score = (revenue - cost) / duration;
          if (score > (best?.score ?? 0)) best = { port, item, quantity, score, cost };
        }
      }
    }
    return best;
  }

  update(now, room, seconds, previousPositions) {
    if (now >= this.nextEconomyAt) {
      this.nextEconomyAt = now + ECONOMY_INTERVAL;
      for (const [port, production] of Object.entries(PORTS)) {
        for (const [item, rate] of Object.entries(production)) {
          const row = this.market.get(`${port}:${item}`);
          if (!this.trading.has(row)) this.setStock(row, port, item, Math.max(0, Math.min(STOCK_LIMIT, row.stock + rate)));
        }
      }
    }
    for (const [id, pilot] of this.pilots) {
      const { ship } = pilot;
      if (!ship.hp) continue;
      if (ship.landing === "approach") {
        room.approachDock(id, ship, seconds, now, previousPositions);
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
      if (this.trading.has(row)) return;
      const quantity = Math.min(cargo.quantity, STOCK_LIMIT - row.stock);
      if (!quantity) {
        const from = room.dockPosition(port);
        let destination;
        let nearest = Infinity;
        for (const other of Object.keys(PORTS)) {
          if (other === port || this.market.get(`${other}:${cargo.item}`).stock >= STOCK_LIMIT) continue;
          const to = room.dockPosition(other);
          const distance = Math.hypot(to.x - from.x, to.y - from.y);
          if (distance >= nearest) continue;
          destination = other;
          nearest = distance;
        }
        if (destination) {
          pilot.destination = destination;
          room.launchShip(ship, now);
        } else {
          pilot.readyAt = now + ECONOMY_INTERVAL;
        }
        return;
      }
      pilot.credits += oreOrderTotal(port, cargo.item, row.stock, "sell", quantity);
      row.sold += quantity;
      this.setStock(row, port, cargo.item, row.stock + quantity);
      cargo.quantity -= quantity;
      if (!cargo.quantity) pilot.cargo = undefined;
      pilot.readyAt = now + ECONOMY_INTERVAL;
      return;
    }
    const deal = this.chooseDeal(pilot, (target) => room.dockPosition(target));
    if (deal) {
      const { item, quantity } = deal;
      const source = this.market.get(`${port}:${item}`);
      pilot.credits -= deal.cost;
      source.bought += quantity;
      this.setStock(source, port, item, source.stock - quantity);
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

