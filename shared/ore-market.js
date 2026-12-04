export const ORE_VALUES = { ironOre: 22, copperOre: 34, cobaltOre: 48, iridiumOre: 66 };
export const ORE_PRODUCTION = {
  planet: { ironOre: -2, copperOre: 4, cobaltOre: -2, iridiumOre: -1 },
  arid: { ironOre: 5, copperOre: -2, cobaltOre: -2, iridiumOre: -2 },
  "freight-station": { ironOre: -2, copperOre: -2, cobaltOre: 5, iridiumOre: 3 },
};
export const ORE_STOCK_LIMIT = 80;

export function oreQuote(port, item, stock) {
  const localMarkup = ORE_PRODUCTION[port][item] > 0 ? -.12 : .12;
  const priceAt = (units) => Math.round(ORE_VALUES[item] * (1.55 - units / 100 + localMarkup));
  return { ask: priceAt(stock) + 2, bid: priceAt(stock + 1) - 2 };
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
