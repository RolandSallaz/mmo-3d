export const ORE_VALUES = { ironOre: 10, copperOre: 25, cobaltOre: 60, iridiumOre: 150 };
export const ORE_PRODUCTION = {
  planet: { ironOre: -2, copperOre: 4, cobaltOre: -2, iridiumOre: -1 },
  arid: { ironOre: 5, copperOre: -2, cobaltOre: -2, iridiumOre: -2 },
  "freight-station": { ironOre: -2, copperOre: -2, cobaltOre: 5, iridiumOre: -1 },
  "planet:nival:0": { ironOre: -2, copperOre: -2, cobaltOre: 4, iridiumOre: -1 },
  "planet:nival:1": { ironOre: 4, copperOre: -2, cobaltOre: 2, iridiumOre: -3 },
  "planet:saffron:0": { ironOre: -3, copperOre: 5, cobaltOre: -2, iridiumOre: -2 },
  "station:nival": { ironOre: -2, copperOre: 5, cobaltOre: -2, iridiumOre: 1 },
  "station:saffron": { ironOre: 5, copperOre: -2, cobaltOre: 3, iridiumOre: -2 },
  "planet:saffron:1": { ironOre: -1, copperOre: -2, cobaltOre: -3, iridiumOre: 2 },
};
export const ORE_STOCK_LIMIT = 80;

export function oreQuote(port, item, stock) {
  const localMarkup = ORE_PRODUCTION[port][item] > 0 ? -.06 : .06;
  const priceAt = (units) => {
    const scarcity = .18 * (.5 - units / ORE_STOCK_LIMIT);
    return Math.round(ORE_VALUES[item] * (1 + localMarkup + scarcity));
  };
  return { ask: priceAt(stock) + 1, bid: priceAt(stock + 1) };
}

export function oreOrderTotal(port, item, stock, side, quantity) {
  const buying = side === "buy";
  let total = 0;
  for (let unit = 0; unit < quantity; unit++) {
    // Compare both sides of a trade at the same stock level.
    const quote = oreQuote(port, item, buying ? stock - unit : stock + unit);
    total += buying ? quote.ask : quote.bid;
  }
  return total;
}

// Compare executable orders for the full batch, including price changes at both ports.
export function bestResale(quotes, port, item, quantity) {
  const origin = quotes.get(`${port}:${item}`);
  if (!origin || !Number.isInteger(quantity) || quantity <= 0 || origin.stock < quantity) return;
  const cost = oreOrderTotal(port, item, origin.stock, "buy", quantity);
  let best;
  for (const other of Object.keys(ORE_PRODUCTION)) {
    if (other === port) continue;
    const destination = quotes.get(`${other}:${item}`);
    if (!destination || destination.stock + quantity > ORE_STOCK_LIMIT) continue;
    const profit = oreOrderTotal(other, item, destination.stock, "sell", quantity) - cost;
    if (profit > (best?.profit ?? 0)) best = { port: other, profit };
  }
  return best;
}

// Bulk ore has a volume budget separate from the slots used by unique items.
const ORE_CAPACITY = { capsule: 20, courier: 50, vega: 100, falcon: 60, scout: 150, atlasFreighter: 500 };
export function oreCapacity(model) {
  return ORE_CAPACITY[model] ?? ORE_CAPACITY.scout;
}

export function oreVolume(inventory) {
  if (!inventory) return 0;
  return inventory.cargo.filter(item => Object.hasOwn(ORE_VALUES, item)).length +
    Object.keys(ORE_VALUES).reduce((sum, id) => sum + (inventory.cargoExtras?.[id] ?? 0), 0);
}

export function oreSpace(inventory) {
  return Math.max(0, oreCapacity(inventory.shipModel) - oreVolume(inventory));
}
