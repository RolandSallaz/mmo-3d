import {
  DELIVERY_CARGO, DELIVERY_REWARD, DELIVERY_REWARD_WEAPON, ITEMS,
  WEAPON_FITMENT_ENGINE, WEAPON_FITMENT_REWARD, hasMountedLaser,
} from "../shared/inventory.js";
import { itemIcon } from "./inventory.js";
import { createToolbarFold } from "./toolbar-fold.js";
import { enableHudDrag, keepHudWindowOnscreen } from "./hud-window.js";

const TRACKING_KEY = "mmo-quest-tracking";
const STATION = "freight-station";
const QUESTS = {
  firstDelivery: {
    title: "Первая доставка",
    description: "Заберите контейнер в космопорту Люмены и сдайте его на грузовой станции.",
    credits: DELIVERY_REWARD,
    item: DELIVERY_REWARD_WEAPON,
    start: "planet",
    acceptMessage: "quest:accept",
    submitMessage: "quest:deliver",
    submitLabel: "Сдать груз",
  },
  weaponFitment: {
    title: "Первое вооружение",
    description: "Установите лазер в ангаре, взлетите и уничтожьте Ноктила, который находится рядом со станцией. Затем вернитесь за наградой.",
    credits: WEAPON_FITMENT_REWARD,
    item: WEAPON_FITMENT_ENGINE,
    start: STATION,
    acceptMessage: "quest:fitment:accept",
    submitMessage: "quest:fitment:complete",
    submitLabel: "Получить награду",
  },
};

