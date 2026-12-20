// Bind returning ships before assigning new arrivals. An empty slot keeps
// its hull until reused, so crossing a camera edge doesn't rebuild the fleet.
export function createFleetSlots(create) {
  const slots = [];
  const spare = [];
  // Reserved slots stay out of the per-frame walks until first use.
  function reserve(count, prepare) {
    const goal = Math.min(count, 80);
    for (let i = 0; i < 4 && slots.length + spare.length < goal; i++) {
      const slot = create();
      prepare?.(slot);
      spare.push(slot);
    }
    return slots.length + spare.length < goal;
  }
  const owners = new Map();
  const arrivals = [];

  function assign(entries) {
    for (const slot of slots) slot.entry = undefined;
    for (const entry of entries) {
      const key = entry.sprite.id ?? entry.sprite;
      const slot = owners.get(key);
      if (slot) slot.entry = entry;
      else arrivals.push(entry);
    }
    let cursor = 0;
    for (const entry of arrivals) {
      while (slots[cursor]?.entry) cursor++;
      let slot = slots[cursor];
      if (slot) owners.delete(slot.key);
      else {
        slot = spare.pop() ?? create();
        slots.push(slot);
      }
      slot.key = entry.sprite.id ?? entry.sprite;
      slot.entry = entry;
      owners.set(slot.key, slot);
      cursor++;
    }
    arrivals.length = 0;
    return slots;
  }
  return { slots, assign, reserve };
}
