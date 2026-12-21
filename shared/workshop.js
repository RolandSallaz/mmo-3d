import { MODULE_RECIPES } from "./frontier.js";
import { BUILDABLE_HULLS, COURIER_HULL, ITEMS } from "./inventory.js";
import { ORE_VALUES } from "./ore-market.js";

export const RECIPES = {
  ...MODULE_RECIPES,
  alloy: { cost: 5, needs: { ironOre: 2, cobaltOre: 1 } },
  engine30: { cost: 15, needs: { ironOre: 2, copperOre: 2 } },
  shield: { cost: 35, needs: { copperOre: 3, cobaltOre: 2, iridiumOre: 1 } },
  repairDroid: { cost: 20, needs: { ironOre: 3, copperOre: 2, cobaltOre: 2 } },
  engine60: { cost: 60, needs: { alloy: 1, copperOre: 4, iridiumOre: 3 } },
  engine100: { cost: 180, needs: { alloy: 1, cobaltOre: 8, iridiumOre: 8 } },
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
  engineer: { name: "Инженер", bonus: "−10% к плате за производство" },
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
    const slots = inventory?.cargo.filter((entry) => entry === id).length ?? 0;
    const extras = inventory?.cargoExtras?.[id] ?? 0;
    return { id, needed, owned: slots + extras, slotsUsed: Math.max(0, needed - extras) };
  });
  const hull = Object.hasOwn(BUILDABLE_HULLS, item);
  let reason = inventory && hull ? hullRequirement(inventory, item) : undefined;
  if (!inventory) reason = "Загружаем трюм…";
  else if (item === "prism" && (inventory.samples ?? 0) < 3) reason = "Изучите 3 образца аномалий";
  else if (reason) return { total, ingredients, reason };
  else if (ingredients.some(({ owned, needed }) => owned < needed)) reason = "Не хватает материалов";
  else if (inventory.credits < total) reason = "Недостаточно кредитов";
  else if (!hull && !inventory.cargo.includes(null) && !ingredients.some(({ slotsUsed }) => slotsUsed)) {
    reason = "Освободите ячейку в трюме";
  }
  return { total, ingredients, reason };
}
