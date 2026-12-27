import { oreCapacity } from "../shared/ore-market.js";
import { RARITIES } from "../shared/frontier.js";
import { BUILDABLE_HULLS, ITEMS } from "../shared/inventory.js";
import {
  repairRows, INSURANCE_COST, INSURANCE_CAP, MAX_RANK, MULTI_BRANCH_LEVEL, shipProgress, RECIPES, SKILLS, oreCompensation, pilotProgress, recipeQuote,
} from "../shared/workshop.js";
import { getShipSpeed } from "../shared/flight.js";
import { engineModel } from "../shared/equipment.js";
import { itemIcon } from "./inventory.js";
import { shipProfile } from "./ship-profile.js";
import "./workshop.css";

export function setupWorkshop(submit) {
  const panel = document.querySelector("#workshop");
  const sections = panel.querySelectorAll(".workshop-nav button");
  for (const button of sections) {
    button.addEventListener("click", () => {
      for (const tab of sections) {
        tab.setAttribute("aria-pressed", String(tab === button));
        document.getElementById(tab.getAttribute("aria-controls")).hidden = tab !== button;
      }
    });
  }
  const progress = document.querySelector("#pilot-progress");
  const status = document.querySelector("#workshop-status");
  const policy = document.querySelector("#ore-policy");
  const insure = document.querySelector("#insure-ore");
  let shipId;
  insure.addEventListener("click", () => submit("insure", shipId, INSURANCE_COST, "Руда застрахована."));

  function card(list, name, description, label, action) {
    const row = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = name;
    const detail = document.createElement("span");
    detail.textContent = description;
    const hint = document.createElement("span");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "console-action";
    button.setAttribute("aria-label", label);
    button.addEventListener("click", action);
    row.append(title, detail, hint, button);
    list.append(row);
    return { title, hint, button };
  }

  const repairAll = panel.querySelector("#repair-all");
  const list = panel.querySelector("#repair-list");
  function showRepairs(inventory, blocked) {
    const rows = repairRows(inventory);
    const total = rows.reduce((sum, row) => sum + row.price, 0);
    const cost = price => price ? price + " кр." : "бесплатно";
    repairAll.hidden = rows.length < 2;
    repairAll.textContent = "Починить всё · " + cost(total);
    repairAll.disabled = blocked || total > inventory?.credits;
    repairAll.onclick = () => submit("repair", "all", total, "Всё оборудование восстановлено.");
    panel.querySelector("#repair-note").textContent = !rows.length
      ? "На борту нет повреждённого оборудования."
      : total > inventory.credits ? "Для полного ремонта не хватает " + (total - inventory.credits) + " кр." : "";
    list.replaceChildren();
    for (const { position, item, location, wear, price } of rows) {
      const name = ITEMS[item].name;
      const { hint, button } = card(list, name, location, "Починить · " + name + " · " + cost(price),
        () => submit("repair", position, price, "Восстановлено · " + name));
      hint.parentElement.prepend(itemIcon(item));
      hint.textContent = wear === 100 ? "Отключено" : (100 - wear) + "%";
      const amount = document.createElement("b");
      amount.textContent = cost(price);
      hint.after(amount);
      hint.style.setProperty("--condition", 100 - wear + "%");
      hint.dataset.level = wear >= 80 ? "low" : wear >= 50 ? "mid" : "high";
      button.textContent = "Починить";
      button.disabled = blocked || price > inventory.credits;
    }
  }

  const skills = Object.entries(SKILLS).map(([id, { name, bonus }]) => {
    const { title, button } = card(document.querySelector("#pilot-skills"), name, bonus + " за ранг",
      "Повысить навык «" + name + "»", () => submit("train", id, 0, "Навык «" + name + "» повышен."));
    return { id, name, title, button };
  });
  const descriptions = {
    vega: "Три оружейных слота и доступ к специализациям.",
    atlasFreighter: "Самый вместительный трюм и прочный корпус.",
    falcon: `Перезарядка лазеров на ${BUILDABLE_HULLS.falcon.laserCooldownReduction}% короче.`,
    scout: "Скорость для разведки и запас места для грузов.",
  };
  const recipes = Object.keys(RECIPES).map((id) => {
    const hull = BUILDABLE_HULLS[id];
    const name = ITEMS[id]?.name ?? hull.name;
    const detail = ITEMS[id]?.description ?? `${hull.hp} HP · трюм ${hull.cargo} · руда ${oreCapacity(id)} м³ · ${getShipSpeed(id, engineModel().speed)} ед/с`;
    const action = hull ? "Построить" : "Создать";
    const list = hull ? hull.branch ? "#ship-branches" : "#vega-recipe" : "#workshop-recipes";
    const { title, hint, button } = card(document.querySelector(list), name, detail,
      action + " · " + name, () => submit("craft", id, Number(button.dataset.cost), "Готово · " + name));
    if (!hull) title.before(itemIcon(id));
    const rarity = RARITIES[ITEMS[id]?.rarity];
    if (rarity) {
      title.style.color = rarity[1];
      title.textContent += " · " + rarity[0];
    }
    if (hull) {
      const image = document.createElement("img");
      image.src = shipProfile(id);
      image.alt = "";
      const category = document.createElement("b");
      category.textContent = hull.branch ?? "После «Стрижа»";
      const benefit = document.createElement("span");
      benefit.textContent = descriptions[id];
      title.before(category, image);
      hint.before(benefit);
      hint.className = "ship-materials";
    }
    return { id, hint, button, action };
  });

  return {
    show(visible) {
      panel.hidden = !visible;
    },
    feedback(message) {
      status.textContent = message;
    },
    update(inventory, blocked) {
      if (panel.hidden) return;
      showRepairs(inventory, blocked);
      const { courier, vega, branches, multi } = shipProgress(inventory);
      panel.querySelector("#ship-path").textContent = vega
        ? "«Вега М‑3» в ангаре. Для постройки можно использовать трюм любого корабля."
        : courier ? "Постройте «Вегу» из материалов в активном трюме. «Стриж» останется в ангаре."
        : "Выполните задание «Испытание для „Стрижа“», чтобы открыть чертёж «Веги».";
      const chosen = branches.map(id => BUILDABLE_HULLS[id].branch).join(" · ");
      const access = multi ? "Можно строить корабли всех трёх веток." : `Другие ветки откроются на ${MULTI_BRANCH_LEVEL}-м уровне пилота.`;
      panel.querySelector("#branch-status").textContent = branches.length
        ? `Освоено: ${chosen}. ${access}`
        : `После «Веги» постройте корабль выбранной ветки. ${access}`;
      const { xp, level, points, next } = pilotProgress(inventory);
      progress.textContent = `Пилот · ур. ${level} · опыт ${xp}${next ? " / " + next : ""} · очки навыков ${points}`;
      const { patrol = 0, merchants = 0 } = inventory?.standing ?? {};
      panel.querySelector("#pilot-standing").textContent =
        `Репутация · Дозор ${patrol} · Торговцы ${merchants}. Образцы аномалий · ${inventory?.samples ?? 0}. Соберите 3 образца для изучения щита «Призма».`;
      for (const { id, name, title, button } of skills) {
        const rank = inventory?.skills?.[id] ?? 0;
        title.textContent = `${name} · ${rank} / ${MAX_RANK}`;
        button.disabled = blocked || rank >= MAX_RANK || !points;
        button.textContent = rank >= MAX_RANK ? "Высший ранг" : "Повысить · 1 очко";
      }
      for (const { id, hint, button, action } of recipes) {
        const { total, ingredients, reason } = recipeQuote(inventory, id);
        hint.replaceChildren(...ingredients.map(({ id, owned, needed }) => {
          const line = document.createElement("span");
          line.textContent = `${ITEMS[id].name} · ${owned}/${needed}`;
          line.toggleAttribute("data-ready", owned >= needed);
          return line;
        }));
        button.disabled = blocked || Boolean(reason);
        const owned = inventory?.ownedShips.some(ship => ship.model === id);
        const firstChoice = BUILDABLE_HULLS[id]?.branch && !branches.length && !multi;
        button.textContent = owned ? "В ангаре" : `${reason ?? (firstChoice ? "Выбрать и построить" : action)} · ${total} кр.`;
        if (BUILDABLE_HULLS[id]) button.closest("li").toggleAttribute("data-owned", owned);
        button.dataset.cost = total;
      }
      shipId = inventory?.activeShipId;
      const insured = inventory?.orePolicies?.includes(shipId);
      policy.textContent = `На активном корабле при первой потере руды возмещается 50% её базовой стоимости, до ${INSURANCE_CAP} кр. Сейчас выплата составила бы ${inventory ? oreCompensation(inventory) : 0} кр.` +
        (inventory?.lastOrePayout ? ` Последняя выплата — ${inventory.lastOrePayout} кр.` : "");
      insure.disabled = blocked || insured || !inventory || inventory.credits < INSURANCE_COST;
      insure.textContent = insured ? "Руда застрахована" : `Застраховать · ${INSURANCE_COST} кр.`;
    },
  };
}
