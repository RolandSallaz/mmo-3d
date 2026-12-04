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
  const buy = document.querySelector("#planet-buy");
  const sell = document.querySelector("#planet-sell");
  const title = document.querySelector("#planet-market-title");
  const status = document.querySelector("#planet-market-status");
  const list = document.querySelector("#planet-market-items");
  const categories = document.querySelector("#market-categories");
  const categoryButtons = [...categories.querySelectorAll("button")];
  const oreMarket = document.querySelector("#ore-market");
  const oreQuotes = document.querySelector("#ore-market-quotes");
  let lastQuotes;
  let mode;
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

  for (const button of categoryButtons) {
    button.addEventListener("click", () => {
      category = button.dataset.marketCategory;
      for (const tab of categoryButtons) tab.setAttribute("aria-pressed", String(tab === button));
      showCatalog();
    });
  }
  buy.addEventListener("click", () => show("buy"));
  sell.addEventListener("click", () => show("sell"));
  show("buy");

  return {
    updateQuotes(port, markets) {
      const quotes = [];
      for (const [key, row] of markets ?? []) {
        const [location, item] = key.split(":");
        if (location !== port || !ITEMS[item]) continue;
        quotes.push(`${ITEMS[item].name} · на складе ${row.stock} · купить ${row.ask} / продать ${row.bid} кр. · пилоты купили ${row.bought}, продали ${row.sold}`);
      }
      const snapshot = quotes.join("\n");
      if (snapshot === lastQuotes) return;
      lastQuotes = snapshot;
      oreMarket.hidden = !quotes.length;
      oreQuotes.replaceChildren(...quotes.map((quote) => {
        const row = document.createElement("li");
        row.textContent = quote;
        return row;
      }));
    },
    update({ cargo }) {
      if (mode !== "sell") return;
      const quantities = new Map();
      for (const id of cargo) {
        if (!id || !Object.hasOwn(ITEMS, id) || ITEMS[id].questItem) continue;
        quantities.set(id, (quantities.get(id) ?? 0) + 1);
      }
      status.textContent = quantities.size ? "" : "Нет предметов для продажи.";
      showItems([...quantities]);
    },
    showError(message) {
      if (mode === "sell") status.textContent = message;
    },
  };
}
