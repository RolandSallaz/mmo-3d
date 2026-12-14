import { COURIER_HULL, SCOUT_HP } from "../shared/inventory.js";
import { DELIVERY_PORTS, deliveryTerms } from "../shared/delivery-contracts.js";
import { engineModel } from "../shared/equipment.js";
import { getShipSpeed } from "../shared/flight.js";
import { ORE_VALUES, ORE_PRODUCTION as PORTS, ORE_STOCK_LIMIT as STOCK_LIMIT, oreOrderTotal, oreQuote } from "../shared/ore-market.js";

const CAPACITY = 8;
const ECONOMY_INTERVAL = 15_000;
const SERVICE_MS = 3_000;
const ROUTE_RETRY_MS = 5_000;
const ROUTE_REFRESH_MS = 120_000;
const tradingPorts = Object.keys(PORTS);
const overseasPorts = (origin) => tradingPorts.filter((port) => DELIVERY_PORTS[origin].system !== DELIVERY_PORTS[port].system);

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
    const names = ["Вега", "Тихо", "Мира", "Рей", "Сона", "Касс", "Лира", "Орби", "Нова"];
    names.forEach((nickname, index) => {
      const port = tradingPorts[index % tradingPorts.length];
      const id = `npc:trader:${index}`;
      const ship = createShip({
        ...dockPosition(port), nickname: `${nickname} · торговец`, model: COURIER_HULL,
        heading: 0, hp: SCOUT_HP, maxHp: SCOUT_HP, shield: 0, maxShield: 0, engineModel: "engine80",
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

  chooseDeal(pilot) {
    const { ship } = pilot;
    const speed = getShipSpeed(ship.model, engineModel(ship.engineModel).speed);
    let best;
    for (const port of overseasPorts(pilot.port)) {
      const duration = 12 + deliveryTerms(pilot.port, port).distance / speed;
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
      }
      if (!ship.landing || ship.landing === "approach") {
        if (now >= pilot.retryAt) {
          const planned = room.beginDockApproach(id, ship, pilot.destination);
          pilot.retryAt = now + (planned ? ROUTE_REFRESH_MS : ROUTE_RETRY_MS);
        }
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
        let destination;
        let nearest = Infinity;
        for (const other of overseasPorts(port)) {
          if (this.market.get(`${other}:${cargo.item}`).stock >= STOCK_LIMIT) continue;
          const { distance } = deliveryTerms(port, other);
          if (distance >= nearest) continue;
          destination = other;
          nearest = distance;
        }
        if (destination) {
          this.depart(pilot, room, destination, now);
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
    const deal = this.chooseDeal(pilot);
    if (deal) {
      const { item, quantity } = deal;
      const source = this.market.get(`${port}:${item}`);
      pilot.credits -= deal.cost;
      source.bought += quantity;
      this.setStock(source, port, item, source.stock - quantity);
      pilot.cargo = { item, quantity };
    }
    const alternatives = overseasPorts(port);
    this.depart(pilot, room, deal?.port ?? alternatives[Math.floor(Math.random() * alternatives.length)], now);
  }

  depart(pilot, room, destination, now) {
    pilot.destination = destination;
    pilot.retryAt = now;
    room.launchShip(pilot.ship, now);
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

