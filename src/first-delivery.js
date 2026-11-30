import { DELIVERY_CARGO, DELIVERY_REWARD, DELIVERY_REWARD_WEAPON, ITEMS } from "../shared/inventory.js";
import { itemIcon } from "./inventory.js";

export function setupFirstDelivery(send, inspectItem) {
  const accept = document.querySelector("#delivery-accept");
  const submit = document.querySelector("#delivery-submit");
  const status = document.querySelector("#delivery-status");
  const questState = document.querySelector("#delivery-quest-state");
  const questTab = document.querySelector("#dock-tab-quests");
  document.querySelector("#delivery-reward").textContent = DELIVERY_REWARD.toLocaleString("ru-RU");
  for (const [selector, item] of [["#delivery-cargo-item", DELIVERY_CARGO], ["#delivery-reward-weapon", DELIVERY_REWARD_WEAPON]]) {
    const button = document.querySelector(selector);
    button.replaceChildren(itemIcon(item), ITEMS[item].name);
    button.addEventListener("click", () => inspectItem(item, button));
  }
  let snapshot;
  let pending = false;
  let atStation = false;

  function update(next) {
    snapshot = next;
    pending = false;
    const state = snapshot?.firstDelivery;
    const hasSpace = snapshot?.cargo.includes(null);
    const hasCargo = snapshot?.cargo.includes(DELIVERY_CARGO);
    const canAccept = Boolean(snapshot && !state && hasSpace);
    questTab.toggleAttribute("data-quest-alert", atStation ? state === "accepted" : canAccept);
    questState.dataset.state = state ?? "";
    questState.textContent = !snapshot ? "Загрузка" : state === "completed" ? "Завершён" :
      state === "accepted" ? "В пути" : "Доступен";
    accept.hidden = atStation || Boolean(state);
    submit.hidden = !atStation || state !== "accepted";
    accept.disabled = !canAccept;
    submit.disabled = state !== "accepted" || !hasCargo;
    if (!snapshot) {
      status.textContent = "Загружаем контракт…";
    } else if (state === "completed") {
      status.textContent = "Груз принят. Награда получена.";
    } else if (state === "accepted") {
      status.textContent = !atStation ? "Контракт принят. Взлетите и нажмите на грузовую станцию для стыковки." : hasCargo
        ? "Контейнер готов к передаче."
        : "Контейнера нет в отсеке активного корабля. Проверьте корабли в ангаре.";
    } else {
      status.textContent = atStation ? "Контракт на доставку можно взять в космопорту Люмены."
        : hasSpace ? "" : "Освободите один слот в грузовом отсеке.";
    }
  }

  function request(type, button) {
    if (!snapshot || pending || button.disabled || button.hidden) return;
    pending = true;
    button.disabled = true;
    send(type, { revision: snapshot.revision });
  }

  accept.addEventListener("click", () => request("quest:accept", accept));
  submit.addEventListener("click", () => request("quest:deliver", submit));
  update(undefined);

  return {
    update,
    setDock(station) {
      atStation = station;
      update(snapshot);
    },
    showError(message) {
      if (!pending) return;
      update(snapshot);
      status.textContent = message;
    },
  };
}
