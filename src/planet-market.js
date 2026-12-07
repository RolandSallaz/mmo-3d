import { ITEMS, REPAIR_DROID, REPAIR_DROID_PRICE } from "../shared/inventory.js";
import { ENGINE_MODELS } from "../shared/equipment.js";
import { DELIVERY_PORTS } from "../shared/delivery-contracts.js";
import { ORE_PRODUCTION, ORE_STOCK_LIMIT, ORE_VALUES, oreOrderTotal, oreQuote } from "../shared/ore-market.js";
import { itemIcon } from "./inventory.js";

const CATALOG = ["starterLaser", "pulse", "ion", "missile", "shield", "scanner", REPAIR_DROID, ...Object.keys(ENGINE_MODELS)];
const MARKET_PORTS = Object.keys(ORE_PRODUCTION);
const ORES = Object.keys(ORE_VALUES);

function itemDetail(item) {
  if (item.slot === "engine") return `+${item.speedBonus} ед/с · Двигатель`;
  if (item.slot === "weapon") return `${item.salvo ? `${item.salvo} × ` : ""}${item.damage} урона · ${item.range} ед.`;
  if (item.slot === "shield") return `${item.capacity} ед. щита`;
  return item.slot === "module" ? "Бортовой модуль" : "Материал";
}

