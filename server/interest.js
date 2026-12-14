import { StateView } from "@colyseus/schema";
import { jumpGates, WORLD_SIZE } from "../shared/world.js";

const gates = jumpGates(WORLD_SIZE);
const portals = gates.map(gate => ({ gate, exit: gates.find(other => other.id === gate.exitId) }));
const previewRange = 1050;

// Covers local planets and gates. Hysteresis prevents
// repeated deletes and full snapshots for objects crossing the outer edge.
const RANGE = 14_000;
const COLLECTIONS = ["players", "meteorites", "wildNoctils", "missiles", "slimeCharges", "spaceLoot"];

function within(a, b, radius) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy <= radius * radius;
}

// Build once per patch, even when many clients share a sector.
const CELL = RANGE + 1500;
const cellKey = (x, y) => x * 100 + y;
export function contactIndex(state) {
  const cells = new Map();
  const live = new Set();
  for (const key of COLLECTIONS) {
    for (const entity of state[key].values()) {
      const cell = cellKey(Math.floor(entity.x / CELL), Math.floor(entity.y / CELL));
      let bucket = cells.get(cell);
      if (!bucket) cells.set(cell, bucket = []);
      bucket.push(entity);
      live.add(entity);
    }
  }
  return { cells, live };
}

function gather(index, center, contacts, next, range) {
  const cx = Math.floor(center.x / CELL);
  const cy = Math.floor(center.y / CELL);
  for (let x = cx - 1; x <= cx + 1; x++) {
    for (let y = cy - 1; y <= cy + 1; y++) {
      const bucket = index.cells.get(cellKey(x, y));
      if (!bucket) continue;
      for (const entity of bucket) {
        const radius = range === RANGE && contacts.has(entity) ? CELL : range;
        if (within(center, entity, radius)) next.add(entity);
      }
    }
  }
}

function visibleEffect(pilot, effect) {
  return within(pilot, effect, CELL) || (pilot.landing !== "landed" && portals.some(({ gate, exit }) =>
    within(pilot, gate, 4000) && within(exit, effect, previewRange)));
}

export function updateView(room, client, index = contactIndex(room.state)) {
  const pilot = room.state.players.get(client.sessionId);
  if (!pilot) return;
  // Colyseus may copy the previous view onto a new client during reconnection.
  // Rebuild it for the initial full snapshot of that connection.
  if (!client.contacts) {
    client.view = new StateView();
    client.contacts = new Set();
    client.pendingContacts = new Set();
  }
  const { contacts, pendingContacts: next } = client;
  next.clear();
  gather(index, pilot, contacts, next, RANGE);
  // A gate previews a small live area at the other end of the jump.
  if (pilot.landing !== "landed") {
    for (const { gate, exit } of portals) {
      if (within(pilot, gate, 4000)) gather(index, exit, contacts, next, previewRange);
    }
  }
  for (const id of room.parties.teammates(client.sessionId)) {
    const member = room.state.players.get(id);
    if (member) next.add(member);
  }
  for (const entity of next) if (!contacts.has(entity)) client.view.add(entity);
  // Colyseus sends deletions from the underlying schema map itself.
  for (const entity of contacts) {
    if (!next.has(entity) && index.live.has(entity)) client.view.remove(entity);
  }
  client.contacts = next;
  client.pendingContacts = contacts;
}

export function sendNearby(room, type, data) {
  for (const client of room.clients) {
    const pilot = room.state.players.get(client.sessionId);
    if (!pilot) continue;
    if (Array.isArray(data)) {
      const effects = data.filter(effect => visibleEffect(pilot, effect));
      if (effects.length) client.send(type, effects);
    } else if (visibleEffect(pilot, data)) client.send(type, data);
  }
}
