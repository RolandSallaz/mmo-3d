import { ITEMS } from "../shared/inventory.js";
import { ENGINE_MODELS } from "../shared/equipment.js";
import { ORE_STOCK_LIMIT, oreOrderTotal } from "../shared/ore-market.js";
import { itemIcon } from "./inventory.js";

const CATALOG = ["starterLaser", "pulse", "ion", "missile", "shield", "scanner", ...Object.keys(ENGINE_MODELS)];
const PORT_NAMES = { planet: "Люмена", arid: "Арид", "freight-station": "Грузовая станция" };

function itemDetail(item) {
  if (item.slot === "engine") return `+${item.speedBonus} ед/с · Двигатель`;
  if (item.slot === "weapon") return `${item.salvo ? `${item.salvo} × ` : ""}${item.damage} урона · ${item.range} ед.`;
  if (item.slot === "shield") return `${item.capacity} ед. щита`;
  return item.slot === "module" ? "Бортовой модуль" : "Материал";
}

export function setupPlanetMarket(requestInventory, trade) {
  const buy = document.querySelector("#planet-buy");
  const sell = document.querySelector("#planet-sell");
  const title = document.querySelector("#planet-market-title");
  const status = document.querySelector("#planet-market-status");
  const list = document.querySelector("#planet-market-items");
  const categories = document.querySelector("#market-categories");
  const categoryButtons = [...categories.querySelectorAll("button")];
  const oreMarket = document.querySelector("#ore-market");
  const oreQuotes = document.querySelector("#ore-market-quotes");
  const tradeStatus = document.querySelector("#ore-trade-status");
  const oreRows = new Map();
  let port;
  let inventory;
  let pending;
  let mode;
  let category = "weapon";

  function updateOrder(row) {
    const { item, quote, quantity, summary, buyOre, sellOre } = row;
    const units = quantity.valueAsNumber;
    const valid = Number.isInteger(units) && units > 0 && units <= ORE_STOCK_LIMIT;
    const canBuy = valid && units <= quote.stock;
    const canSell = valid && units + quote.stock <= ORE_STOCK_LIMIT;
    row.buyTotal = canBuy ? oreOrderTotal(port, item, quote.stock, "buy", units) : undefined;
    row.sellTotal = canSell ? oreOrderTotal(port, item, quote.stock, "sell", units) : undefined;
    const cargo = inventory?.cargo ?? [];
    const owned = cargo.filter(entry => entry === item).length + (inventory?.cargoExtras?.[item] ?? 0);
    summary.textContent = `На складе ${quote.stock} · в трюме ${owned} · покупка ${quote.ask} / продажа ${quote.bid} кр. за первую ед.`;
    buyOre.textContent = canBuy ? `Купить · ${row.buyTotal} кр.` : "Купить";
    sellOre.textContent = canSell ? `Продать · ${row.sellTotal} кр.` : "Продать";
    buyOre.disabled = Boolean(pending) || !inventory || !canBuy ||
      row.buyTotal > inventory.credits || (!owned && !cargo.includes(null));
    sellOre.disabled = Boolean(pending) || !inventory || !canSell || units > owned;
  }

  function createOreRow(item) {
    const entry = document.createElement("li");
    const name = document.createElement("strong");
    name.textContent = ITEMS[item].name;
    const summary = document.createElement("div");
    const comparison = document.createElement("div");
    const controls = document.createElement("div");
    controls.className = "ore-trade-controls";
    const quantity = document.createElement("input");
    quantity.type = "number";
    quantity.min = 1;
    quantity.max = ORE_STOCK_LIMIT;
    quantity.value = 1;
    quantity.setAttribute("aria-label", `Количество · ${ITEMS[item].name}`);
    const buyOre = document.createElement("button");
    const sellOre = document.createElement("button");
    const row = { item, entry, summary, comparison, quantity, buyOre, sellOre };
    quantity.addEventListener("input", () => updateOrder(row));
    for (const [button, side] of [[buyOre, "buy"], [sellOre, "sell"]]) {
      button.type = "button";
      button.addEventListener("click", () => {
        pending = true;
        tradeStatus.textContent = "Проводим сделку…";
        for (const current of oreRows.values()) updateOrder(current);
        trade({ item, side, quantity: quantity.valueAsNumber,
          total: side === "buy" ? row.buyTotal : row.sellTotal, revision: inventory.revision });
      });
    }
    controls.append(quantity, buyOre, sellOre);
    entry.append(name, summary, comparison, controls);
    oreQuotes.append(entry);
    return row;
  }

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
    updateQuotes(location, markets) {
      if (location !== port) {
        port = location;
        oreRows.clear();
        oreQuotes.replaceChildren();
        tradeStatus.textContent = "";
      }
      if (!port) {
        oreMarket.hidden = true;
        return;
      }
      for (const [key, row] of markets ?? []) {
        const [dock, item] = key.split(":");
        if (dock !== port || !ITEMS[item]) continue;
        const entry = oreRows.get(item) ?? createOreRow(item);
        oreRows.set(item, entry);
        const signature = `${row.stock}:${row.ask}:${row.bid}`;
        if (entry.signature !== signature) {
          entry.signature = signature;
          entry.quote = { stock: row.stock, ask: row.ask, bid: row.bid };
          updateOrder(entry);
        }
        const comparison = Object.entries(PORT_NAMES).flatMap(([otherPort, name]) => {
          const quote = markets.get(`${otherPort}:${item}`);
          return otherPort === port || !quote ? [] : [`${name} · скупка ${quote.bid} кр.`];
        }).join(" / ");
        if (entry.comparison.textContent !== comparison) entry.comparison.textContent = comparison;
      }
      oreMarket.hidden = !oreRows.size;
    },
    tradeResult(error) {
      pending = false;
      tradeStatus.textContent = error ?? "Сделка проведена.";
      for (const row of oreRows.values()) updateOrder(row);
    },
    reset() {
      pending = false;
      inventory = undefined;
      this.updateQuotes(undefined);
    },
    update(snapshot) {
      inventory = snapshot;
      for (const row of oreRows.values()) updateOrder(row);
      if (mode !== "sell") return;
      const quantities = new Map();
      for (const id of snapshot.cargo) {
        if (!id || !Object.hasOwn(ITEMS, id) || ITEMS[id].questItem) continue;
        quantities.set(id, (quantities.get(id) ?? 0) + 1);
      }
      for (const [id, extra] of Object.entries(snapshot.cargoExtras ?? {})) {
        if (quantities.has(id)) quantities.set(id, quantities.get(id) + extra);
      }
      status.textContent = quantities.size ? "" : "Трюм пуст.";
      showItems([...quantities]);
    },
    showError(message) {
      if (mode === "sell") status.textContent = message;
    },
  };
}
