import {
  ARID_REWARD_WEAPON, DELIVERY_CARGO, DELIVERY_REWARD, DELIVERY_REWARD_ENGINE, ITEMS,
  QUEST_NOCTIL_COUNT, strizhObjectivesComplete, WEAPON_FITMENT_REWARD, hasMountedLaser,
} from "../shared/inventory.js";
import { itemIcon, courierReward } from "./inventory.js";
import { createToolbarFold } from "./toolbar-fold.js";
import { enableHudDrag, enableHudResize, keepHudWindowOnscreen } from "./hud-window.js";

const STATION = "freight-station";
const ARID = "arid";
const LOCATIONS = { planet: "Космопорт Люмены", [STATION]: "Грузовая станция Люмены", [ARID]: "Космопорт Арида" };
const QUESTS = {
  firstDelivery: {
    title: "Первая доставка",
    description: "Заберите контейнер, взлетите с Люмены и сдайте груз на грузовой станции. За доставку вы получите двигатель.",
    credits: DELIVERY_REWARD,
    item: DELIVERY_REWARD_ENGINE,
    start: "planet",
    finish: STATION,
    acceptMessage: "quest:accept",
    submitMessage: "quest:deliver",
    submitLabel: "Сдать груз",
  },
  aridFlight: {
    title: "Курс на Арид",
    description: "Установите двигатель в ангаре грузовой станции. Арид находится на внутренней орбите, ближе к Веспару, чем Люмена. Выберите Арид на большой карте, чтобы начать заход на посадку. В космопорту вам выдадут лазер.",
    item: ARID_REWARD_WEAPON,
    start: STATION,
    finish: ARID,
    requires: "firstDelivery",
    acceptMessage: "quest:arid:accept",
    submitMessage: "quest:arid:complete",
    submitLabel: "Получить лазер",
  },
  weaponFitment: {
    title: "Испытание лазера",
    description: "Установите лазер в ангаре Арида. Пройдите через космические врата в Дальний пояс, уничтожьте астероид в метеоритном поле и вернитесь на Арид за наградой.",
    credits: WEAPON_FITMENT_REWARD,
    start: ARID,
    finish: ARID,
    requires: "aridFlight",
    acceptMessage: "quest:fitment:accept",
    submitMessage: "quest:fitment:complete",
    submitLabel: "Получить награду",
  },
  materialsQuest: {
    title: "Испытание для «Стрижа»",
    description: "Уничтожьте один астероид и двух Ноктилов в Дальнем поясе, затем вернитесь на Арид. Награда — корабль «Стриж С‑2» в ангаре.",
    start: ARID,
    finish: ARID,
    requires: "weaponFitment",
    item: courierReward.id,
    acceptMessage: "quest:materials:accept",
    submitMessage: "quest:materials:complete",
    submitLabel: "Получить корабль",
  },
};

