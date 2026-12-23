// Regenerate with node scripts/equipment-prices.js > EQUIPMENT.md
import { ITEMS } from "../shared/inventory.js";
import { RECIPES, MARKET_GOODS, productionCost } from "../shared/workshop.js";

const number = value => value.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
function stats(item) {
  if (item.slot === "weapon") {
    const damage = (item.salvo ?? 1) * item.damage;
    return `${damage} за ${item.salvo ? "залп" : "выстрел"} · ${number(1000 * damage / item.cooldown)} урона/с · дальность ${item.range} · цикл ${number(item.cooldown / 1000)} с`;
  }
  if (item.slot === "engine") return `+${item.speedBonus} ед/с · поворот ${number(item.turnSpeed)} рад/с`;
  if (item.slot === "shield") return `Щит на ${item.capacity} ед.`;
  return item.description;
}

console.log(`# Снаряжение и производство

Цены в кредитах без скидок. Сборка включает работу и материалы по базовым ценам, в том числе все промежуточные детали. Знак «—» в колонке NPC означает, что магазин этот предмет не продаёт. Для трофеев нет фиксированной цены, поэтому итоговая стоимость сборки зависит от рынка. Пилоты сами устанавливают цену лота.

Урон в секунду рассчитан для одной установки без бонусов корпуса при попадании всех выстрелов. Скорость поворота указана для основного двигателя.`);

for (const [slot, title] of Object.entries({ weapon:"Оружие", engine:"Двигатели", shield:"Щиты", module:"Модули" })) {
  console.log(`
## ${title}

| Модель | NPC | Сборка | Характеристики | Чертёж и плата за работу |
| --- | ---: | ---: | --- | --- |`);
  const ids = MARKET_GOODS.filter(id => ITEMS[id].slot === slot);
  ids.sort((a,b) => (productionCost(a) ?? Infinity) - (productionCost(b) ?? Infinity));
  for (const id of ids) {
    const item = ITEMS[id];
    const recipe = RECIPES[id];
    const materials = Object.entries(recipe.needs).map(([part, n]) => ITEMS[part].name + " × " + n);
    const requirement = item.minLevel ? ` (ур. ${item.minLevel})` : "";
    console.log(`| ${item.name}${requirement} | ${item.price ?? "—"} | ${productionCost(id) ?? "По рынку"} | ${stats(item)} | ${materials.join(", ")} + ${recipe.cost} кр. |`);
  }
}

console.log(`
Для «Призмы СФ‑9» нужно изучить три образца аномалий. При продаже снаряжения через заказы пилотов комиссия составляет 3% с округлением вниз до целого кредита.

Обновить таблицу после изменения баланса можно командой \`node scripts/equipment-prices.js > EQUIPMENT.md\`.`);
