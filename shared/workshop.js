import { MODULE_RECIPES } from "./frontier.js";
import { BUILDABLE_HULLS, COURIER_HULL, inventorySlots, ITEMS } from "./inventory.js";
import { ORE_VALUES } from "./ore-market.js";

export const RECIPES = {
  ...MODULE_RECIPES,
  starterLaser: { cost: 10, needs: { ironOre: 2, copperOre: 1 } },
  pulse: { cost: 75, needs: { alloy: 1, copperOre: 3, cobaltOre: 2 } },
  ion: { cost: 240, needs: { alloy: 1, cobaltOre: 4, iridiumOre: 5 } },
  missile3: { cost: 130, needs: { alloy: 1, copperOre: 6, cobaltOre: 3, iridiumOre: 2 } },
  missile4: { cost: 240, needs: { missile3: 1, cobaltOre: 4, iridiumOre: 3 } },
  missile: { cost: 380, needs: { missile4: 1, cobaltOre: 5, iridiumOre: 5 } },
  engine20: { cost: 10, needs: { ironOre: 1, copperOre: 1 } },
  engine40: { cost: 35, needs: { engine30: 1, copperOre: 2 } },
  engine50: { cost: 45, needs: { engine40: 1, cobaltOre: 2 } },
  engine70: { cost: 95, needs: { engine60: 1, cobaltOre: 3, iridiumOre: 1 } },
  engine80: { cost: 120, needs: { engine70: 1, cobaltOre: 4, iridiumOre: 2 } },
  engine: { cost: 150, needs: { engine80: 1, cobaltOre: 4, iridiumOre: 3 } },
  alloy: { cost: 5, needs: { ironOre: 2, cobaltOre: 1 } },
  engine30: { cost: 15, needs: { ironOre: 2, copperOre: 2 } },
  shield: { cost: 35, needs: { copperOre: 3, cobaltOre: 2, iridiumOre: 1 } },
  repairDroid: { cost: 20, needs: { ironOre: 3, copperOre: 2, cobaltOre: 2 } },
  engine60: { cost: 60, needs: { alloy: 1, copperOre: 4, iridiumOre: 3 } },
  engine100: { cost: 180, needs: { engine: 1, cobaltOre: 5, iridiumOre: 4 } },
  prism: { cost: 130, needs: { shield: 1, cobaltOre: 5, iridiumOre: 6 } },
  separator: { cost: 85, needs: { alloy: 1, ironOre: 6, copperOre: 4 } },
  capacitor: { cost: 110, needs: { alloy: 1, cobaltOre: 5, iridiumOre: 4 } },
  vega: { cost: 180, needs: { alloy: 1, ironOre: 6, copperOre: 4, cobaltOre: 3 } },
  falcon: { cost: 520, needs: { alloy: 1, copperOre: 14, cobaltOre: 12, iridiumOre: 10 } },
  atlasFreighter: { cost: 650, needs: { alloy: 1, ironOre: 24, copperOre: 16, iridiumOre: 12 } },
  scout: { cost: 450, needs: { alloy: 1, ironOre: 15, cobaltOre: 10, iridiumOre: 8 } },
};
export const SKILLS = {
  explorer: { name: "Исследователь", bonus: "+2 опыта за образец из аномалии" },
  defender: { name: "Защитник", bonus: "+20% к наградам Дозора за пиратов и Ноктилов" },
  engineer: { name: "Инженер", bonus: "−10% к плате за производство и ремонт" },
  merchant: { name: "Торговец", bonus: "−5% к ценам каталога" },
  courier: { name: "Курьер", bonus: "+5% к награде новых межсистемных контрактов" },
  miner: { name: "Шахтёр", bonus: "+10% к добыче руды при сборе в космосе" },
};
export const MAX_RANK = 3;
const thresholds = [10, 30, 65, 110, 170, 250, 350, 480, 640, 840, 1080, 1360, 1670, 2010, 2380, 2780, 3210, 3670];
export const INSURANCE_COST = 25;
export const INSURANCE_CAP = 250;

export function pilotProgress(inventory) {
  const xp = inventory?.pilotXp ?? 0;
  const spent = Object.values(inventory?.skills ?? {}).reduce((sum, rank) => sum + rank, 0);
  const earned = thresholds.filter((value) => xp >= value).length;
  return { xp, level: earned + 1, points: earned - spent, next: thresholds[earned] };
}

export function catalogPrice(inventory, item) {
  const price = Object.hasOwn(ITEMS, item) ? ITEMS[item].price : undefined;
  if (price !== undefined) return Math.ceil(price * (100 - 5 * (inventory?.skills?.merchant ?? 0)) / 100);
}

export function catalogLevelRequirement(inventory, item) {
  const minimum = ITEMS[item]?.minLevel;
  if (minimum && pilotProgress(inventory).level < minimum) return `Доступно с ${minimum}-го уровня пилота`;
}

