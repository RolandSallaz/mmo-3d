import { JUMP_GATE_RADIUS, jumpGates, miningSystems, WORLD_SIZE } from "../shared/world.js";

const FIELDS = miningSystems(WORLD_SIZE);
const GATES = jumpGates(WORLD_SIZE);
const FIRST_SIGNAL_MS = 45_000;
const COOLDOWN_MS = 240_000;
const CHECK_MS = 5_000;
const DURATION_MS = 90_000;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function findSource(room, pilots, origin, random) {
  const phase = random() * Math.PI * 2;
  for (let attempt = 0; attempt < 12; attempt++) {
    const angle = phase + attempt * Math.PI / 6;
    const point = { x: origin.x + 450 * Math.cos(angle), y: origin.y + 450 * Math.sin(angle) };
    // Leave room for all three drops and the autopilot's clearance margin.
    if (room.asteroidGrid.nearby(point, 190).length) continue;
    if (GATES.some(gate => distance(point, gate) < JUMP_GATE_RADIUS + 180)) continue;
    if (pilots.some(({ ship }) => distance(point, ship) < 150)) continue;
    return point;
  }
}

export class MiningAnomalies {
  constructor(now, random = Math.random) {
    this.nextCheck = now + FIRST_SIGNAL_MS;
    this.random = random;
  }

  update(room, now) {
    if (now < this.nextCheck) return;
    this.nextCheck = now + CHECK_MS;
    // Use the room's sector buckets. NPCs and players in port cannot trigger a signal.
    const options = [];
    for (const field of FIELDS) {
      const pilots = room.fieldPilots.get(field.id);
      for (const { ship } of pilots) {
        if (!ship.landing && distance(ship, field) < field.radius + 900) options.push({ field, pilots, ship });
      }
    }
    if (!options.length) return;
    const { field, pilots, ship } = options[Math.floor(this.random() * options.length)];
    const source = findSource(room, pilots, ship, this.random);
    if (!source) return;
    this.nextCheck = now + COOLDOWN_MS;
    for (const [index, item] of ["iridiumOre", "iridiumOre", "cobaltOre"].entries()) {
      const angle = index * Math.PI * 2 / 3;
      room.spawnSpaceLoot(source.x + 40 * Math.cos(angle), source.y + 40 * Math.sin(angle), item, now, DURATION_MS);
    }
    for (const { id, ship } of pilots) {
      if (distance(ship, source) > 9000) continue;
      room.clients.getById(id)?.send("loot:notice",
        `Иридиевая аномалия · ${field.label} · ромб на карте · ${DURATION_MS / 1000} с`);
    }
  }
}
