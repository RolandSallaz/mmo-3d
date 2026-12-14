export const ORE_VALUES = { ironOre: 12, copperOre: 17, cobaltOre: 22, iridiumOre: 30 };
export const ORE_PRODUCTION = {
  planet: { ironOre: -2, copperOre: 4, cobaltOre: -2, iridiumOre: -1 },
  arid: { ironOre: 5, copperOre: -2, cobaltOre: -2, iridiumOre: -2 },
  "freight-station": { ironOre: -2, copperOre: -2, cobaltOre: 5, iridiumOre: 3 },
  "planet:nival:0": { ironOre: -2, copperOre: -2, cobaltOre: 4, iridiumOre: -1 },
  "planet:nival:1": { ironOre: 4, copperOre: -2, cobaltOre: 2, iridiumOre: -3 },
  "planet:saffron:0": { ironOre: -3, copperOre: 5, cobaltOre: -2, iridiumOre: -2 },
  "station:nival": { ironOre: -2, copperOre: 5, cobaltOre: -2, iridiumOre: 3 },
  "station:saffron": { ironOre: 5, copperOre: -2, cobaltOre: 3, iridiumOre: -2 },
  "planet:saffron:1": { ironOre: -1, copperOre: -2, cobaltOre: -3, iridiumOre: 4 },
};
export const ORE_STOCK_LIMIT = 80;

export function oreQuote(port, item, stock) {
  const localMarkup = ORE_PRODUCTION[port][item] > 0 ? -.025 : .025;
  const priceAt = (units) => {
    const scarcity = .12 * (.5 - units / ORE_STOCK_LIMIT);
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
