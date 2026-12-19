import { setupWorkshop } from "./workshop.js";
import { catalogLevelRequirement, catalogPrice } from "../shared/workshop.js";
import { ITEMS, REPAIR_DROID } from "../shared/inventory.js";
import { ENGINE_MODELS, MISSILE_MODELS } from "../shared/equipment.js";
import { DELIVERY_PORTS } from "../shared/delivery-contracts.js";
import { bestResale, ORE_PRODUCTION, ORE_STOCK_LIMIT, ORE_VALUES, oreOrderTotal, oreQuote } from "../shared/ore-market.js";
import { itemIcon } from "./inventory.js";

const CATALOG = ["starterLaser", "pulse", "ion", ...Object.keys(MISSILE_MODELS),
  "shield", "scanner", REPAIR_DROID, ...Object.keys(ENGINE_MODELS)];
const MARKET_PORTS = Object.keys(ORE_PRODUCTION);
const ORES = Object.keys(ORE_VALUES);
const seconds = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });

function searchKey(text) {
  return text.toLocaleLowerCase("ru-RU").replaceAll("ё", "е").replace(/[‐‑‒–—−\s-]+/g, "");
}

function itemCategory(item) {
  if (item.slot === "weapon") return item.salvo ? "missile" : "laser";
  return item.slot === "engine" ? "engine" : "equipment";
}

function itemDetail(item) {
  if (item.slot === "engine") return `+${item.speedBonus} ед/с · Двигатель`;
  if (item.salvo) return `${item.salvo} × ${item.damage} урона · ${item.range} ед. · Перезарядка ${item.cooldown / 1000} с`;
  if (item.slot === "weapon") return `${item.damage} урона · ${item.range} ед.`;
  if (item.slot === "shield") return `${item.capacity} ед. щита`;
  return item.slot === "module" ? "Бортовой модуль" : "Материал";
}

function catalogStats(id, item) {
  if (item.salvo) return [
    ["Ракет в залпе", item.salvo],
    ["Урон за ракету", item.damage],
    ["Дальность", `${item.range} ед.`],
    ["Перезарядка", `${seconds.format(item.cooldown / 1000)} с`],
  ];
  if (item.slot === "weapon") return [
    ["Урон", item.damage],
    ["Дальность", `${item.range} ед.`],
    ["Перезарядка", `${seconds.format(item.cooldown / 1000)} с`],
  ];
  if (item.slot === "engine") return [["Скорость", `+${item.speedBonus} ед/с`]];
  if (item.slot === "shield") return [["Ёмкость щита", item.capacity]];
  if (id === REPAIR_DROID) return [["Ремонт корпуса", "+1 HP/с"]];
  return [];
}

