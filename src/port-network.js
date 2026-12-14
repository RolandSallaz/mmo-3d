import "./port-network.css";
import { ITEMS } from "../shared/inventory.js";
import { ORE_VALUES } from "../shared/ore-market.js";
import { DELIVERY_PORTS } from "../shared/delivery-contracts.js";

const open = document.querySelector("#port-open");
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

function showOrders({ port, orders }, send) {
  body.innerHTML = `<h3>Новый заказ · ${name(port)}</h3>
    <p>Поставка и расчёт проходят в этом порту. Сеть резервирует руду при продаже или всю сумму при заказе поставки.</p>
    <form>${goods}${number("Сумма за лот, K","total",100000)}
      ${action("offer","Продать")}${action("request","Заказать поставку")}</form>
    <h3>Доска заказов</h3>`;
  if (!orders.length) line("Открытых заказов пока нет.");
  for (const lot of orders) {
    const label = lot.mine ? (lot.filled ? "Забрать" : "Отменить") : lot.requested ? "Поставить" : "Купить";
    const text = [lot.mine ? "Ваш заказ" : "", lot.requested ? "Спрос" : "Продажа",
      ITEMS[lot.item].name + " × " + lot.quantity, lot.total + " K", name(lot.port)].filter(Boolean).join(" · ");
    line(text, label, () => send({ action: lot.mine ? "settle" : "fill", id: lot.id, filled: lot.filled }), lot.port !== port);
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
  let page = "orders", state, pending = false;
  function send(message) {
    if (pending || !room.connection.isOpen) return;
    pending = true;
    body.inert = true;
    status.textContent = "Связь с портом…";
    room.send("port:action", message);
  }
  function display() {
    for (const button of dialog.querySelectorAll("[data-page]")) {
      button.setAttribute("aria-pressed", String(button.dataset.page === page));
    }
    if (state) (page === "corp" ? showCorp : showOrders)(state, send);
  }
  function finish(message) {
    status.textContent = message;
    pending = body.inert = false;
  }
  open.onclick = () => {
    body.replaceChildren();
    state = null;
    dialog.showModal();
    send({ action: "list" });
  };
  dialog.onclick = event => {
    if (event.target.dataset.page) {
      page = event.target.dataset.page;
      display();
    } else if (event.target.dataset.action === "list") send({ action: "list" });
  };
  body.onsubmit = event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target));
    for (const key of ["quantity","total","id"]) if (key in data) data[key] = Number(data[key]);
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