export function setupQuests(send, inspectItem) {
  const accept = document.querySelector("#delivery-accept");
  const submit = document.querySelector("#delivery-submit");
  const track = document.querySelector("#delivery-track");
  const tracker = document.querySelector("#quest-tracker");
  const trackerClose = document.querySelector("#quest-tracker-close");
  enableHudDrag(tracker, tracker.querySelector(".quest-window-header"));
  const trackerToggle = document.querySelector("#quests-toggle");
  const setTrackerVisibility = createToolbarFold(tracker, trackerToggle);
  const keepTrackerOnscreen = () => keepHudWindowOnscreen(tracker);
  window.addEventListener("resize", keepTrackerOnscreen);
  const trackerTitle = document.querySelector("#quest-tracker-title");
  const objective = document.querySelector("#quest-objective");
  const status = document.querySelector("#delivery-status");
  const questTab = document.querySelector("#dock-tab-quests");
  const list = [...document.querySelectorAll(".quest-list-button")];
  const layout = document.querySelector(".quest-layout");
  const empty = document.querySelector("#quest-empty");
  const title = document.querySelector("#delivery-quest-title");
  const description = document.querySelector("#quest-description");
  const route = document.querySelector("#quest-route");
  const cargo = document.querySelector("#quest-cargo");
  const credits = document.querySelector("#delivery-reward");
  const reward = document.querySelector("#delivery-reward-weapon");
  const cargoItem = document.querySelector("#delivery-cargo-item");
  cargoItem.replaceChildren(itemIcon(DELIVERY_CARGO), ITEMS[DELIVERY_CARGO].name);
  cargoItem.addEventListener("click", () => inspectItem(DELIVERY_CARGO, cargoItem));
  reward.addEventListener("click", () => inspectItem(QUESTS[selected].item, reward));

  let snapshot;
  let pending = false;
  let location;
  let selected = "firstDelivery";
  let tracking = localStorage.getItem(TRACKING_KEY) ??
    (localStorage.getItem("mmo-quest-tracking:first-delivery") === "off" ? "off" : "auto");
  let trackerAvailable = false;
  let trackerOpen = true;

  trackerClose.addEventListener("click", () => {
    trackerOpen = false;
    setTrackerVisibility(trackerAvailable, trackerOpen, true);
    trackerToggle.focus();
  });
  trackerToggle.addEventListener("click", () => {
    trackerOpen = true;
    setTrackerVisibility(trackerAvailable, trackerOpen);
    keepTrackerOnscreen();
    trackerClose.focus();
  });

  function stateFor(id) {
    if (!snapshot) return "loading";
    if (snapshot[id]) return snapshot[id];
    return id === "weaponFitment" && snapshot.firstDelivery !== "completed" ? "locked" : "available";
  }

  function trackedQuest() {
    if (tracking === "off") return;
    if (stateFor(tracking) === "accepted") return tracking;
    return Object.keys(QUESTS).find((id) => stateFor(id) === "accepted");
  }

  function currentObjective(id) {
    if (id === "firstDelivery") {
      return snapshot.cargo.includes(DELIVERY_CARGO) ? "Сдайте контейнер на грузовой станции Люмены."
        : "Выберите в ангаре корабль с контейнером.";
    }
    if (!hasMountedLaser(snapshot)) return "Установите лазер в оружейный слот активного корабля.";
    if (snapshot.weaponFitmentAlienDefeated) return "Вернитесь на грузовую станцию за наградой.";
    return "Выберите Ноктила и нажмите Пробел, чтобы открыть огонь.";
  }

  function updateTracker() {
    const tracked = trackedQuest();
    const active = stateFor(selected) === "accepted";
    const selectedTracked = selected === tracked;
    track.hidden = !active;
    track.setAttribute("aria-pressed", String(active && selectedTracked));
    track.textContent = selectedTracked ? "Не отслеживать" : "Отслеживать";
    trackerTitle.hidden = !tracked;
    trackerTitle.textContent = tracked ? QUESTS[tracked].title : "";
    objective.textContent = tracked ? currentObjective(tracked) : "Нет отслеживаемого квеста.";
    keepTrackerOnscreen();
  }

  function render() {
    const wasSubmitting = document.activeElement === submit;
    const atStation = location === STATION;
    const hasSpace = snapshot?.cargo.includes(null);
    const visible = Object.keys(QUESTS).filter((id) => stateFor(id) !== "completed");
    const selectedChanged = !visible.includes(selected);
    if (selectedChanged) selected = visible[0];
    layout.hidden = visible.length === 0;
    empty.hidden = visible.length > 0;

    for (const button of list) {
      const id = button.dataset.quest;
      const entryState = stateFor(id);
      button.parentElement.hidden = entryState === "completed";
      if (button.parentElement.hidden) continue;
      const label = button.querySelector(".quest-state");
      label.dataset.state = entryState;
      label.textContent = {
        loading: "Загрузка", locked: "После первой доставки", available: "Доступен",
        accepted: id === "firstDelivery" ? "В пути" : "В работе",
      }[entryState];
      button.setAttribute("aria-current", String(id === selected));
    }

    questTab.toggleAttribute("data-quest-alert", atStation
      ? ["available", "accepted"].includes(stateFor("weaponFitment")) || stateFor("firstDelivery") === "accepted"
      : location === "planet" && stateFor("firstDelivery") === "available" && hasSpace);
    if (!selected) {
      updateTracker();
      return;
    }
    if (selectedChanged && wasSubmitting) list.find((button) => button.dataset.quest === selected)?.focus();

    const quest = QUESTS[selected];
    const state = stateFor(selected);
    const delivery = selected === "firstDelivery";
    const ready = delivery ? snapshot?.cargo.includes(DELIVERY_CARGO)
      : snapshot?.weaponFitmentAlienDefeated && hasMountedLaser(snapshot);
    const canAccept = state === "available" && location === quest.start && (!delivery || hasSpace);
    const canSubmit = state === "accepted" && atStation && ready && (delivery || hasSpace);
    title.textContent = quest.title;
    description.textContent = quest.description;
    route.hidden = !delivery;
    cargo.hidden = !delivery;
    credits.textContent = quest.credits.toLocaleString("ru-RU");
    if (reward.dataset.item !== quest.item) {
      reward.dataset.item = quest.item;
      reward.replaceChildren(itemIcon(quest.item), ITEMS[quest.item].name);
    }
    accept.hidden = state !== "available" || location !== quest.start;
    accept.disabled = pending || !canAccept;
    submit.hidden = state !== "accepted" || !atStation;
    submit.disabled = pending || !canSubmit;
    submit.textContent = quest.submitLabel;

    if (state === "loading") status.textContent = "Загружаем контракты…";
    else if (state === "locked") status.textContent = "Сначала завершите «Первую доставку».";
    else if (state === "available") {
      status.textContent = location !== quest.start ? (delivery
        ? "Возьмите контракт в космопорту Люмены." : "Возьмите задание на грузовой станции Люмены.")
        : delivery && !hasSpace ? "Освободите один слот в грузовом отсеке." : "";
    } else if (!delivery && atStation && ready && !hasSpace) {
      status.textContent = "Освободите один слот в грузовом отсеке для двигателя.";
    } else if (atStation && ready) {
      status.textContent = delivery ? "Контейнер готов к передаче." : "Ноктил повержен. Можно получить награду.";
    } else {
      status.textContent = currentObjective(selected);
    }
    updateTracker();
  }

  function update(next) {
    snapshot = next;
    pending = false;
    if (!snapshot) selected = "firstDelivery";
    render();
  }

  function request(type, button) {
    if (!snapshot || pending || button.disabled || button.hidden) return;
    pending = true;
    button.disabled = true;
    send(type, { revision: snapshot.revision });
  }

  for (const button of list) button.addEventListener("click", () => {
    if (pending) return;
    selected = button.dataset.quest;
    render();
  });
  track.addEventListener("click", () => {
    if (stateFor(selected) !== "accepted") return;
    tracking = selected === trackedQuest() ? "off" : selected;
    localStorage.setItem(TRACKING_KEY, tracking);
    updateTracker();
  });
  accept.addEventListener("click", () => request(QUESTS[selected].acceptMessage, accept));
  submit.addEventListener("click", () => request(QUESTS[selected].submitMessage, submit));
  update(undefined);

  return {
    update,
    setTrackerAvailable(available) {
      if (trackerAvailable === available) return;
      trackerAvailable = available;
      setTrackerVisibility(trackerAvailable, trackerOpen);
      keepTrackerOnscreen();
    },
    setLocation(next) {
      if (location === next) return;
      location = next;
      render();
    },
    showError(message) {
      if (!pending) return;
      pending = false;
      render();
      status.textContent = message;
    },
  };
}
