import "./market.css";
import { openPlayerOrders } from "./port-network.js";
import { plotPrices } from "./price-history.js";
import { setupWorkshop } from "./workshop.js";
import { catalogLevelRequirement, catalogPrice, MARKET_GOODS, productionCost } from "../shared/workshop.js";
import { ITEMS, REPAIR_DROID } from "../shared/inventory.js";
import { ENGINE_MODELS, MISSILE_MODELS } from "../shared/equipment.js";
import { DELIVERY_PORTS } from "../shared/delivery-contracts.js";
import { bestResale, oreVolume, oreCapacity, ORE_PRODUCTION, ORE_STOCK_LIMIT, ORE_VALUES, oreOrderTotal, oreQuote } from "../shared/ore-market.js";
import { itemIcon } from "./inventory.js";

const CATALOG = ["starterLaser", "pulse", "ion", ...Object.keys(MISSILE_MODELS),
  "shield", "prism", REPAIR_DROID, ...Object.keys(ENGINE_MODELS),
  ...MARKET_GOODS.filter(id => ITEMS[id].slot === "module" && id !== REPAIR_DROID)];
const MARKET_PORTS = Object.keys(ORE_PRODUCTION);
const ORES = Object.keys(ORE_VALUES);
const seconds = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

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
    ["Урон за залп", item.damage * item.salvo],
    ["Урон/с", seconds.format(item.damage * item.salvo * 1000 / item.cooldown)],
    ["Дальность", `${item.range} ед.`],
    ["Перезарядка", `${seconds.format(item.cooldown / 1000)} с`],
  ];
  if (item.slot === "weapon") return [
    ["Урон", item.damage],
    ["Урон/с", seconds.format(item.damage * 1000 / item.cooldown)],
    ["Дальность", `${item.range} ед.`],
    ["Перезарядка", `${seconds.format(item.cooldown / 1000)} с`],
  ];
  if (item.slot === "engine") return [["Скорость", `+${item.speedBonus} ед/с`], ["Поворот", `${item.turnSpeed} рад/с`]];
  if (item.slot === "shield") return [["Ёмкость щита", item.capacity]];
  if (id === REPAIR_DROID) return [["Ремонт корпуса", "+1 HP/с"]];
  return [];
}

