import { MARKET_GOODS, orderFee, productionCost } from "../shared/workshop.js";
import "./port-network.css";
import { ITEMS } from "../shared/inventory.js";
import { ORE_VALUES } from "../shared/ore-market.js";
import { DELIVERY_PORTS } from "../shared/delivery-contracts.js";

const open = document.querySelector("#port-open");
let openBoard;
export function openPlayerOrders(item) {
  openBoard?.(item);
}
const dialog = document.querySelector("#port-network");
const body = document.querySelector("#port-body");
const status = document.querySelector("#port-result");
const resources = Object.keys(ORE_VALUES);
const name = port => DELIVERY_PORTS[port]?.name ?? "Чёрный док";
const number = (label, key, max) => `<label>${label}<input type="number" name="${key}" required min="1" max="${max}" value="1"></label>`;
const goods = `<label>Руда<select name="item">${resources.map(id =>
  `<option value="${id}">${ITEMS[id].name}</option>`).join("")}</select></label>${number("Количество","quantity",80)}`;
const action = (id, label) => `<button name="action" value="${id}">${label}</button>`;
function line(text, label, send, muted = false) {
  const row = document.createElement("div");
  row.className = "port-row";
  const detail = document.createElement("span");
  detail.textContent = text;
  row.append(detail);
  if (label) {
    const button = document.createElement("button");
    button.textContent = label;
    button.disabled = muted;
    button.onclick = send;
    row.append(button);
  }
  body.append(row);
}

function showOrders({ port, orders, sales, conditions }, send, selected) {
  body.innerHTML = `<div class="order-layout">
    <section class="order-board">
      <div id="order-rows"></div>
      <div id="port-sales" hidden><p></p><div></div></div>
    </section>
    <section class="order-ticket">
      <h3>Новая заявка</h3>
      <form><label>Товар<select name="item"></select></label>${number("Количество","quantity",80)}
        ${number("Сумма за лот, K","total",100000)}
        <label id="lot-condition">Прочность при продаже<select name="wear"></select></label>
        <div id="lot-summary"></div>
        ${action("offer","Продать")}${action("request","Заказать поставку")}</form>
      <details><summary>Условия</summary><p>Товар или оплата резервируются в порту. Комиссия за руду 0%, за остальные товары 3%. Заказы на поставку принимают только исправное оборудование со 100% прочности.</p></details>
    </section></div>`;
  const board = body.querySelector("#order-rows");
  const historyPanel = body.querySelector("#port-sales");
  const form = body.querySelector("form");
  const item = form.elements.namedItem("item");
  const { quantity, total } = form.elements;
  for (const id of MARKET_GOODS) item.add(new Option(ITEMS[id].name, id));
  if (selected) item.value = selected;
  function preview() {
    const price = total.valueAsNumber;
    const fee = orderFee(item.value, price);
    const base = productionCost(item.value);
    const unit = price > 0 && quantity.valueAsNumber > 0
      ? (price / quantity.valueAsNumber).toLocaleString("ru-RU", { maximumFractionDigits: 2 }) : "—";
    body.querySelector("#lot-summary").innerHTML = `<span>Базовая цена</span><b>${base ?? "—"} кр.</b>
      <span>За единицу</span><b>${unit} кр.</b>
      <span>После комиссии</span><b>${price > 0 ? price - fee : "—"} кр.</b>`;
  }
  let customTotal = false;
  function select() {
    customTotal = false;
    const gear = Boolean(ITEMS[item.value].slot);
    const wear = form.elements.wear;
    wear.parentElement.hidden = !gear;
    wear.replaceChildren();
    for (const value of new Set(conditions[item.value])) wear.add(new Option(100 - value + "%", value));
    if (!wear.length) wear.add(new Option("Нет в трюме", 0));
    historyPanel.querySelector("p").textContent = ITEMS[item.value].name + " · " + name(port) + " · последние 8 сделок за 30 дней";
    const records = sales.filter(sale => sale.item === item.value);
    const history = body.querySelector("#port-sales div");
    history.textContent = records.length ? "" : "Сделок в этом порту пока нет.";
    for (const sale of records) {
      const row = document.createElement("div");
      row.className = "port-row";
      const date = new Date(sale.time).toLocaleString("ru-RU", { day:"numeric", month:"short", hour:"2-digit", minute:"2-digit" });
      const price = (sale.total / sale.quantity).toLocaleString("ru-RU", { maximumFractionDigits:2 });
      row.innerHTML = `<span>${date}</span><span>${gear ? 100 - sale.wear + "% прочности" : sale.quantity + " шт."}</span><b>${price} кр./шт.</b>`;
      history.append(row);
    }
    renderOrders();
    quantity.readOnly = !resources.includes(item.value);
    quantity.value = 1;
    total.value = productionCost(item.value) ?? "";
    preview();
  }
  item.onchange = select;
  total.oninput = () => { customTotal = true; preview(); };
  quantity.oninput = () => {
    if (!customTotal && quantity.validity.valid && productionCost(item.value)) total.value = productionCost(item.value) * quantity.valueAsNumber;
    preview();
  };
  select();
  function renderOrders() {
    board.replaceChildren();
    orders.sort((a,b) => Number(b.mine) - Number(a.mine) || Number(b.port === port) - Number(a.port === port) ||
      Number(b.item === item.value) - Number(a.item === item.value) || a.total/a.quantity - b.total/b.quantity);
    if (!orders.length) board.textContent = "Открытых заказов пока нет.";
    for (const lot of orders) {
      const row = document.createElement("div");
      row.className = "order-row";
      const label = lot.mine ? (lot.filled ? "Забрать" : "Отменить") : lot.requested ? "Поставить" : "Купить";
      const info = document.createElement("span");
      const unit = (lot.total / lot.quantity).toLocaleString("ru-RU", { maximumFractionDigits:2 });
      const condition = ITEMS[lot.item].slot ? " · " + (100 - lot.wear) + "%" : "";
      info.innerHTML = `<small>${lot.mine ? "Ваш заказ · " : ""}${lot.requested ? "Спрос" : "Продажа"} · ${name(lot.port)}</small>
        <strong>${ITEMS[lot.item].name} × ${lot.quantity}${condition}</strong>`;
      const price = document.createElement("span");
      price.innerHTML = `${lot.total} K<small>${unit} за шт.</small>`;
      const button = document.createElement("button");
      button.textContent = label;
      button.disabled = lot.port !== port;
      button.onclick = () => send({ action: lot.mine ? "settle" : "fill", id: lot.id, filled: lot.filled });
      row.append(info, price, button);
      board.append(row);
    }
  }
}