export function setupPlanetMarket(requestInventory, trade) {
  const ore = document.querySelector("#planet-ore");
  const buy = document.querySelector("#planet-buy");
  const sell = document.querySelector("#planet-sell");
  const goods = document.querySelector("#market-goods");
  const status = document.querySelector("#planet-market-status");
  const list = document.querySelector("#planet-market-items");
  const categories = document.querySelector("#market-categories");
  const categoryButtons = [...categories.querySelectorAll("button")];
  const oreMarket = document.querySelector("#ore-market");
  const oreMarketEmpty = document.querySelector("#ore-market-empty");
  const exchange = document.querySelector("#ore-exchange");
  const oreQuotes = document.querySelector("#ore-market-quotes");
  const orderTitle = document.querySelector("#ore-order-title");
  const orderBuy = document.querySelector("#ore-order-buy");
  const orderSell = document.querySelector("#ore-order-sell");
  const amount = document.querySelector("#ore-quantity");
  const slider = document.querySelector("#ore-quantity-slider");
  const maximumButton = document.querySelector("#ore-quantity-max");
  const confirm = document.querySelector("#ore-order-confirm");
  const hint = document.querySelector("#ore-order-hint");
  const tradeStatus = document.querySelector("#ore-trade-status");
  const comparison = document.querySelector("#ore-comparison-quotes");
  let quotes = new Map();
  let quoteSignature;
  let port;
  let inventory;
  let pending;
  let droidPurchase;
  let repairAvailable = false;
  let mode;
  let selected = ORES[0];
  let side = "buy";
  let orderTotal;
  let category = "weapon";

  const ownedOre = (item) => (inventory?.cargo.filter(entry => entry === item).length ?? 0) +
    (inventory?.cargoExtras?.[item] ?? 0);

  function orderLimits(quote) {
    if (!inventory || !quote) return { maximum: 0, reason: "Загружаем котировки и трюм…" };
    const owned = ownedOre(selected);
    if (side === "sell") {
      const maximum = Math.min(owned, ORE_STOCK_LIMIT - quote.stock);
      return { maximum, reason: owned ? "Склад биржи заполнен." : "Этой руды нет в трюме." };
    }
    if (!quote.stock) return { maximum: 0, reason: "На складе нет этой руды." };
    if (!owned && !inventory.cargo.includes(null)) return { maximum: 0, reason: "В трюме нет свободной ячейки." };
    let maximum = 0;
    let total = 0;
    for (; maximum < quote.stock; maximum++) {
      total += oreQuote(port, selected, quote.stock - maximum).ask;
      if (total > inventory.credits) break;
    }
    return { maximum, reason: "Недостаточно кредитов." };
  }

  function updateOrder(clampAmount = false) {
    const quote = quotes.get(`${port}:${selected}`);
    const { maximum, reason } = orderLimits(quote);
    amount.min = slider.min = maximum ? 1 : 0;
    amount.max = slider.max = maximum;
    if (clampAmount) amount.value = maximum ? Math.max(1, Math.min(amount.valueAsNumber || 1, maximum)) : 0;
    const units = amount.valueAsNumber;
    const valid = Number.isInteger(units) && units > 0 && units <= maximum;
    if (valid) slider.value = units;
    const buying = side === "buy";
    orderTotal = valid ? oreOrderTotal(port, selected, quote.stock, side, units) : undefined;
    orderBuy.setAttribute("aria-pressed", String(buying));
    orderSell.setAttribute("aria-pressed", String(!buying));
    orderBuy.disabled = orderSell.disabled = Boolean(pending);
    amount.disabled = slider.disabled = maximumButton.disabled = !maximum || Boolean(pending);
    confirm.disabled = !valid || Boolean(pending);
    confirm.textContent = `${buying ? "Купить" : "Продать"}${valid ? ` · ${orderTotal} кр.` : ""}`;
    hint.textContent = !maximum ? reason : valid ? `Доступно до ${maximum} ед.` : `Укажите от 1 до ${maximum} ед.`;
  }

  function renderComparison() {
    const offers = MARKET_PORTS.filter((other) => other !== port).flatMap((other) => {
      const quote = quotes.get(`${other}:${selected}`);
      return quote ? [{ other, quote }] : [];
    });
    const lowest = Math.min(...offers.filter(({ quote }) => quote.stock > 0).map(({ quote }) => quote.ask));
    const highest = Math.max(...offers.filter(({ quote }) => quote.stock < ORE_STOCK_LIMIT).map(({ quote }) => quote.bid));
    comparison.replaceChildren(...offers.map(({ other, quote }) => {
      const row = document.createElement("tr");
      const name = document.createElement("th");
      name.scope = "row";
      name.textContent = DELIVERY_PORTS[other].name;
      const ask = document.createElement("td");
      const bid = document.createElement("td");
      ask.textContent = quote.stock ? quote.ask : "—";
      bid.textContent = quote.stock < ORE_STOCK_LIMIT ? quote.bid : "—";
      ask.toggleAttribute("data-best", quote.stock > 0 && quote.ask === lowest);
      bid.toggleAttribute("data-best", quote.stock < ORE_STOCK_LIMIT && quote.bid === highest);
      row.append(name, ask, bid);
      return row;
    }));
  }

  function selectOre(item, tradeSide) {
    if (pending) return;
    const changed = selected !== item;
    if (changed || side !== tradeSide) {
      amount.value = 1;
      tradeStatus.textContent = "";
    }
    selected = item;
    side = tradeSide;
    if (changed) renderOreHeading();
    renderOreTable();
    if (changed) renderComparison();
    updateOrder(true);
  }

  function selectButton(item, label, tradeSide) {
    const button = document.createElement("button");
    button.type = "button";
    if (label) button.setAttribute("aria-label", `${label} · ${ITEMS[item].name}`);
    button.addEventListener("click", () => {
      selectOre(item, tradeSide ?? side);
      if (tradeSide) orderTitle.scrollIntoView({ block: "nearest" });
    });
    return button;
  }

  const oreRows = new Map(ORES.map((item) => {
    const row = document.createElement("tr");
    const name = document.createElement("th");
    name.scope = "row";
    const pick = selectButton(item);
    pick.className = "ore-quote-heading";
    pick.append(itemIcon(item), ITEMS[item].name);
    name.append(pick);
    const stock = document.createElement("td");
    const owned = document.createElement("td");
    const ask = selectButton(item, "Купить", "buy");
    const bid = selectButton(item, "Продать", "sell");
    const buyPrice = document.createElement("td");
    const sellPrice = document.createElement("td");
    buyPrice.append(ask);
    sellPrice.append(bid);
    row.append(name, stock, buyPrice, owned, sellPrice);
    oreQuotes.append(row);
    return [item, { row, pick, stock, owned, ask, bid }];
  }));

  function renderOreHeading() {
    orderTitle.replaceChildren(itemIcon(selected), ITEMS[selected].name);
  }

  function renderOreTable() {
    for (const [item, { row, pick, stock, owned, ask, bid }] of oreRows) {
      const quote = quotes.get(`${port}:${item}`);
      row.hidden = !quote;
      if (!quote) continue;
      pick.setAttribute("aria-pressed", String(item === selected));
      stock.textContent = quote.stock;
      owned.textContent = ownedOre(item);
      ask.textContent = quote.stock ? quote.ask : "—";
      bid.textContent = quote.stock < ORE_STOCK_LIMIT ? quote.bid : "—";
    }
  }

  orderBuy.addEventListener("click", () => selectOre(selected, "buy"));
  orderSell.addEventListener("click", () => selectOre(selected, "sell"));
  amount.addEventListener("input", () => updateOrder());
  slider.addEventListener("input", () => { amount.value = slider.value; updateOrder(); });
  maximumButton.addEventListener("click", () => { amount.value = amount.max; updateOrder(); });
  confirm.addEventListener("click", () => {
    if (confirm.disabled) return;
    pending = "ore";
    tradeStatus.textContent = "Проводим сделку…";
    updateOrder();
    updateDroidPurchase();
    trade({ item: selected, side, quantity: amount.valueAsNumber, total: orderTotal, revision: inventory.revision });
  });
  renderOreHeading();

  function updateDroidPurchase() {
    if (droidPurchase) droidPurchase.disabled = !inventory || !port || Boolean(pending);
  }

  function showItems(items) {
    droidPurchase = undefined;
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
      if (id === REPAIR_DROID) spec.textContent = "Бортовой модуль · +1 ед. прочности/с";
      details.append(name, spec);
      row.append(artwork, details);
      if (quantity) {
        const count = document.createElement("span");
        count.className = "market-item-count";
        count.textContent = `×${quantity}`;
        row.append(count);
      } else if (mode === "buy" && id === REPAIR_DROID) {
        droidPurchase = document.createElement("button");
        droidPurchase.type = "button";
        droidPurchase.className = "console-action";
        droidPurchase.textContent = `Купить · ${REPAIR_DROID_PRICE} кр.`;
        droidPurchase.setAttribute("aria-label", `Купить дроида-ремонтника за ${REPAIR_DROID_PRICE} кредитов`);
        droidPurchase.addEventListener("click", () => {
          if (pending || !inventory || !port) return;
          pending = "droid";
          status.textContent = "Проводим сделку…";
          updateDroidPurchase();
          updateOrder();
          trade({ item: REPAIR_DROID, side: "buy", quantity: 1, total: REPAIR_DROID_PRICE, revision: inventory.revision });
        });
        row.append(droidPurchase);
      }
      return row;
    }));
    updateDroidPurchase();
  }

  function showCatalog() {
    const items = CATALOG.filter((id) => (id !== REPAIR_DROID || repairAvailable) &&
      (ITEMS[id].slot === category || (category === "equipment" && ["shield", "module"].includes(ITEMS[id].slot))));
    showItems(items.map((id) => [id]));
  }

  function show(nextMode) {
    mode = nextMode;
    ore.setAttribute("aria-pressed", String(mode === "ore"));
    buy.setAttribute("aria-pressed", String(mode === "buy"));
    sell.setAttribute("aria-pressed", String(mode === "sell"));
    oreMarket.hidden = mode !== "ore";
    goods.hidden = mode === "ore";
    goods.scrollTop = 0;
    droidPurchase = undefined;
    list.replaceChildren();
    status.textContent = "";
    categories.hidden = mode !== "buy";
    if (mode === "buy") {
      showCatalog();
    } else if (mode === "sell") {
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
  ore.addEventListener("click", () => show("ore"));
  buy.addEventListener("click", () => show("buy"));
  sell.addEventListener("click", () => show("sell"));
  show("ore");

  return {
    setRepairAvailable(available) {
      if (repairAvailable === available) return;
      repairAvailable = available;
      if (mode === "buy") showCatalog();
    },
    updateQuotes(location, markets) {
      if (location !== port) {
        port = location;
        quoteSignature = undefined;
        tradeStatus.textContent = "";
        updateDroidPurchase();
      }
      const activeQuotes = port ? markets : undefined;
      const signature = [...activeQuotes ?? []].map(([key, { stock, ask, bid }]) => `${key}=${stock}/${ask}/${bid}`).join(";");
      if (signature === quoteSignature) return;
      quoteSignature = signature;
      quotes = new Map(activeQuotes);
      const first = ORES.find((item) => quotes.has(`${port}:${item}`));
      exchange.hidden = !first;
      oreMarketEmpty.hidden = Boolean(first);
      if (!first) return;
      if (!quotes.has(`${port}:${selected}`)) selected = first;
      renderOreHeading();
      renderOreTable();
      renderComparison();
      updateOrder(true);
    },
    tradeResult(error) {
      const feedback = pending === "droid" ? status : tradeStatus;
      pending = undefined;
      feedback.textContent = error ?? "Сделка проведена.";
      updateOrder(true);
      updateDroidPurchase();
    },
    reset() {
      pending = undefined;
      inventory = undefined;
      this.setRepairAvailable(false);
      this.updateQuotes(undefined);
      updateDroidPurchase();
    },
    update(snapshot) {
      inventory = snapshot;
      updateDroidPurchase();
      if (!exchange.hidden) {
        renderOreTable();
        updateOrder(true);
      }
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