export function setupPlanetMarket(requestInventory, trade) {
  const ore = document.querySelector("#planet-ore");
  const buy = document.querySelector("#planet-buy");
  const sell = document.querySelector("#planet-sell");
  const goods = document.querySelector("#market-goods");
  const catalogControls = document.querySelector("#market-catalog-controls");
  const search = document.querySelector("#market-search");
  const inStock = document.querySelector("#market-in-stock");
  const catalogEmpty = document.querySelector("#market-catalog-empty");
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
  const routeHint = document.querySelector("#ore-route-hint");
  const workshopButton = document.querySelector("#planet-workshop");
  const quotes = new Map();
  let port;
  let inventory;
  let pending;
  const purchaseButtons = [];
  let repairAvailable = false;
  let missileShopAvailable = false;
  let mode;
  let selected = ORES[0];
  let side = "buy";
  let orderTotal;
  let category = "all";

  let workshopResult;
  const workshop = setupWorkshop((side, item, total, result) => {
    if (!port || !inventory || pending) return;
    pending = "workshop";
    workshopResult = result;
    workshop.feedback("Выполняем заказ…");
    updatePurchases();
    updateOrder();
    trade({ item, side, quantity: 1, total, revision: inventory.revision });
  });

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
    const route = valid && buying && bestResale(quotes, port, selected, units);
    routeHint.textContent = route
      ? `Перепродажа ${units} ед. · ${DELIVERY_PORTS[route.port].name} · +${route.profit} кр. по текущим ценам`
      : "";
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
    updatePurchases();
    trade({ item: selected, side, quantity: amount.valueAsNumber, total: orderTotal, revision: inventory.revision });
  });
  renderOreHeading();

  function forSale(id) {
    return ITEMS[id].price !== undefined && (id === REPAIR_DROID ? repairAvailable : missileShopAvailable);
  }

  function purchaseBlock(id, price) {
    if (!port) return "Доступно после посадки";
    if (!inventory) return "Загружаем трюм…";
    const restriction = catalogLevelRequirement(inventory, id);
    if (restriction) return restriction;
    if (inventory.credits < price) return `Не хватает ${price - inventory.credits} кр.`;
    if (!inventory.cargo.includes(null)) return "Трюм заполнен";
    return "";
  }

  function updatePurchases() {
    workshop.update(inventory, !port || Boolean(pending));
    for (const { id, button, availability, price } of purchaseButtons) {
      const reason = purchaseBlock(id, price);
      button.disabled = Boolean(reason || pending);
      availability.textContent = reason;
    }
  }

  function showItems(items) {
    purchaseButtons.length = 0;
    list.replaceChildren(...items.map(([id, quantity]) => {
      const row = document.createElement("li");
      const item = ITEMS[id];
      const artwork = document.createElement("span");
      artwork.className = "market-item-icon";
      artwork.append(itemIcon(id));
      const details = document.createElement("span");
      details.className = "market-item-details";
      const name = document.createElement("strong");
      name.textContent = item.name;
      details.append(name);
      row.append(artwork, details);
      if (mode === "sell") {
        const spec = document.createElement("small");
        spec.textContent = itemDetail(item);
        details.append(spec);
        const count = document.createElement("span");
        count.className = "market-item-count";
        count.textContent = `×${quantity}`;
        row.append(count);
        return row;
      }
      const stats = catalogStats(id, item);
      if (stats.length) {
        const statsList = document.createElement("dl");
        statsList.className = "market-card-stats";
        for (const [label, value] of stats) {
          const pair = document.createElement("div");
          const term = document.createElement("dt");
          term.textContent = label;
          const detail = document.createElement("dd");
          detail.textContent = value;
          pair.append(term, detail);
          statsList.append(pair);
        }
        row.append(statsList);
      } else {
        const description = document.createElement("small");
        description.textContent = item.description;
        details.append(description);
      }
      const action = document.createElement("div");
      action.className = "market-card-action";
      const availability = document.createElement("span");
      availability.className = "market-item-availability";
      action.append(availability);
      if (forSale(id)) {
        const price = catalogPrice(inventory, id);
        const purchase = document.createElement("button");
        purchase.type = "button";
        purchase.className = "console-action market-buy-button";
        purchase.textContent = `Купить · ${price} кр.`;
        const purchaseName = id === REPAIR_DROID ? "дроида-ремонтника" : item.name;
        purchase.setAttribute("aria-label", `Купить ${purchaseName} за ${price} кредитов`);
        purchase.addEventListener("click", () => {
          if (pending || purchaseBlock(id, price)) return;
          pending = "equipment";
          status.textContent = "Проводим сделку…";
          updatePurchases();
          updateOrder();
          trade({ item: id, side: "buy", quantity: 1, total: price, revision: inventory.revision });
        });
        purchaseButtons.push({ id, button: purchase, availability, price });
        action.append(purchase);
      } else availability.textContent = "Нет в продаже";
      row.append(action);
      return row;
    }));
    updatePurchases();
  }

  function showCatalog() {
    const query = searchKey(search.value);
    const items = CATALOG.filter((id) => (id !== REPAIR_DROID || repairAvailable) &&
      (missileShopAvailable || id === "missile" || !Object.hasOwn(MISSILE_MODELS, id)) &&
      (category === "all" || itemCategory(ITEMS[id]) === category) &&
      (!inStock.checked || forSale(id)) &&
      searchKey(ITEMS[id].name).includes(query));
    if (category === "all") items.sort((a, b) => Number(forSale(b)) - Number(forSale(a)));
    catalogEmpty.hidden = items.length > 0;
    showItems(items.map((id) => [id]));
  }

  function show(nextMode) {
    mode = nextMode;
    ore.setAttribute("aria-pressed", String(mode === "ore"));
    buy.setAttribute("aria-pressed", String(mode === "buy"));
    sell.setAttribute("aria-pressed", String(mode === "sell"));
    oreMarket.hidden = mode !== "ore";
    workshopButton.setAttribute("aria-pressed", String(mode === "workshop"));
    workshop.show(mode === "workshop");
    goods.hidden = mode === "ore" || mode === "workshop";
    document.querySelector("#planet-market").scrollTop = 0;
    goods.dataset.mode = mode;
    goods.scrollTop = 0;
    purchaseButtons.length = 0;
    list.replaceChildren();
    status.textContent = "";
    catalogControls.hidden = mode !== "buy";
    catalogEmpty.hidden = true;
    if (mode === "buy") {
      showCatalog();
    } else if (mode === "workshop") {
      updatePurchases();
      if (!inventory) requestInventory();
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
  search.addEventListener("input", showCatalog);
  inStock.addEventListener("change", showCatalog);
  ore.addEventListener("click", () => show("ore"));
  buy.addEventListener("click", () => show("buy"));
  sell.addEventListener("click", () => show("sell"));
  workshopButton.addEventListener("click", () => show("workshop"));
  show("ore");

  return {
    setEquipmentAvailability(repair, missiles) {
      if (repairAvailable === repair && missileShopAvailable === missiles) return;
      repairAvailable = repair;
      missileShopAvailable = missiles;
      if (mode === "buy") showCatalog();
    },
    updateQuotes(location, markets) {
      const changedPort = location !== port;
      if (changedPort) {
        port = location;
        tradeStatus.textContent = "";
        updatePurchases();
      }
      // Colyseus mutates rows in place. Compare values with our last
      // displayed snapshot instead of serializing the market on every patch.
      const active = port ? markets : undefined;
      let changed = changedPort || quotes.size !== (active?.size ?? 0);
      if (active && !changed) {
        for (const key of active.keys()) {
          const row = active.get(key), old = quotes.get(key);
          if (!old || old.stock !== row.stock || old.ask !== row.ask || old.bid !== row.bid) {
            changed = true;
            break;
          }
        }
      }
      if (!changed) return;
      quotes.clear();
      if (active) for (const [key, { stock, ask, bid }] of active) quotes.set(key, { stock, ask, bid });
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
      if (pending === "workshop") workshop.feedback(error ?? workshopResult);
      else {
        const feedback = pending === "equipment" ? status : tradeStatus;
        feedback.textContent = error ?? "Сделка проведена.";
      }
      pending = undefined;
      updateOrder(true);
      updatePurchases();
    },
    reset() {
      pending = undefined;
      inventory = undefined;
      workshop.feedback("");
      this.setEquipmentAvailability(false, false);
      this.updateQuotes(undefined);
      updatePurchases();
    },
    update(snapshot) {
      const discountChanged = inventory?.skills?.merchant !== snapshot.skills?.merchant;
      inventory = snapshot;
      if (mode === "buy" && discountChanged) showCatalog();
      updatePurchases();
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
      if (mode === "workshop") workshop.feedback(message);
    },
  };
}
