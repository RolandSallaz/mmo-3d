// The simulation applies damage immediately. Only the personal HUD messages
// wait for the end of the tick. Retain the order and coordinates of each hit.
export function createDamageEvents() {
  const pending = new Map();

  function queue(client, hit) {
    if (!client) return;
    if (!client.auth?.damageBatches) {
      client.send("damage:number", hit);
      return;
    }
    const hits = pending.get(client);
    if (hits) hits.push(hit);
    else pending.set(client, [hit]);
  }

  function flush() {
    if (!pending.size) return;
    for (const [client, hits] of pending) client.send("damage:number", hits);
    pending.clear();
  }
  return { queue, flush };
}
