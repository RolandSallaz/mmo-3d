import { BUILDABLE_HULLS, ITEMS } from "../shared/inventory.js";
import {
  INSURANCE_COST, INSURANCE_CAP, MAX_RANK, RECIPES, SKILLS, oreCompensation, pilotProgress, recipeQuote,
} from "../shared/workshop.js";
import { getShipSpeed } from "../shared/flight.js";
import { engineModel } from "../shared/equipment.js";
import "./workshop.css";

export function setupWorkshop(submit) {
  const panel = document.querySelector("#workshop");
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

  const skills = Object.entries(SKILLS).map(([id, { name, bonus }]) => {
    const { title, button } = card(document.querySelector("#pilot-skills"), name, bonus + " за ранг",
      "Повысить навык «" + name + "»", () => submit("train", id, 0, "Навык «" + name + "» повышен."));
    return { id, name, title, button };
  });
  const recipes = Object.keys(RECIPES).map((id) => {
    const hull = BUILDABLE_HULLS[id];
    const name = ITEMS[id]?.name ?? hull.name;
    const detail = ITEMS[id]?.description ?? `Корпус · ${hull.hp} HP · трюм ${hull.cargo} · ${getShipSpeed(id, engineModel().speed)} ед/с без двигателя.`;
    const action = hull ? "Построить" : "Создать";
    const { hint, button } = card(document.querySelector("#workshop-recipes"), name, detail,
      action + " · " + name, () => submit("craft", id, Number(button.dataset.cost), "Готово · " + name));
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
        button.textContent = `${reason ?? action} · ${total} кр.`;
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
