import { ITEMS } from "../shared/inventory.js";
import { ENGINE_MODELS } from "../shared/equipment.js";
import { itemIcon } from "./inventory.js";

const CATALOG = ["starterLaser", "pulse", "ion", "missile", "shield", "scanner", ...Object.keys(ENGINE_MODELS)];

function itemDetail(item) {
  if (item.slot === "engine") return `+${item.speedBonus} ед/с · Двигатель`;
  if (item.slot === "weapon") return `${item.salvo ? `${item.salvo} × ` : ""}${item.damage} урона · ${item.range} ед.`;
  if (item.slot === "shield") return `${item.capacity} ед. щита`;
  return item.slot === "module" ? "Бортовой модуль" : "Материал";
}

export function setupPlanetMarket(requestInventory) {
  const trade = document.querySelector("#planet-trade");
  const quests = document.querySelector("#planet-quests");
  const questBoard = document.querySelector("#planet-quest-board");
  const buy = document.querySelector("#planet-buy");
  const sell = document.querySelector("#planet-sell");
  const panel = document.querySelector("#planet-market");
  const title = document.querySelector("#planet-market-title");
  const status = document.querySelector("#planet-market-status");
  const credits = document.querySelector("#market-credits");
  const list = document.querySelector("#planet-market-items");
  const categories = document.querySelector("#market-categories");
  const categoryButtons = [...categories.querySelectorAll("button")];
  const close = document.querySelector("#planet-market-close");
  let mode;
  let section;
  let category = "weapon";

  function showItems(items) {
    list.replaceChildren(...items.map(([id, quantity]) => {
      const row = document.createElement("li");
      const item = ITEMS[id];
      const artwork = document.createElement("span");
      artwork.className = "market-item-icon";
      artwork.append(itemIcon(id));
      const details = document.createElement("span");
      const name = document.createElement("strong");
      name.textContent = item.name;
      const spec = document.createElement("small");
      spec.textContent = itemDetail(item);
      details.append(name, spec);
      row.append(artwork, details);
      if (quantity) {
        const count = document.createElement("span");
        count.className = "market-item-count";
        count.textContent = `×${quantity}`;
        row.append(count);
      }
      return row;
    }));
  }

  function showCatalog() {
    const items = CATALOG.filter((id) => ITEMS[id].slot === category ||
      (category === "equipment" && ["shield", "module"].includes(ITEMS[id].slot)));
    showItems(items.map((id) => [id]));
  }

  function show(nextMode) {
    mode = nextMode;
    buy.setAttribute("aria-pressed", String(mode === "buy"));
    sell.setAttribute("aria-pressed", String(mode === "sell"));
    list.replaceChildren();
    status.textContent = "";
    categories.hidden = mode !== "buy";
    if (mode === "buy") {
      title.textContent = "Каталог";
      showCatalog();
    } else if (mode === "sell") {
      title.textContent = "Грузовой отсек";
      status.textContent = "Загружаем грузовой отсек…";
      requestInventory();
    }
  }

  function open(nextSection) {
    section = section === nextSection ? undefined : nextSection;
    if (section === "trade" && !panel.open) panel.showModal();
    if (section !== "trade" && panel.open) panel.close();
    questBoard.hidden = section !== "quests";
    trade.setAttribute("aria-expanded", String(section === "trade"));
    quests.setAttribute("aria-expanded", String(section === "quests"));
    show(section === "trade" ? "buy" : undefined);
    if (section === "trade") {
      credits.textContent = "Кредиты: —";
      requestInventory();
    }
  }

  trade.addEventListener("click", () => open("trade"));
  quests.addEventListener("click", () => open("quests"));
  close.addEventListener("click", () => open(undefined));
  panel.addEventListener("close", () => {
    if (!panel.open && section === "trade") open(undefined);
  });
  for (const button of categoryButtons) {
    button.addEventListener("click", () => {
      category = button.dataset.marketCategory;
      for (const tab of categoryButtons) tab.setAttribute("aria-pressed", String(tab === button));
      showCatalog();
    });
  }
  buy.addEventListener("click", () => show("buy"));
  sell.addEventListener("click", () => show("sell"));

  return {
    close: () => open(undefined),
    update({ cargo, credits: balance }) {
      credits.textContent = `Кредиты: ${Number.isInteger(balance) ? balance.toLocaleString("ru-RU") : "—"}`;
      if (mode !== "sell") return;
      const quantities = new Map();
      for (const id of cargo) {
        if (id && Object.hasOwn(ITEMS, id)) quantities.set(id, (quantities.get(id) ?? 0) + 1);
      }
      status.textContent = quantities.size ? "" : "Грузовой отсек пуст.";
      showItems([...quantities]);
    },
    showError(message) {
      if (mode === "sell") status.textContent = message;
    },
  };
}
