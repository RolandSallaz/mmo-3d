import { StateView } from "@colyseus/schema";
import { jumpGates, WORLD_SIZE } from "../shared/world.js";

const gates = jumpGates(WORLD_SIZE);
const portals = gates.map(gate => ({ gate, exit: gates.find(other => other.id === gate.exitId) }));
const previewRange = 1050;

// Covers local planets and gates. Hysteresis prevents
// repeated deletes and full snapshots for objects crossing the outer edge.
const RANGE = 14_000;
const COLLECTIONS = ["players", "meteorites", "wildNoctils", "spaceLoot", "missiles", "slimeCharges"];

function within(a, b, radius) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy <= radius * radius;
}

// Build once per patch, even when many clients share a sector.
const CELL = RANGE + 1500;
const cellKey = (x, y) => x * 100 + y;
export function contactIndex(state, index = { cells: new Map(), live: new WeakMap(), epoch: 0 }) {
  // World coordinates bound the number of cells. Keep the buckets, release
  // their contents and mark live entities without retaining deleted objects.
  const { cells, live } = index;
  const epoch = ++index.epoch;
  for (const bucket of cells.values()) bucket.count = bucket.dockedCount = 0;
  for (const key of COLLECTIONS) {
    // Projectiles go at the end so a docked pilot can skip that suffix.
    const projectile = key === "missiles" || key === "slimeCharges";
    for (const entity of state[key].values()) {
      const cell = cellKey(Math.floor(entity.x / CELL), Math.floor(entity.y / CELL));
      let bucket = cells.get(cell);
      if (!bucket) cells.set(cell, bucket = { items: [], count: 0, dockedCount: 0 });
      bucket.items[bucket.count++] = entity;
      if (!projectile) bucket.dockedCount++;
      live.set(entity, epoch);
    }
  }
  for (const bucket of cells.values()) bucket.items.length = bucket.count;
  return index;
}

function include(client, entity) {
  if (!client.contacts.has(entity)) client.view.add(entity);
  client.contacts.set(entity, client.contactEpoch);
}

function gather(index, center, client, range) {
  const cx = Math.floor(center.x / CELL);
  const cy = Math.floor(center.y / CELL);
  for (let x = cx - 1; x <= cx + 1; x++) {
    for (let y = cy - 1; y <= cy + 1; y++) {
      const bucket = index.cells.get(cellKey(x, y));
      if (!bucket) continue;
      const count = center.landing === "landed" ? bucket.dockedCount : bucket.count;
      for (let i = 0; i < count; i++) {
        const entity = bucket.items[i];
        const radius = range === RANGE && client.contacts.has(entity) ? CELL : range;
        if (within(center, entity, radius)) include(client, entity);
      }
    }
  }
}

function visibleEffect(pilot, effect) {
  if (within(pilot, effect, CELL)) return true;
  for (const { gate, exit } of portals) {
    if (within(pilot, gate, 4000) && within(exit, effect, previewRange)) return true;
  }
  return false;
}

export function updateView(room, client, index = contactIndex(room.state)) {
  const pilot = room.state.players.get(client.sessionId);
  if (!pilot) return;
  // Colyseus may copy the previous view onto a new client during reconnection.
  // Rebuild it for the initial full snapshot of that connection.
  if (!client.contacts) {
    client.view = new StateView();
    client.contacts = new Map();
  }
  // Reuse the same entries across patches. A contact can be seen through
  // multiple gates and the party at once, but enters the view only once.
  client.contactEpoch = (client.contactEpoch ?? 0) + 1;
  gather(index, pilot, client, RANGE);
  // A gate previews a small live area at the other end of the jump.
  if (pilot.landing !== "landed") {
    for (const { gate, exit } of portals) {
      if (within(pilot, gate, 4000)) gather(index, exit, client, previewRange);
    }
  }
  for (const id of room.parties.teammates(client.sessionId)) {
    const member = room.state.players.get(id);
    if (member) include(client, member);
  }
  for (const entity of client.contacts.keys()) {
    if (client.contacts.get(entity) === client.contactEpoch) continue;
    client.contacts.delete(entity);
    // Colyseus sends deletions from the underlying schema map itself.
    if (index.live.get(entity) === index.epoch) client.view.remove(entity);
  }
}

export function sendNearby(room, type, data) {
  for (const client of room.clients) {
    const pilot = room.state.players.get(client.sessionId);
    if (!pilot || pilot.landing === "landed") continue;
    if (Array.isArray(data)) {
      let effects, exits;
      for (const effect of data) {
        if (!within(pilot, effect, CELL)) {
          // Resolve nearby gates at most once per recipient and volley.
          exits ??= portals.filter(({ gate }) => within(pilot, gate, 4000));
          if (!exits.length || !exits.some(({ exit }) => within(exit, effect, previewRange))) continue;
        }
        (effects ??= []).push(effect);
      }
      if (effects) client.send(type, effects);
    } else if (visibleEffect(pilot, data)) client.send(type, data);
  }
}

// Damage and cooldowns are resolved immediately in simulation order. Only
// the visual events wait for the last player/NPC shooter of this same tick.
export function flushLaserShots(room) {
  if (!room.laserShots.length) return;
  sendNearby(room, "laser:shots", room.laserShots);
  room.laserShots.length = 0;
}