export function setupQuests(send, inspectItem, showPlanetOnMap) {
  const accept = document.querySelector("#delivery-accept");
  const submit = document.querySelector("#delivery-submit");
  const tracker = document.querySelector("#quest-tracker");
  const trackerClose = document.querySelector("#quest-tracker-close");
  enableHudDrag(tracker, tracker.querySelector(".quest-window-header"));
  enableHudResize(tracker, tracker.querySelector("#quest-tracker-resize"));
  const trackerToggle = document.querySelector("#quests-toggle");
  const setTrackerVisibility = createToolbarFold(tracker, trackerToggle);
  const keepTrackerOnscreen = () => keepHudWindowOnscreen(tracker);
  window.addEventListener("resize", keepTrackerOnscreen);
  const trackerList = document.querySelector("#quest-tracker-list");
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
  const reward = document.querySelector("#delivery-reward-item");

  const cargoItem = document.querySelector("#delivery-cargo-item");
  cargoItem.replaceChildren(itemIcon(DELIVERY_CARGO), ITEMS[DELIVERY_CARGO].name);
  cargoItem.addEventListener("click", () => inspectItem(DELIVERY_CARGO, cargoItem));
  reward.addEventListener("click", () => inspectItem(QUESTS[selected].item, reward));

  let snapshot;
  let pending = false;
  let location;
  let selected = "firstDelivery";
  let tracking;
  let trackerAvailable = false;
  let trackerOpen = true;
  const trackerEntries = new Map(Object.entries(QUESTS).map(([id, quest]) => {
    const entry = document.createElement("div");
    entry.hidden = true;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "console-action";
    button.textContent = quest.title;
    button.addEventListener("click", () => {
      if (stateFor(id) !== "accepted") return;
      tracking = id;
      updateTracker();
      showQuestPlanet(id);
    });
    const steps = document.createElement("ol");
    steps.className = "quest-steps";
    steps.setAttribute("aria-label", `Задачи квеста «${quest.title}»`);
    entry.append(button, steps);
    trackerList.append(entry);
    return [id, { entry, button, steps }];
  }));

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
    const quest = Object.hasOwn(QUESTS, id) ? QUESTS[id] : undefined;
    if (!quest) return;
    if (!snapshot) return quest.requires ? "locked" : "loading";
    if (snapshot[id] !== "completed" && quest.requires && snapshot[quest.requires] !== "completed") return "locked";
    if (snapshot[id]) return snapshot[id];
    return "available";
  }

  function questMapTarget(id) {
    if (stateFor(id) !== "accepted") return undefined;
    if (id === "materialsQuest") return strizhObjectivesComplete(snapshot) ? ARID : "frontier:field";
    if (id === "weaponFitment") return snapshot.weaponFitmentAsteroidDestroyed ? ARID : "frontier:field";
    return QUESTS[id].finish;
  }

  function showQuestPlanet(id) {
    const target = questMapTarget(id);
    if (target) showPlanetOnMap(target);
  }

  function currentObjective(id) {
    if (id === "firstDelivery") {
      return snapshot.cargo.includes(DELIVERY_CARGO) ? "Сдайте контейнер на грузовой станции Люмены."
        : "Выберите в ангаре корабль с контейнером.";
    }
    if (id === "aridFlight") {
      return snapshot.equipment.engine || snapshot.aridWeaponReplacement ? "Приземлитесь на Ариде и получите лазер в космопорту."
        : "Установите двигатель в ангаре.";
    }
    if (id === "materialsQuest") {
      return strizhObjectivesComplete(snapshot) ? "Вернитесь на Арид за кораблём."
        : "Уничтожьте один астероид и двух Ноктилов в Дальнем поясе.";
    }
    if (!hasMountedLaser(snapshot)) return "Установите лазер в оружейный слот активного корабля.";
    if (snapshot.weaponFitmentAsteroidDestroyed) return "Вернитесь на Арид за наградой.";
    return "Уничтожьте астероид в Дальнем поясе. Выберите его и нажмите Пробел, чтобы открыть огонь.";
  }

  function trackerSteps(id) {
    if (id === "firstDelivery") {
      return [
        ["Взять груз на активный корабль", snapshot.cargo.includes(DELIVERY_CARGO)],
        ["Прилететь на грузовую станцию", location === STATION],
      ];
    }
    if (id === "aridFlight") {
      if (snapshot.aridWeaponReplacement) return [["Прилететь на Арид", location === ARID]];
      return [
        ["Установить двигатель", Boolean(snapshot.equipment.engine)],
        ["Прилететь на Арид", location === ARID],
      ];
    }
    if (id === "materialsQuest") {
      return [
        ["Уничтожить астероид в Дальнем поясе", Boolean(snapshot.materialsQuestAsteroidDestroyed)],
        [`Уничтожить Ноктилов — ${snapshot.materialsQuestNoctils ?? 0}/${QUEST_NOCTIL_COUNT}`, snapshot.materialsQuestNoctils >= QUEST_NOCTIL_COUNT],
        ["Вернуться на Арид", strizhObjectivesComplete(snapshot) && location === ARID],
      ];
    }
    const destroyed = Boolean(snapshot.weaponFitmentAsteroidDestroyed);
    return [
      ["Установить лазер", hasMountedLaser(snapshot)],
      ["Уничтожить астероид в Дальнем поясе", destroyed],
      ["Вернуться на Арид", destroyed && location === ARID],
    ];
  }

  function renderTrackerSteps(steps, tasks) {
    const next = tasks.findIndex(([, completed]) => !completed);
    const rows = tasks.map(([label, completed], index) => {
      const row = document.createElement("li");
      row.dataset.state = completed ? "complete" : index === next ? "current" : "pending";
      if (index === next) row.setAttribute("aria-current", "step");
      if (completed) row.setAttribute("aria-label", `${label} — выполнено`);
      const marker = document.createElement("span");
      marker.className = "quest-step-marker";
      marker.setAttribute("aria-hidden", "true");
      marker.textContent = completed ? "✓" : "";
      row.append(marker, label);
      return row;
    });
    steps.replaceChildren(...rows);
  }

  function updateTracker() {
    if (stateFor(tracking) !== "accepted") tracking = Object.keys(QUESTS).find(id => stateFor(id) === "accepted");
    let hasActive = false;
    for (const [id, { entry, button, steps }] of trackerEntries) {
      const active = stateFor(id) === "accepted";
      entry.hidden = !active;
      button.setAttribute("aria-pressed", String(id === tracking));
      if (active) renderTrackerSteps(steps, trackerSteps(id));
      hasActive ||= active;
    }
    trackerList.hidden = !hasActive;
    objective.hidden = hasActive;
    keepTrackerOnscreen();
  }

  function render() {
    const wasSubmitting = document.activeElement === submit;
    const hasSpace = snapshot?.cargo.includes(null);
    const visible = Object.keys(QUESTS).filter((id) => {
      const state = stateFor(id);
      return state !== "completed" && state !== "locked";
    });
    const selectedChanged = !visible.includes(selected);
    if (selectedChanged) selected = visible[0];
    layout.hidden = visible.length === 0;
    empty.hidden = visible.length > 0;

    for (const button of list) {
      const id = button.dataset.quest;
      const entryState = stateFor(id);
      button.parentElement.hidden = !visible.includes(id);
      if (button.parentElement.hidden) continue;
      const label = button.querySelector(".quest-state");
      label.dataset.state = entryState;
      label.textContent = {
        loading: "Загрузка", available: "Доступен",
        accepted: id === "weaponFitment" ? "В работе" : "В пути",
      }[entryState];
      button.setAttribute("aria-current", String(id === selected));
    }

    questTab.toggleAttribute("data-quest-alert", visible.some((id) =>
      (stateFor(id) === "available" && location === QUESTS[id].start) ||
      (stateFor(id) === "accepted" && location === QUESTS[id].finish)));
    if (!selected) {
      updateTracker();
      return;
    }
    if (selectedChanged && wasSubmitting) list.find((button) => button.dataset.quest === selected)?.focus();

    const quest = QUESTS[selected];
    const state = stateFor(selected);
    const delivery = selected === "firstDelivery";
    const flight = selected === "aridFlight";
    const needsCargoSlot = delivery || (flight && snapshot?.aridEngineReplacement);
    const atFinish = location === quest.finish;
    const ready = delivery ? snapshot?.cargo.includes(DELIVERY_CARGO)
      : flight ? snapshot?.equipment.engine || snapshot?.aridWeaponReplacement
      : selected === "materialsQuest" ? strizhObjectivesComplete(snapshot)
      : snapshot?.weaponFitmentAsteroidDestroyed && hasMountedLaser(snapshot);
    const canAccept = state === "available" && location === quest.start && (!needsCargoSlot || hasSpace);
    const canSubmit = state === "accepted" && atFinish && ready && (!flight || hasSpace);
    title.textContent = quest.title;
    description.textContent = quest.description;
    route.hidden = quest.start === quest.finish;
    route.children[0].textContent = LOCATIONS[quest.start];
    route.children[1].textContent = LOCATIONS[quest.finish];
    cargo.hidden = !delivery;
    credits.hidden = !quest.credits;
    credits.textContent = quest.credits?.toLocaleString("ru-RU") ?? "";


    reward.hidden = !quest.item;
    reward.setAttribute("aria-controls", quest.item === courierReward.id ? "reward-ship-inspector" : "item-menu");
    if (quest.item === courierReward.id) reward.setAttribute("aria-haspopup", "dialog");
    else reward.removeAttribute("aria-haspopup");
    if (quest.item && reward.dataset.item !== quest.item) {
      reward.dataset.item = quest.item;
      reward.replaceChildren(itemIcon(quest.item), (quest.item === courierReward.id ? courierReward : ITEMS[quest.item]).name);
    }
    accept.hidden = state !== "available" || location !== quest.start;
    accept.disabled = pending || !canAccept;
    submit.hidden = state !== "accepted" || !atFinish;
    submit.disabled = pending || !canSubmit;
    submit.textContent = quest.submitLabel;

    if (state === "loading") status.textContent = "Загружаем контракты…";
    else if (state === "available") {
      status.textContent = location !== quest.start ? `Место выдачи: ${LOCATIONS[quest.start]}.`
        : needsCargoSlot && !hasSpace ? "Освободите один слот в грузовом отсеке."
        : flight && snapshot?.aridEngineReplacement ? "При принятии задания станция выдаст двигатель взамен утерянного." : "";
    } else if (flight && atFinish && ready && !hasSpace) {
      status.textContent = "Освободите один слот в трюме для лазера.";
    } else if (atFinish && ready) {
      status.textContent = delivery ? "Контейнер готов к передаче."
        : flight ? "Двигатель установлен. Заберите лазер." : "Астероид уничтожен. Можно получить награду.";
    } else {
      status.textContent = currentObjective(selected);
    }
    updateTracker();
  }

  function update(next) {
    const newActive = Object.keys(QUESTS).find(id => next?.[id] === "accepted" && snapshot?.[id] !== "accepted");
    snapshot = next;
    if (newActive && stateFor(newActive) === "accepted") {
      tracking = newActive;
      trackerOpen = true;
      setTrackerVisibility(trackerAvailable, trackerOpen);
    }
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
    showQuestPlanet(selected);
  });
  accept.addEventListener("click", () => request(QUESTS[selected].acceptMessage, accept));
  submit.addEventListener("click", () => request(QUESTS[selected].submitMessage, submit));
  update(undefined);

  return {
    get mapTarget() {
      if (tracking) return questMapTarget(tracking);
      return Object.keys(QUESTS).map(questMapTarget).find(Boolean);
    },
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
