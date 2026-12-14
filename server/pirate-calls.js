import { canInterceptShip } from "./npc-flight.js";

const PRICE = 50;
const ANSWER_MS = 15_000;
const PASS_MS = 180_000;
const HOSTILE_MS = 60_000;

// One conversation per pilot, even when several ships are guarding the same port.
export class PirateCalls {
  active = new Map();
  sequence = 0;

  protected(room, ship, now) {
    const pilot = room.pilots?.get(ship);
    return pilot?.piratePassUntil > Date.now() && !(pilot.hostileUntil > now);
  }

  allowAttack(room, id, pirate, now, valid) {
    const ship = room.state.players.get(id);
    const pilot = room.pilots?.get(ship);
    if (!pilot) return true; // NPC traffic
    if (pilot.hostileUntil > now) return true;
    if (this.protected(room, ship, now) || this.active.has(id)) return false;
    const client = room.clients.getById(id);
    if (!client || !canInterceptShip(ship)) return false;
    const call = { id: ++this.sequence, pilot, ship, valid, expires: now + ANSWER_MS };
    this.active.set(id, call);
    client.send("pirate:call", { id: call.id, name: pirate.nickname, price: PRICE, duration: ANSWER_MS, passMinutes: PASS_MS / 60000 });
    return false;
  }

  close(room, id, text) {
    const call = this.active.get(id);
    if (!call) return;
    this.active.delete(id);
    room.clients.getById(id)?.send("pirate:end", { id: call.id, text });
  }

  provoke(room, id, now) {
    const pilot = room.pilots?.get(room.state.players.get(id));
    if (!pilot) return;
    const remaining = (pilot.piratePassUntil ?? 0) - Date.now();
    pilot.hostileUntil = now + Math.max(HOSTILE_MS, remaining);
    this.close(room, id, "Переговоры окончены. Пираты атакуют!");
  }

  update(room, now) {
    for (const [id, call] of this.active) {
      if (call.paying) continue;
      if (!call.valid() || room.state.players.get(id) !== call.ship) this.close(room, id, "Связь с пиратами прервана.");
      else if (now >= call.expires) this.provoke(room, id, now);
    }
  }

  async answer(room, client, message, transact) {
    const id = client.sessionId;
    const call = this.active.get(id);
    if (!call || call.id !== message?.id || call.paying || performance.now() >= call.expires) return;
    if (!call.valid()) return this.close(room, id, "Связь с пиратами прервана.");
    if (message.choice === "refuse") return this.provoke(room, id, performance.now());
    if (message.choice !== "pay") return;
    call.paying = true;
    let insufficient = false;
    try {
      const inventory = await transact(state => {
        if (this.active.get(id) !== call || !call.valid() || performance.now() >= call.expires) return false;
        if (state.piratePassUntil > Date.now()) return false;
        if (state.credits < PRICE) {
          insufficient = true;
          return false;
        }
        state.credits -= PRICE;
        state.piratePassUntil = Date.now() + PASS_MS;
        return true;
      });
      if (inventory.piratePassUntil > Date.now()) {
        call.pilot.piratePassUntil = inventory.piratePassUntil;
        if (this.active.get(id) === call) this.close(room, id, "Платёж принят. Три минуты свободного прохода.");
      } else if (insufficient) {
        client.send("pirate:error", { id: call.id, text: "Недостаточно кредитов." });
      }
      return inventory;
    } catch (error) {
      console.error("Pirate toll:", error.message);
      client.send("pirate:error", { id: call.id, text: "Платёж не прошёл. Попробуйте ещё раз." });
    } finally {
      call.paying = false;
    }
  }
}
