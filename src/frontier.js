import { ACTIVE_MODULES, SPECIES } from "../shared/frontier.js";
import { ITEMS } from "../shared/inventory.js";
import { WORLD_SIZE, travelSystems } from "../shared/world.js";
import "./frontier.css";

const sectors = new Map(travelSystems(WORLD_SIZE).map(f => [f.id, f]));
function element(tag, text, click) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (click) node.onclick = click;
  return node;
}
function quantity(value, max) {
  return Object.assign(document.createElement("input"), {
    type:"number", min:1, max, value, ariaLabel:max === 100 ? "Количество" : "Цена за лот",
  });
}
export function setupFrontier(selection, pilot, stop) {
  let room, mine, snapshot, ready = 0, ends = 0, event, lots = [], received = 0;
  const dialog = document.createElement("dialog");
  dialog.id = "frontier";
  dialog.setAttribute("aria-label","Рубеж");
  document.body.append(dialog);
  const header = element("header","");
  const info = element("section","");
  const market = element("section","");
  const status = element("small","");
  status.role = "status";
  const rows = element("div","");
  const time = element("time","");
  const send = (action, data={}) => room?.send("auction",{ action, revision:snapshot?.revision, ...data });
  function tab(auction) {
    info.hidden = auction;
    market.hidden = !auction;
    status.textContent = "";
    if (auction) send("read");
  }
  header.append(element("button","Рубеж",()=>tab(false)),element("button","Аукцион",()=>tab(true)),
    element("button","Закрыть",()=>dialog.close()));
  dialog.append(header, info, market);
  const select = document.createElement("select");
  select.ariaLabel = "Предмет со склада";
  const amount = quantity(1,100), price = quantity(10,1000000);
  const form = element("article","");
  const balance = element("strong","");
  form.append(select, amount, price, element("button","Выставить",()=>send("list",{
    item:select.value,amount:amount.valueAsNumber,price:price.valueAsNumber,
  })));
  market.append(balance,element("p","Только товары без износа. Со склада на 30 минут · количество и цена за весь лот в кредитах. Ставка резервируется до перебития или покупки. Товар поступит на склад."),
    form,element("button","Обновить",()=>send("read")),status,rows);
  function renderLots() {
    rows.replaceChildren();
    if (!lots.length) rows.append(element("p","Открытых лотов пока нет."));
    for (const lot of lots) {
      const row = element("article","");
      const clock = element("time","");
      clock.dataset.end = received + lot.seconds*1000;
      row.append(element("span",ITEMS[lot.item].name+" × "+lot.amount+" · "+lot.price+" кр."),clock);
      if (lot.mine && !lot.sold) row.append(element("button","Снять",()=>send("cancel",{id:lot.id})));
      else if (lot.mine || lot.leading) row.append(element("small",lot.mine?"Ваш лот":"Вы лидируете"));
      else {
        const bid = quantity(lot.price+Number(lot.sold),1000000);
        row.append(bid,element("button","Ставка",()=>send("bid",{id:lot.id,price:bid.valueAsNumber})));
      }
      rows.append(row);
    }
  }
  function renderInfo() {
    info.replaceChildren();
    if (event) {
      const title = element("h2",event.name+" · "+event.label+" ");
      title.append(time);
      info.append(title,element("p",event.detail));
      if (!pilot()?.landing) info.append(element("button","К вратам",()=>{
        room?.send("system:travel",event.sector);
        dialog.close();
      }));
    }
    info.append(element("h3","Охота · отдельные системы"),
      element("p","Ядра вожаков и трофеи идут на сборку модулей в мастерской. Установите модуль и нажмите Q в полёте."));
    for (const species of Object.values(SPECIES)) {
      const label = element("strong",species.name+" / "+species.boss);
      label.style.color = species.color;
      const site = sectors.get(species.sector);
      const route = element("button",sectors.get(site.entrance).label+" → "+site.label,()=>{
        room?.send("system:travel",site.id);
        dialog.close();
      });
      route.disabled = !!pilot()?.landing;
      info.append(label,document.createElement("br"),route,element("p",species.drop+" · "+species.trait));
    }
  }
  function open() {
    stop();
    header.children[1].hidden = pilot()?.landing !== "landed";
    tab(false);
    renderInfo();
    dialog.showModal();
    updateClock();
  }
  document.querySelector("#frontier-open").onclick = open;
  document.querySelector("#frontier-dock").onclick = open;
  const button = document.querySelector("#module-q");
  function activate() {
    if (!button.hidden && !button.disabled && !document.querySelector("dialog[open]"))
      room?.send("module:activate",selection() ?? "");
  }
  button.onclick = activate;
  document.addEventListener("keydown",e=>{
    if (e.code === "KeyQ" && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey &&
        !e.target.closest("input,select,textarea,[contenteditable]")) activate();
  });
  function updateClock() {
    const now = performance.now();
    const module = snapshot?.wear?.module >= 100 ? null : ACTIVE_MODULES[snapshot?.equipment?.module];
    button.hidden = !room || !module || !pilot()?.hp || !!pilot()?.landing;
    if (!button.hidden) {
      button.disabled = ready > now;
      const label = "Q · "+module[0]+(button.disabled ? " "+Math.ceil((ready-now)/1000)+" с" : "");
      if (button.textContent !== label) button.textContent = label;
    }
    if (!dialog.open) return;
    time.dataset.end = ends;
    for (const clock of dialog.querySelectorAll("time")) {
      const s = Math.max(0,Math.ceil((clock.dataset.end-now)/1000));
      clock.textContent = Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
    }
  }
  setInterval(updateClock,250);
  return {
    drawMine(ctx, originX, originY, now) {
      if (!mine) return;
      ctx.save();
      ctx.translate(originX+mine.x,originY+mine.y);
      ctx.strokeStyle = "#ffd17880";
      ctx.fillStyle = now < mine.armed ? "#aaa" : "#ffd178";
      ctx.fillRect(-4,-4,8,8);
      ctx.setLineDash([5,10]);
      ctx.beginPath();
      ctx.arc(0,0,120,0,Math.PI*2);
      ctx.stroke();
      ctx.restore();
    },
    update(data) {
      snapshot = data;
      balance.textContent = "Баланс · "+data.credits+" кр.";
      const previous = select.value;
      select.replaceChildren();
      for (const [id,stock] of Object.entries(data.stationStorage ?? {})) {
        const count = stock - (data.storageWear?.[id]?.length ?? 0);
        if (count && ITEMS[id] && !ITEMS[id].questItem) select.add(new Option(ITEMS[id].name+" × "+count,id));
      }
      if ([...select.options].some(option=>option.value === previous)) select.value = previous;
      form.hidden = !select.length;
      updateClock();
    },
    bind(next) {
      room = next;
      if (!room) {
        dialog.close();
        mine = snapshot = event = undefined;
        rows.replaceChildren();
        return;
      }
      room.onMessage("frontier:mine",data=>{
        if (room === next) mine = data && {...data,armed:performance.now()+1000};
      });
      room.onMessage("frontier:state",data=>{
        if (room !== next) return;
        ready = performance.now()+data.remaining;
        ends = performance.now()+data.duration;
        event = data.event;
        renderInfo();
        updateClock();
      });
      room.onMessage("auction:result",data=>{
        if (room !== next) return;
        status.textContent = data.error ?? (data.changed?"Готово":"");
        if (!data.lots) return;
        lots = data.lots;
        received = performance.now();
        renderLots();
        updateClock();
      });
      room.send("frontier:get");
    },
  };
}

