import {
  ARID_REWARD_WEAPON, DELIVERY_CARGO, DELIVERY_REWARD_ENGINE, ITEMS,
  QUEST_NOCTIL_COUNT, strizhObjectivesComplete, WEAPON_FITMENT_REWARD, hasMountedLaser,
} from "../shared/inventory.js";
import {
  CONTRACT_CARGO, DELIVERY_LOADS, DELIVERY_PORTS, FIRST_DELIVERY, deliveryFine, deliveryTerms,
} from "../shared/delivery-contracts.js";
import { itemIcon, courierReward } from "./inventory.js";
import { createToolbarFold } from "./toolbar-fold.js";
import { enableHudDrag, enableHudResize, keepHudWindowOnscreen } from "./hud-window.js";

const STATION = FIRST_DELIVERY.finish;
const ARID = "arid";
const locationName = (id) => DELIVERY_PORTS[id].name;
const formatNumber = new Intl.NumberFormat("ru-RU");
const QUESTS = {
  firstDelivery: {
    title: "Первая доставка",
    description: "Заберите контейнер, взлетите с Люмены и сдайте груз на грузовой станции. За доставку вы получите двигатель.",
    ...FIRST_DELIVERY,
    item: DELIVERY_REWARD_ENGINE,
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

export function setupQuests(send, inspectItem, showPlanetOnMap, showNotice) {
  const accept = document.querySelector("#delivery-accept");
  const submit = document.querySelector("#delivery-submit");
  const cancel = document.querySelector("#delivery-cancel");
  const showMap = document.querySelector("#delivery-map");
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
  const failureNotice = document.querySelector("#delivery-failure");
  const questTab = document.querySelector("#dock-tab-quests");
  const list = document.querySelector(".quest-list");
  const buttons = new Map([...list.querySelectorAll(".quest-list-button")].map((button) => [button.dataset.quest, button]));
  const sideQuests = new Map();
  const questFor = (id) => sideQuests.get(id) ?? QUESTS[id];
  const questIds = () => [...Object.keys(QUESTS), ...sideQuests.keys()];
  const layout = document.querySelector(".quest-layout");
  const empty = document.querySelector("#quest-empty");
  const title = document.querySelector("#delivery-quest-title");
  const description = document.querySelector("#quest-description");
  const route = document.querySelector("#quest-route");
  const origin = document.querySelector("#delivery-origin");
  const destination = document.querySelector("#delivery-destination");
  const cargo = document.querySelector("#quest-cargo");
  const distance = document.querySelector("#delivery-distance");
  const fine = document.querySelector("#delivery-fine");
  const distanceCard = document.querySelector("#quest-distance");
  const fineCard = document.querySelector("#quest-fine");
  const credits = document.querySelector("#delivery-reward");
  const reward = document.querySelector("#delivery-reward-item");

  const cargoItem = document.querySelector("#delivery-cargo-item");
  cargoItem.addEventListener("click", () => inspectItem(cargoItem.dataset.item, cargoItem));
  reward.addEventListener("click", () => inspectItem(questFor(selected).item, reward));

  let snapshot;
  let pending = false;
  let pendingAction;
  let location;
  let selected = "firstDelivery";
  let tracking;
  let trackerAvailable = false;
  let trackerOpen = true;
  const trackerEntries = new Map();
  function addTrackerEntry(id, quest) {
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
    trackerEntries.set(id, { entry, button, steps });
  }
  for (const [id, quest] of Object.entries(QUESTS)) addTrackerEntry(id, quest);

  function syncDeliveryEntries() {
    const contracts = snapshot?.deliveryContract ? [snapshot.deliveryContract] : snapshot?.deliveryOffers ?? [];
    const ids = contracts.map(({ id }) => `delivery:${id}`);
    if (ids.length === sideQuests.size && ids.every((id) => sideQuests.has(id))) return;
    for (const id of sideQuests.keys()) {
      buttons.get(id).parentElement.remove();
      buttons.delete(id);
      trackerEntries.get(id).entry.remove();
      trackerEntries.delete(id);
    }
    sideQuests.clear();
    for (const [index, contract] of contracts.entries()) {
      const id = ids[index];
      const load = DELIVERY_LOADS[contract.load];
      const quest = {
        title: load,
        description: "Заберите опломбированный контейнер и передайте его получателю в порту назначения.",
        start: contract.start,
        finish: contract.finish,
        credits: contract.credits,
        distance: contract.distance ?? deliveryTerms(contract.start, contract.finish).distance,
        contract,
        acceptMessage: "delivery:accept",
        submitMessage: "delivery:complete",
        submitLabel: "Сдать груз",
      };
      sideQuests.set(id, quest);
      const row = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "quest-list-button";
      button.dataset.quest = id;
      const title = document.createElement("strong");
      title.textContent = quest.title;
      const label = document.createElement("span");
      label.className = "quest-state";
      const terms = document.createElement("span");
      terms.className = "quest-list-terms";
      terms.textContent = `${locationName(quest.finish)} · ${formatNumber.format(quest.credits)} кр.`;
      button.append(title, terms, label);
      row.append(button);
      list.append(row);
      buttons.set(id, button);
      addTrackerEntry(id, quest);
    }
  }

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
    if (sideQuests.has(id)) {
      const { contract } = sideQuests.get(id);
      if (snapshot.deliveryContract?.id === contract.id) return "accepted";
      return location === contract.start ? "available" : "locked";
    }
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
    return questFor(id).finish;
  }

  function showQuestPlanet(id) {
    const target = questMapTarget(id);
    if (target) showPlanetOnMap(target);
  }

  function currentObjective(id) {
    if (sideQuests.has(id)) {
      if (!snapshot.cargo.includes(CONTRACT_CARGO)) return "Выберите в ангаре корабль с контейнером.";
      return `Доставьте контейнер в порт «${locationName(questFor(id).finish)}».`;
    }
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
    if (sideQuests.has(id)) {
      const { finish } = questFor(id);
      const loaded = snapshot.cargo.includes(CONTRACT_CARGO);
      return [
        ["Взять контейнер на активный корабль", loaded],
        [`Прибыть в порт «${locationName(finish)}»`, location === finish && loaded],
        ["Передать груз получателю", false],
      ];
    }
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
    if (stateFor(tracking) !== "accepted") tracking = questIds().find(id => stateFor(id) === "accepted");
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
    const visible = questIds().filter((id) => {
      const state = stateFor(id);
      return state !== "completed" && state !== "locked";
    });
    const selectedChanged = !visible.includes(selected);
    if (selectedChanged) selected = visible[0];
    layout.hidden = visible.length === 0;
    empty.hidden = visible.length > 0;

    for (const [id, button] of buttons) {
      const entryState = stateFor(id);
      button.parentElement.hidden = !visible.includes(id);
      if (button.parentElement.hidden) continue;
      const label = button.querySelector(".quest-state");
      label.dataset.state = entryState;
      label.textContent = {
        loading: "Загрузка", available: "Доступен",
        accepted: id === "weaponFitment" ? "В работе" : "В пути",
        failed: "Провален",
      }[entryState];
      button.setAttribute("aria-current", String(id === selected));
    }

    questTab.toggleAttribute("data-quest-alert", visible.some((id) =>
      (["available", "failed"].includes(stateFor(id)) && location === questFor(id).start) ||
      (stateFor(id) === "accepted" && location === questFor(id).finish)));
    if (!selected) {
      updateTracker();
      return;
    }
    if (selectedChanged && wasSubmitting) buttons.get(selected)?.focus();

    const quest = questFor(selected);
    const state = stateFor(selected);
    const side = Boolean(quest.contract);
    const delivery = selected === "firstDelivery" || side;
    const cargoId = side ? CONTRACT_CARGO : DELIVERY_CARGO;
    const flight = selected === "aridFlight";
    const needsCargoSlot = delivery || (flight && snapshot?.aridEngineReplacement);
    const atFinish = location === quest.finish;
    const ready = delivery ? snapshot?.cargo.includes(cargoId)
      : flight ? snapshot?.equipment.engine || snapshot?.aridWeaponReplacement
      : selected === "materialsQuest" ? strizhObjectivesComplete(snapshot)
      : snapshot?.weaponFitmentAsteroidDestroyed && hasMountedLaser(snapshot);
    const isOffer = state === "available" || state === "failed";
    const canAccept = isOffer && location === quest.start && (!needsCargoSlot || hasSpace);
    const canSubmit = state === "accepted" && atFinish && ready && (!flight || hasSpace);
    title.textContent = quest.title;
    description.textContent = quest.description;
    route.hidden = quest.start === quest.finish;
    origin.textContent = locationName(quest.start);
    destination.textContent = locationName(quest.finish);
    cargo.hidden = !delivery;
    distanceCard.hidden = !delivery;
    fineCard.hidden = !side;
    if (delivery) distance.textContent = `${formatNumber.format(quest.distance)} ед.`;
    if (side) fine.textContent = `${formatNumber.format(deliveryFine(quest.credits))} кр.`;
    if (delivery && cargoItem.dataset.item !== cargoId) {
      cargoItem.dataset.item = cargoId;
      cargoItem.replaceChildren(itemIcon(cargoId), ITEMS[cargoId].name);
    }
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
    accept.hidden = !isOffer || location !== quest.start;
    accept.disabled = pending || !canAccept;
    accept.textContent = state === "failed" ? "Взять заново" : "Принять задание";
    submit.hidden = state !== "accepted" || !atFinish;
    submit.disabled = pending || !canSubmit;
    submit.textContent = quest.submitLabel;
    cancel.hidden = !side || state !== "accepted" || !location;
    cancel.disabled = pending;
    showMap.hidden = !side;

    if (state === "loading") status.textContent = "Загружаем контракты…";
    else if (isOffer) {
      status.textContent = location !== quest.start ? `Место выдачи: ${locationName(quest.start)}.`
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
    const contract = next?.deliveryContract;
    const newContract = contract && contract.id !== snapshot?.deliveryContract?.id;
    const previous = snapshot?.deliveryContract;
    const failure = next?.deliveryFailure?.contract;
    const previousFailure = snapshot?.deliveryFailure?.contract;
    const completed = next && !contract && previous && pendingAction === "delivery:complete" &&
      failure?.id !== previous.id;
    const newActive = newContract ? `delivery:${contract.id}` :
      Object.keys(QUESTS).find(id => next?.[id] === "accepted" && snapshot?.[id] !== "accepted");
    snapshot = next;
    syncDeliveryEntries();
    if (newActive && stateFor(newActive) === "accepted") {
      tracking = newActive;
      if (newContract) selected = newActive;
      trackerOpen = true;
      setTrackerVisibility(trackerAvailable, trackerOpen);
    }
    pending = false;
    pendingAction = undefined;
    if (!snapshot) selected = "firstDelivery";
    failureNotice.hidden = !failure;
    const notice = failure ? `Доставка «${DELIVERY_LOADS[failure.load]}» провалена. Штраф за груз — ${formatNumber.format(failure.fine)} кр.` : "";
    if (failureNotice.textContent !== notice) failureNotice.textContent = notice;
    if (failure && failure.id !== previousFailure?.id) showNotice?.(notice);
    render();
    if (completed) status.textContent = `Доставка завершена. Получено ${previous.credits} кр.`;
  }

  function request(type, button) {
    if (!snapshot || pending || button.disabled || button.hidden) return;
    pending = true;
    pendingAction = type;
    button.disabled = true;
    send(type, { revision: snapshot.revision, id: questFor(selected).contract?.id });
  }

  list.addEventListener("click", (event) => {
    const button = event.target.closest(".quest-list-button");
    if (!button || pending) return;
    selected = button.dataset.quest;
    render();
    if (!sideQuests.has(selected)) showQuestPlanet(selected);
  });
  accept.addEventListener("click", () => request(questFor(selected).acceptMessage, accept));
  submit.addEventListener("click", () => request(questFor(selected).submitMessage, submit));
  cancel.addEventListener("click", () => request("delivery:cancel", cancel));
  showMap.addEventListener("click", () => showPlanetOnMap(questFor(selected).finish));
  update(undefined);

  return {
    get mapTarget() {
      if (tracking) return questMapTarget(tracking);
      return questIds().map(questMapTarget).find(Boolean);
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
      pendingAction = undefined;
      render();
      status.textContent = message;
    },
  };
}