export function oreCompensation(ship) {
  let total = 0;
  for (const [item, price] of Object.entries(ORE_VALUES)) {
    const units = ship.cargo.filter((id) => id === item).length + (ship.cargoExtras?.[item] ?? 0);
    total += units * price;
  }
  return Math.min(INSURANCE_CAP, Math.floor(total / 2));
}

export const MULTI_BRANCH_LEVEL = 10;

export function shipProgress(inventory) {
  const models = new Set(inventory?.ownedShips.map(ship => ship.model));
  const branches = [...models].filter(model => BUILDABLE_HULLS[model]?.branch);
  return {
    courier: models.has(COURIER_HULL),
    vega: models.has("vega"),
    branches,
    multi: pilotProgress(inventory).level >= MULTI_BRANCH_LEVEL,
  };
}

function hullRequirement(inventory, item) {
  if (inventory.ownedShips.some(ship => ship.model === item)) return "Уже в ангаре";
  const { courier, vega, branches, multi } = shipProgress(inventory);
  if (item === "vega") return courier ? undefined : "Получите «Стриж»";
  // Keep previously built ships usable and count them as the pilot's first branch.
  if (!vega && !branches.length) return "Постройте «Вегу»";
  if (branches.length && !multi) return `С уровня ${MULTI_BRANCH_LEVEL}`;
}

export function recipeQuote(inventory, item) {
  if (!Object.hasOwn(RECIPES, item)) return;
  const recipe = RECIPES[item];
  const total = Math.ceil(recipe.cost * (100 - 10 * (inventory?.skills?.engineer ?? 0)) / 100);
  const ingredients = Object.entries(recipe.needs).map(([id, needed]) => {
    const slots = inventory?.cargo.filter((entry, i) => entry === id && !inventory.wear?.[i]).length ?? 0;
    const extras = inventory?.cargoExtras?.[id] ?? 0;
    return { id, needed, owned: slots + extras, slotsUsed: Math.max(0, needed - extras) };
  });
  const hull = Object.hasOwn(BUILDABLE_HULLS, item);
  let reason = inventory && hull ? hullRequirement(inventory, item) : undefined;
  if (!inventory) reason = "Загружаем трюм…";
  else if (catalogLevelRequirement(inventory, item)) reason = catalogLevelRequirement(inventory, item);
  else if (item === "prism" && (inventory.samples ?? 0) < 3) reason = "Изучите 3 образца аномалий";
  else if (reason) return { total, ingredients, reason };
  else if (ingredients.some(({ owned, needed }) => owned < needed)) reason = "Не хватает материалов";
  else if (inventory.credits < total) reason = "Недостаточно кредитов";
  else if (!hull && !inventory.cargo.includes(null) && !ingredients.some(({ slotsUsed }) => slotsUsed)) {
    reason = "Освободите ячейку в трюме";
  }
  return { total, ingredients, reason };
}

// Reference value only. Pilots choose their own prices, NPC purchases use catalogPrice.
export const MARKET_GOODS = [...Object.keys(ORE_VALUES),
  ...Object.keys(RECIPES).filter(id => Object.hasOwn(ITEMS, id))];

export function productionCost(item, inventory) {
  if (Object.hasOwn(ORE_VALUES, item)) return ORE_VALUES[item];
  if (!Object.hasOwn(RECIPES, item)) return;
  const recipe = RECIPES[item];
  let cost = Math.ceil(recipe.cost * (100 - 10 * (inventory?.skills?.engineer ?? 0)) / 100);
  for (const [ingredient, count] of Object.entries(recipe.needs)) {
    const price = productionCost(ingredient, inventory);
    if (price === undefined) return; // Rare trophies have no guaranteed NPC price.
    cost += price * count;
  }
  return cost;
}

export function orderFee(item, total) {
  return Object.hasOwn(ORE_VALUES, item) ? 0 : Math.floor(total * .03);
}

// Wear is sparse and follows the position of each individual item.
export function repairRows(inventory) {
  if (!inventory) return [];
  const locations = new Map(inventorySlots(inventory).map(slot => [slot.id, slot.name]));
  return Object.entries(inventory.wear ?? {}).flatMap(([position, wear]) => {
    const item = locations.has(position) ? inventory.equipment[position] : inventory.cargo[position];
    if (!ITEMS[item]?.slot || !wear) return [];
    const base = productionCost(item) ?? ITEMS[item].price ?? (RECIPES[item]?.cost ?? 100) * 5;
    const rate = 100 - 10 * (inventory.skills?.engineer ?? 0);
    const price = ["starterLaser", "engine20"].includes(item) ? 0 : Math.ceil(base * wear * 30 * rate / 1_000_000);
    const location = locations.get(position) ?? "Трюм · ячейка " + (Number(position) + 1);
    return [{ position, item, location, wear, price }];
  }).sort((a, b) => b.wear - a.wear);
}