// Radial shells with independently articulated plates, drawn only for visible creatures.
const shells = { vespid:[4,.18,1.2], ignid:[9,.23,1], phantom:[3,.5,1.15], ferrite:[6,.44,.84], devourer:[12,.15,1.1] };
export function drawShell(ctx, alien, time) {
  const {variant:v, radius:r} = alien;
  const [count,width,length] = shells[v.species];
  ctx.save();
  ctx.translate(alien.x,alien.y);
  ctx.scale(r,r);
  ctx.rotate(v.species === "vespid" ? -alien.angle : time/2600);
  if (alien.phased) ctx.globalAlpha = .24;
  ctx.strokeStyle = v.color;
  ctx.lineWidth = .035;
  const pulse = Math.sin(time/250);
  for (let i=0;i<count;i++) {
    ctx.rotate(Math.PI*2/count);
    const tip = length + .12*Math.sin(time/140+i*2);
    ctx.fillStyle = v.color+"69";
    ctx.beginPath();
    ctx.moveTo(.16,0);
    ctx.lineTo(.57,-width);
    ctx.lineTo(tip,v.species === "devourer" ? .35 : 0);
    ctx.lineTo(.54,width*.7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#132131";
    ctx.beginPath();
    ctx.moveTo(.2,0);
    ctx.lineTo(.57,-width);
    ctx.lineTo(tip,0);
    ctx.fill();
  }
  for (const [size,color] of [[.48,"#101124"],[.31+pulse*.06,v.color],[.16,alien.charging?"white":"#171929"]]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0,0,size,0,Math.PI*2);
    ctx.fill();
    ctx.stroke();
  }
  if (v.boss || v.elite) {
    ctx.setLineDash([.23,.13]);
    ctx.beginPath();
    ctx.arc(0,0,1.23,0,Math.PI*2);
    ctx.stroke();
  }
  ctx.restore();
}
