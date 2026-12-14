import { ITEMS } from "../shared/inventory.js";
import { cargoAmount, LINK_RANGE, outpostReward } from "../shared/outposts.js";

const arms = { solar: 4, ice: 6, forge: 3, yard: 2, coil: 5, bio: 7, relay: 8 };

function hexagon(ctx, radius) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    ctx.lineTo(Math.sin(a) * radius, Math.cos(a) * radius);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

export function drawOutpost(ctx, site, x, y, time, map = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = site.color;
  ctx.lineWidth = 2;
  ctx.fillStyle = "#071422";
  if (!map) {
    ctx.save();
    const glow = ctx.createRadialGradient(0, 0, 12, 0, 0, 78);
    glow.addColorStop(0, site.color);
    glow.addColorStop(1, "transparent");
    ctx.fillStyle = glow;
    ctx.globalAlpha = .38;
    ctx.fillRect(-78, -78, 156, 156);
    ctx.restore();
    ctx.save();
    ctx.rotate(site.angle + time * .00012);
    ctx.lineWidth = 1;
    const count = arms[site.type];
    for (let i = 0; i < count; i++) {
      ctx.rotate(2 * Math.PI / count);
      ctx.fillStyle = "#263b53";
      ctx.fillRect(10, -4, 33, 8);
      ctx.fillStyle = "#102236";
      ctx.beginPath();
      if (site.type === "bio") ctx.ellipse(36, 0, 16, 10, 0, 0, 2 * Math.PI);
      else if (site.type === "coil") ctx.arc(38, 0, 13, 0, 2 * Math.PI);
      else if (site.type === "ice") {
        ctx.moveTo(20, 0);
        ctx.lineTo(32, -10);
        ctx.lineTo(55, 0);
        ctx.lineTo(32, 10);
        ctx.closePath();
      } else {
        const half = site.type === "yard" ? 36 : site.type === "relay" ? 5 : 18;
        ctx.rect(29, -half, 16, half * 2);
        for (let j = 1; j < 4; j++) {
          ctx.moveTo(29, half * (j / 2 - 1));
          ctx.lineTo(45, half * (j / 2 - 1));
        }
      }
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = site.color;
      ctx.fillRect(34, -2, 6, 4);
    }
    ctx.rotate(-time * .0006);
    ctx.setLineDash([16, 14]);
    ctx.beginPath();
    ctx.arc(0, 0, 58, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.restore();
    ctx.font = "600 13px system-ui";
    ctx.textAlign = "center";
    ctx.strokeStyle = "#06101e";
    ctx.lineWidth = 4;
    ctx.strokeText(site.name, 0, 77);
    ctx.fillStyle = "#eafaff";
    ctx.fillText(site.name, 0, 77);
    ctx.strokeStyle = site.color;
    ctx.lineWidth = 2;
    ctx.fillStyle = "#071422";
  }
  hexagon(ctx, map ? 8 : 18);
  ctx.fillStyle = site.color;
  hexagon(ctx, map ? 1.5 : 7 + 2 * Math.sin(time / 420));
  ctx.restore();
}

export function setupOutposts(getShip, send, travel) {
  const panel = document.querySelector("#outpost-panel");
  const button = panel.querySelector("#outpost-action");
  const cost = panel.querySelector("p[data-cost]");
  let site, inventory, pending, timer, collecting;

  function nearby() {
    const ship = getShip();
    return ship?.hp && !ship.landing && Math.hypot(ship.x - site.x, ship.y - site.y) <= LINK_RANGE;
  }

  function refresh() {
    if (!site) return;
    const missing = Object.entries(site.needs ?? {}).some(([id, n]) => cargoAmount(inventory, id) < n);
    const proof = inventory?.trophies?.[site.trophy] ?? 0;
    const remaining = Math.ceil(((inventory?.outpostTimers?.[site.sector] ?? 0) - Date.now()) / 1000);
    const close = nearby();
    collecting = Boolean(close && inventory && remaining <= 0 && !missing && (!site.trophy || proof));
    const action = site.trophy ? "Передать данные" : site.needs ? "Обменять" : "Забрать припасы";
    const text = pending ? "Передача…" : !close ? (getShip()?.landing === "landed" ? "Взлететь и лететь" : "Проложить курс")
      : !inventory ? "Проверка трюма…" : remaining > 0 ? `Повтор через ${remaining} с`
      : missing ? "Не хватает материалов" : site.trophy && !proof ? "Нужна победа в секторе" : action;
    if (button.textContent !== text) button.textContent = text;
    button.disabled = Boolean(pending || (close && !collecting));
  }

  function render() {
    if (!site) return;
    cost.textContent = site.trophy ? `${site.proof} · подтверждений ${inventory?.trophies?.[site.trophy] ?? 0}/1`
      : site.needs ? "Трюм · " + Object.entries(site.needs).map(([id, n]) =>
        `${ITEMS[id].name} ${cargoAmount(inventory, id)}/${n}`).join(" · ") : "Бесплатная выдача";
    refresh();
  }

  function close() {
    clearInterval(timer);
    site = undefined;
    panel.hidden = true;
  }
  panel.querySelector("[data-close]").onclick = close;
  button.onclick = () => {
    if (!site || pending) return;
    if (!nearby()) {
      if (travel(site)) close();
      return;
    }
    // Require a second click if the ship arrived while the course button was visible.
    const confirmed = collecting;
    refresh();
    if (!confirmed || !collecting) return;
    pending = true;
    send("outpost:use", { id: site.id, revision: inventory.revision });
    refresh();
  };
  return {
    open(target) {
      close();
      site = target;
      panel.style.setProperty("--signal", site.color);
      panel.querySelector("strong").textContent = site.name;
      panel.querySelector("[data-story]").textContent = site.story;
      panel.querySelector("[data-reward]").textContent = outpostReward(site);
      panel.querySelector("small").textContent = `Доступно раз в ${site.minutes} мин · связь до ${LINK_RANGE} м`;
      panel.hidden = false;
      render();
      timer = setInterval(refresh, 500);
      send("inventory:get");
    },
    update(snapshot) { inventory = snapshot; render(); },
    result() { pending = false; refresh(); },
    reset() { close(); pending = false; inventory = undefined; },
  };
}