function showCorp({ corp, sites, port }, send) {
  if (!corp) {
    body.innerHTML = `<h3>Новая корпорация</h3><form><label>Название<input name="name" required minlength="3" maxlength="24"></label>${action("create","Создать")}</form>
      <h3>Есть приглашение?</h3><form><label>Код корпорации<input name="name" required maxlength="16"></label>${action("join","Вступить")}</form>`;
  } else {
    body.innerHTML = `<h3 id="corp-name"></h3><p id="corp-details"></p>
      <h3>Общий склад · ${name(port)}</h3><p>Все участники могут вносить и забирать руду в этом порту.</p>
      <p id="port-stock"></p><form>${goods}${action("deposit","Внести")}${action("withdraw","Забрать")}</form>`;
    body.querySelector("#corp-name").textContent = corp.name + " · №" + corp.id + " · Пилотов " + corp.members;
    body.querySelector("#corp-details").textContent = corp.invite ? "Код вступления для доверенных пилотов · " + corp.invite : "Участник";
    const site = sites.find(row => row.id === corp.id);
    body.querySelector("#port-stock").textContent = resources.map(id => ITEMS[id].name + " × " + (site?.stock[id] ?? 0)).join(" · ");
    if (corp.leader) {
      line("Модуль аванпоста · по 5 единиц каждой руды со склада", "Построить", () => send({ action: "build" }));
      body.insertAdjacentHTML("beforeend", `<h3>Дипломатия</h3><p>Для альянса оба основателя должны выбрать друг друга.</p>
        <form>${number("Номер корпорации","id",2147483647)}${action("ally","Предложить союз")}</form>`);
    } else {
      line("После выхода доступ к складу закроется.", "Выйти из корпорации", () => send({ action: "leave" }));
    }
    if (corp.partner) line((corp.allied ? "Альянс" : "Предложение") + " · " + corp.partner,
      corp.leader ? "Отозвать" : "", () => send({ action: "ally", id: 0 }));
  }
  body.insertAdjacentHTML("beforeend", "<h3>Влияние в порту</h3><p>Порт контролирует корпорация с наибольшим числом модулей. При равенстве сил порт нейтрален.</p>");
  if (!sites[0]?.level) line("Нейтральный порт");
  for (const site of sites) {
    if (!site.level) continue;
    const controls = site === sites[0] && site.level > (sites[1]?.level ?? 0);
    line(site.name + " · №" + site.id + " · Модулей " + site.level + (controls ? " · Контроль порта" : ""));
  }
}

export function bindNetwork(room) {
  let page = "orders", state, selected, pending = false;
  function send(message) {
    if (pending || !room.connection.isOpen) return;
    pending = true;
    body.inert = true;
    status.textContent = "Связь с портом…";
    room.send("port:action", message);
  }
  function display(rebuild = true) {
    for (const button of dialog.querySelectorAll("[data-page]")) {
      button.setAttribute("aria-pressed", String(button.dataset.page === page));
    }
    document.querySelector("#port-title").textContent = state ? name(state.port) : "Портовая сеть";
    if (!state) return;
    if (page === "corp") return showCorp(state, send);
    if (rebuild || !body.querySelector(".order-layout")) showOrders(state, send, selected);
    body.querySelector("#order-rows").hidden = page === "history";
    body.querySelector("#port-sales").hidden = page !== "history";
  }
  function finish(message) {
    status.textContent = message;
    pending = body.inert = false;
  }
  open.onclick = () => openBoard();
  openBoard = item => {
    selected = item;
    page = "orders";
    body.replaceChildren();
    state = null;
    dialog.showModal();
    send({ action: "list" });
  };
  body.onchange = event => {
    if (page !== "corp" && event.target.name === "item") selected = event.target.value;
  };
  dialog.onclick = event => {
    if (event.target.dataset.page) {
      page = event.target.dataset.page;
      display(false);
    } else if (event.target.dataset.action === "list") send({ action: "list" });
  };
  body.onsubmit = event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target));
    for (const key of ["quantity","total","id","wear"]) if (key in data) data[key] = Number(data[key]);
    if (page !== "corp") {
      selected = data.item;
      page = "orders";
    }
    send({ ...data, action: event.submitter.value });
  };
  room.onMessage("port:state", next => {
    state = next;
    finish("");
    display();
  });
  room.onMessage("port:error", finish);
  room.onDrop(() => finish("Нет связи. Обновите список после подключения."));
  room.onLeave(() => dialog.close());
}
