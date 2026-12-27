import { BUILDABLE_HULLS, inventorySlots } from "../shared/inventory.js";
import { ORE_VALUES, oreSpace } from "../shared/ore-market.js";
import {
  repairRows, INSURANCE_COST, MAX_RANK, SKILLS, pilotProgress, recipeQuote,
} from "../shared/workshop.js";

export function awardExperience(inventory, amount) {
  inventory.pilotXp = (inventory.pilotXp ?? 0) + amount;
}

export function recordOrePickup(inventory, item) {
  if (!Object.hasOwn(ORE_VALUES, item)) return;
  awardExperience(inventory, 2);
  const rank = (inventory.skills?.miner ?? 0) + (inventory.equipment?.module === "separator" && !(inventory.wear?.module >= 100) ? 2 : 0);
  if (!rank) return;
  // Accumulate tenths so small hauls earn the same bonus as large hauls.
  inventory.miningProgress = (inventory.miningProgress ?? 0) + rank;
  if (inventory.miningProgress >= 10 && oreSpace(inventory)) {
    inventory.miningProgress -= 10;
    inventory.cargoExtras ??= {};
    inventory.cargoExtras[item] = (inventory.cargoExtras[item] ?? 0) + 1;
  }
}

export function workshopOrder(inventory, { side, item, quantity, total }) {
  if (quantity !== 1 || typeof item !== "string") return "Проверьте заказ.";
  if (side === "repair") {
    const rows = repairRows(inventory).filter(row => item === "all" || item === row.position);
    if (!rows.length || total !== rows.reduce((sum, row) => sum + row.price, 0)) return "Обновите смету ремонта.";
    if (inventory.credits < total) return "Недостаточно кредитов.";
    inventory.credits -= total;
    for (const row of rows) delete inventory.wear[row.position];
    return;
  }
  if (side === "train") {
    if (!Object.hasOwn(SKILLS, item) || total !== 0) return "Неизвестный навык.";
    if (pilotProgress(inventory).points < 1) return "Нет свободных очков навыков.";
    const rank = inventory.skills?.[item] ?? 0;
    if (rank >= MAX_RANK) return "Достигнут максимальный ранг.";
    inventory.skills ??= {};
    inventory.skills[item] = rank + 1;
    return;
  }
  if (side === "insure") {
    if (item !== inventory.activeShipId || total !== INSURANCE_COST) return "Проверьте условия страхования.";
    if (inventory.orePolicies?.includes(item)) return "Руда уже застрахована.";
    if (inventory.credits < total) return "Недостаточно кредитов.";
    inventory.credits -= total;
    inventory.orePolicies ??= [];
    inventory.orePolicies.push(item);
    return;
  }
  const quote = side === "craft" && recipeQuote(inventory, item);
  if (!quote || quote.total !== total) return "Проверьте чертёж и цену.";
  if (quote.reason) return quote.reason;
  for (const { id, needed, slotsUsed } of quote.ingredients) {
    if (inventory.cargoExtras?.[id]) {
      inventory.cargoExtras[id] -= needed - slotsUsed;
      if (!inventory.cargoExtras[id]) delete inventory.cargoExtras[id];
    }
    for (let i = 0; i < slotsUsed; i++) {
      const slot = inventory.cargo.findIndex((entry, index) => entry === id && !inventory.wear?.[index]);
      inventory.cargo[slot] = null;
    }
  }
  inventory.credits -= total;
  if (Object.hasOwn(BUILDABLE_HULLS, item)) {
    const equipment = Object.fromEntries(inventorySlots({ shipModel: item }).map(({ id }) => [id, null]));
    inventory.ownedShips.push({ id: `built-${item}`, model: item, cargo: Array(BUILDABLE_HULLS[item].cargo).fill(null), equipment });
  } else {
    inventory.cargo[inventory.cargo.indexOf(null)] = item;
  }
  awardExperience(inventory, 5);
}