export function setupPlanetMarket(requestInventory, trade, requestHistory) {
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
  const space = document.querySelector("#market-space");
  const balance = document.querySelector("#ore-balance");
  const confirm = document.querySelector("#ore-order-confirm");
  const hint = document.querySelector("#ore-order-hint");
  const tradeStatus = document.querySelector("#ore-trade-status");
  const comparison = document.querySelector("#ore-comparison-quotes");
  const workshopButton = document.querySelector("#planet-workshop");
  const quotes = new Map();
  let port;
  let inventory;
  let pending;
  const purchaseButtons = [];
  const cargoOffers = [];
  let repairAvailable = false;
  let missileShopAvailable = false;
  let mode;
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

  const basket = new Map();
  const lines = document.querySelector("#ore-lines");
  const receipt = document.querySelector("#last-exchange");
  let submitted;
  function showReceipt() {
    receipt.replaceChildren(...submitted.map(({ item, quantity, side, total }) => {
      const row = document.createElement("div");
      const sum = document.createElement("b");
      const sold = side === "sell";
      sum.textContent = (sold ? "+" : "−") + money(total);
      row.append(ITEMS[item].name + " × " + quantity, sum);
      return row;
    }));
    receipt.hidden = false;
  }

  const clear = document.querySelector("#clear-order");
  const sellAll = document.querySelector("#sell-all");
  const book = document.querySelector("#price-book");
  const priceItem = document.querySelector("#price-item");
  const money = value => value.toLocaleString("ru-RU") + " кр.";
  const quoteFor = item => quotes.get(`${port}:${item}`);
  const available = item => Math.min(ownedOre(item), ORE_STOCK_LIMIT - (quoteFor(item)?.stock ?? ORE_STOCK_LIMIT));

  function button(label, text, click) {
    const control = document.createElement("button");
    control.type = "button";
    control.setAttribute("aria-label", label);
    control.textContent = text;
    control.onclick = click;
    return control;
  }

  // Keep each line mounted while quotes change so keyboard focus and edits survive.
  const rows = new Map(ORES.map(item => {
    const name = ITEMS[item].name;
    const row = oreQuotes.insertRow();
    const heading = document.createElement("th");
    heading.scope = "row";
    const resource = document.createElement("div");
    resource.append(itemIcon(item), name);
    heading.append(resource);
    row.append(heading);
    const stock = row.insertCell();
    const owned = row.insertCell();
    const buyPrice = button("Купить · " + name, "", () => add(item, "buy"));
    const sellPrice = button("Продать · " + name, "", () => add(item, "sell"));
    row.insertCell().append(buyPrice);
    row.insertCell().append(sellPrice);

    const line = document.createElement("div");
    line.className = "order-line";
    const label = document.createElement("strong");
    const sum = document.createElement("b");
    const remove = button("Убрать · " + name, "×", () => change(item, 0));
    remove.className = "remove-line";
    const controls = document.createElement("div");
    controls.className = "line-quantity";
    const quantity = document.createElement("input");
    quantity.type = "number";
    quantity.inputMode = "numeric";
    quantity.min = 1;
    quantity.required = true;
    quantity.setAttribute("aria-label", "Количество · " + name);
    quantity.oninput = () => {
      basket.get(item).quantity = quantity.valueAsNumber;
      edited();
    };
    quantity.onblur = () => {
      if (basket.has(item) && !quantity.value) change(item, 1);
    };
    const less = button("Меньше · " + name, "−", () => change(item, quantity.valueAsNumber - 1));
    const more = button("Больше · " + name, "+", () => change(item, quantity.valueAsNumber + 1));
    const max = button("Максимум · " + name, "Макс.", () => change(item, Number(max.value)));
    controls.append(less, quantity, more, max);
    const detail = document.createElement("small");
    const route = document.createElement("small");
    route.className = "line-route";
    line.append(label, sum, remove, controls, detail, route);
    line.hidden = true;
    lines.append(line);
    priceItem.add(new Option(name, item));
    return [item, { row, stock, owned, buyPrice, sellPrice, line, label, sum, controls, quantity, less, more, max, remove, detail, route }];
  }));

  function edited() {
    tradeStatus.textContent = "";
    receipt.hidden = true;
    updateOrder();
  }

  function change(item, quantity) {
    if (pending || !basket.has(item)) return;
    if (quantity <= 0) basket.delete(item);
    else basket.get(item).quantity = quantity;
    edited();
  }

  function add(item, side) {
    if (pending) return;
    const old = basket.get(item);
    const quantity = old?.side === side && Number.isInteger(old.quantity) ? old.quantity + 1 : 1;
    basket.set(item, { item, side, quantity });
    priceItem.value = item;
    edited();
    const line = rows.get(item).line;
    if (lines.scrollHeight > lines.clientHeight) lines.scrollTop = line.offsetTop - lines.offsetTop;
  }

  function updateOrder() {
    let occupied = inventory?.cargo.filter(Boolean).length ?? 0;
    const capacity = inventory?.cargo.length ?? 0;
    const credits = inventory?.credits ?? 0;
    let net = 0;
    const volume = oreVolume(inventory);
    const holdLimit = oreCapacity(inventory?.shipModel);
    let projected = volume;
    let error = "";
    for (const entry of basket.values()) {
      const { item, quantity, side } = entry;
      const stock = quoteFor(item)?.stock ?? 0;
      const buying = side === "buy";
      const limit = buying ? stock : available(item);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > limit) {
        error = limit ? `${ITEMS[item].name} · от 1 до ${limit} ед.` : ITEMS[item].name + " недоступна";
        entry.total = null;
        continue;
      }
      entry.total = oreOrderTotal(port, item, stock, side, quantity);
      net += buying ? -entry.total : entry.total;
      projected += buying ? quantity : -quantity;
      if (buying && !ownedOre(item)) occupied++;
      if (!buying) {
        const extras = inventory.cargoExtras?.[item] ?? 0;
        occupied -= Math.max(0, quantity - extras);
      }
    }
    if (!error && credits + net < 0) error = "Не хватает " + money(-credits - net);
    if (!error && projected > Math.max(volume, holdLimit)) error = "Не хватает места для руды.";
    if (!error && occupied > capacity) error = "Освободите место в трюме.";
    for (const [item, view] of rows) {
      const quote = quoteFor(item);
      view.row.hidden = !quote;
      const entry = basket.get(item);
      view.line.hidden = !entry || !quote;
      if (!quote) continue;
      const { stock, ask, bid } = quote;
      const owned = ownedOre(item);
      const buying = entry?.side === "buy";
      view.row.dataset.side = entry?.side ?? "";
      view.stock.textContent = stock;
      view.owned.textContent = owned;
      view.buyPrice.textContent = stock ? money(ask) : "—";
      view.sellPrice.textContent = stock < ORE_STOCK_LIMIT ? money(bid) : "—";
      view.buyPrice.disabled = Boolean(pending) || !stock || (buying && entry.quantity >= stock);
      view.sellPrice.disabled = Boolean(pending) || !available(item) || (!buying && entry?.quantity >= available(item));
      if (!entry) continue;
      const { quantity, total } = entry;
      const limit = buying ? stock : available(item);
      view.line.dataset.side = entry.side;
      view.label.textContent = (buying ? "Купить" : "Продать") + " · " + ITEMS[item].name;
      view.sum.textContent = total == null ? "—" : (buying ? "−" : "+") + money(total);
      if (view.quantity.valueAsNumber !== quantity && Number.isFinite(quantity)) view.quantity.value = quantity;
      view.quantity.max = limit;
      view.quantity.disabled = view.remove.disabled = Boolean(pending);
      view.less.disabled = Boolean(pending) || !quantity;
      view.more.disabled = Boolean(pending) || !quantity || quantity >= limit;
      let max = limit;
      if (buying) {
        const budget = credits + net + (total ?? 0);
        let cost = 0;
        max = 0;
        while (max < stock && (cost += oreQuote(port, item, stock - max).ask) <= budget) max++;
      }
      if (buying) max = Math.min(max, Math.max(0, holdLimit - projected + (total == null ? 0 : quantity)));
      view.max.disabled = Boolean(pending) || !max || max === quantity;
      view.max.value = max;
      view.detail.textContent = total == null ? "" : "В трюме " + owned + " → " + (owned + (buying ? quantity : -quantity));
      const route = buying && total && bestResale(quotes, port, item, quantity);
      view.route.textContent = route ? `Перепродажа · ${DELIVERY_PORTS[route.port].name}  +${money(route.profit)}` : "";
    }
    space.textContent = "Руда  " + volume + (basket.size && !error ? " → " + projected : "") + " / " + holdLimit + " м³";
    sellAll.disabled = Boolean(pending) || !ORES.some(available);
    clear.hidden = !basket.size;
    clear.disabled = Boolean(pending);
    document.querySelector("#empty-order").hidden = Boolean(basket.size) || !receipt.hidden;
    const title = basket.size ? "Ваша сделка · " + basket.size : "Ваша сделка";
    document.querySelector("#ore-order-title").textContent = receipt.hidden ? title : "Последняя сделка";
    if (!receipt.hidden) net = submitted.reduce((sum, line) => sum + (line.side === "buy" ? -line.total : line.total), 0);
    const netLabel = receipt.hidden ? (net < 0 ? "К оплате" : "К получению") : (net < 0 ? "Списано" : "Получено");
    document.querySelector("#ore-net-label").textContent = net ? netLabel : "Итого";
    document.querySelector("#ore-net").textContent = money(Math.abs(net));
    balance.textContent = error ? "—" : money(receipt.hidden ? credits + net : credits);
    confirm.hidden = !receipt.hidden;
    hint.textContent = error;
    confirm.disabled = !basket.size || Boolean(pending || error);
    confirm.textContent = pending === "ore" ? "Обмен…" : "Подтвердить обмен";
  }

  clear.onclick = () => { basket.clear(); edited(); };
  sellAll.onclick = () => {
    for (const item of ORES) {
      const quantity = available(item);
      if (quantity) basket.set(item, { item, side: "sell", quantity });
    }
    edited();
  };
  confirm.onclick = () => {
    if (confirm.disabled) return;
    pending = "ore";
    tradeStatus.textContent = "";
    receipt.hidden = true;
    updateOrder();
    updatePurchases();
    submitted = Array.from(basket.values(), line => ({ ...line }));
    trade({ side: "exchange", lines: submitted, revision: inventory.revision });
  };
  const plot = book.querySelector("#price-plot");
  const historyTab = book.querySelector("#price-history");
  const portsTab = book.querySelector("#price-ports");
  function switchPrices(history) {
    book.querySelector(":scope > table").hidden = history;
    plot.hidden = !history;
    portsTab.setAttribute("aria-pressed", String(!history));
    historyTab.setAttribute("aria-pressed", String(history));
    book.querySelector("h3").textContent = history ? "История · " + (DELIVERY_PORTS[port]?.name ?? "Порт") : "Цены в других портах";
    if (!history) return renderComparison();
    plot.textContent = "Загрузка котировок…";
    requestHistory(priceItem.value);
  }
  document.querySelector("#open-history").onclick = () => {
    book.showModal();
    switchPrices(true);
  };
  portsTab.onclick = () => switchPrices(false);
  historyTab.onclick = () => switchPrices(true);
  document.querySelector("#compare-ports").onclick = () => {
    switchPrices(false);
    book.showModal();
  };
  let refresh;
  book.addEventListener("close", () => clearInterval(refresh));
  book.addEventListener("toggle", () => {
    clearInterval(refresh);
    if (book.open) refresh = setInterval(() => {
      if (!plot.hidden) requestHistory(priceItem.value);
    }, 30_000);
  });
  priceItem.onchange = () => switchPrices(!plot.hidden);

  function renderComparison() {
    const selected = priceItem.value;
    const offers = MARKET_PORTS.filter((other) => other !== port).flatMap((other) => {
      const quote = quotes.get(`${other}:${selected}`);
      return quote ? [{ other, quote }] : [];
    });
    const lowest = Math.min(...offers.filter(({ quote }) => quote.stock > 0).map(({ quote }) => quote.ask));
    const highest = Math.max(...offers.filter(({ quote }) => quote.stock < ORE_STOCK_LIMIT).map(({ quote }) => quote.bid));
    offers.sort((a, b) => (b.quote.stock < ORE_STOCK_LIMIT ? b.quote.bid : 0) - (a.quote.stock < ORE_STOCK_LIMIT ? a.quote.bid : 0));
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

  function forSale(id) {
    return ITEMS[id].price !== undefined && (id === REPAIR_DROID ? repairAvailable : !ITEMS[id].salvo || missileShopAvailable);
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

  function offerOre(id) {
    if (pending || !quotes.has(`${port}:${id}`)) return;
    show("ore");
    priceItem.value = id;
    basket.set(id, { item: id, side: "sell", quantity: available(id) });
    edited();
    rows.get(id).quantity.focus();
  }

  function updateCargoOffers() {
    for (const { id, quantity, spec, button } of cargoOffers) {
      const quote = quotes.get(`${port}:${id}`);
      const available = quote && Math.min(quantity, ORE_STOCK_LIMIT - quote.stock);
      button.hidden = !quote;
      button.disabled = !available || Boolean(pending);
      if (available) {
        const revenue = oreOrderTotal(port, id, quote.stock, "sell", available);
        spec.textContent = `За ${available} ед. · ${revenue} кр.`;
      } else {
        spec.textContent = quote ? "Склад биржи заполнен" : "В этом порту нет биржи";
      }
    }
  }

  function updatePurchases() {
    updateCargoOffers();
    workshop.update(inventory, !port || Boolean(pending));
    for (const { id, button, availability, price } of purchaseButtons) {
      const reason = purchaseBlock(id, price);
      button.disabled = Boolean(reason || pending);
      availability.textContent = reason;
    }
  }

  function showItems(items) {
    purchaseButtons.length = 0;
    cargoOffers.length = 0;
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
        if (Object.hasOwn(ORE_VALUES, id)) {
          const sellOre = document.createElement("button");
          sellOre.type = "button";
          sellOre.className = "console-action cargo-sell";
          sellOre.textContent = "Продать";
          sellOre.setAttribute("aria-label", "Продать · " + item.name);
          sellOre.onclick = () => offerOre(id);
          cargoOffers.push({ id, quantity, spec, button: sellOre });
          row.append(sellOre);
        } else if (MARKET_GOODS.includes(id)) {
          const offer = button("Выставить · " + item.name, "На рынок", () => openPlayerOrders(id));
          offer.className = "console-action cargo-sell";
          row.append(offer);
        }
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
      const estimate = productionCost(id, inventory);
      if (estimate) {
        const cost = document.createElement("small");
        cost.textContent = "Сборка ≈ " + estimate + " кр.";
        cost.title = "Материалы по базовым ценам и работа с учётом навыка инженера";
        details.append(cost);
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
      } else availability.textContent = "Производство";
      const orders = button("Рынок игроков · " + item.name, "Рынок ↗", () => openPlayerOrders(id));
      orders.className = "player-orders";
      action.append(orders);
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
    document.querySelector("#market-count").textContent = "Найдено: " + items.length;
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
    cargoOffers.length = 0;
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
    history(data) {
      if (book.open && !plot.hidden && data.port === port && data.item === priceItem.value) plotPrices(plot, data.points);
    },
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
        document.querySelector("#ore-port-name").textContent = DELIVERY_PORTS[port]?.name ?? "Рынок руды";
        receipt.hidden = true;
        submitted = undefined;
        basket.clear();
        book.close();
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
      updateCargoOffers();
      exchange.hidden = !ORES.some(quoteFor);
      oreMarketEmpty.hidden = !exchange.hidden;
      if (book.open) renderComparison();
      updateOrder();
    },
    tradeResult(error) {
      if (pending === "workshop") workshop.feedback(error ?? workshopResult);
      else {
        const feedback = pending === "equipment" ? status : tradeStatus;
        feedback.textContent = error ?? "Сделка проведена.";
      }
      if (!error && pending === "ore" && submitted) {
        basket.clear();
        showReceipt();
      }
      pending = undefined;
      updateOrder();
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
      const discountChanged = inventory?.skills?.merchant !== snapshot.skills?.merchant || inventory?.skills?.engineer !== snapshot.skills?.engineer;
      inventory = snapshot;
      if (mode === "buy" && discountChanged) showCatalog();
      else if (mode !== "sell") updatePurchases();
      updateOrder();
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
