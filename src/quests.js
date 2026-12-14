import { factionOf } from "../shared/factions.js";
import "./quests.css";
import {
  ARID_REWARD_WEAPON, DELIVERY_CARGO, DELIVERY_REWARD_ENGINE, ITEMS,
  QUEST_NOCTIL_COUNT, strizhObjectivesComplete, WEAPON_FITMENT_REWARD, hasMountedLaser,
} from "../shared/inventory.js";
import {
  CONTRACT_CARGO, DELIVERY_LOADS, DELIVERY_PORTS, FIRST_DELIVERY, deliveryFine, deliveryTerms,
} from "../shared/delivery-contracts.js";
import { itemIcon, courierReward } from "./inventory.js";
import { createToolbarFold } from "./toolbar-fold.js";
import { enableHudDrag, enableHudResize, HUD_MARGIN, positionHudWindow } from "./hud-window.js";

const locationName = (id) => DELIVERY_PORTS[id].name;
const formatNumber = new Intl.NumberFormat("ru-RU");
function story({ home, station, second, destination, belt }) {
  return {
    firstDelivery: {
      title: "Первая доставка",
      description: "Доставьте контейнер на орбитальную торговую станцию.",
      ...FIRST_DELIVERY, start: home, finish: station,
      item: DELIVERY_REWARD_ENGINE,
      acceptMessage: "quest:accept",
      submitMessage: "quest:deliver",
      submitLabel: "Сдать груз",
    },
    aridFlight: {
      title: `Курс на ${destination}`,
      description: `Установите двигатель и отправляйтесь на планету ${destination}. В космопорту вам выдадут лазер.`,
      item: ARID_REWARD_WEAPON,
      start: station,
      finish: second,
      requires: "firstDelivery",
      acceptMessage: "quest:arid:accept",
      submitMessage: "quest:arid:complete",
      submitLabel: "Получить лазер",
    },
    weaponFitment: {
      title: "Испытание лазера",
      description: `Установите лазер. Через врата отправляйтесь в сектор «${belt}», уничтожьте астероид и вернитесь на планету ${destination}.`,
      credits: WEAPON_FITMENT_REWARD,
      start: second,
      finish: second,
      requires: "aridFlight",
      acceptMessage: "quest:fitment:accept",
      submitMessage: "quest:fitment:complete",
      submitLabel: "Получить награду",
    },
    materialsQuest: {
      title: "Испытание для «Стрижа»",
      description: `Уничтожьте астероид и двух Ноктилов в секторе «${belt}». Вернитесь на планету ${destination} за кораблём «Стриж С‑2».`,
      start: second,
      finish: second,
      requires: "weaponFitment",
      item: courierReward.id,
      acceptMessage: "quest:materials:accept",
      submitMessage: "quest:materials:complete",
      submitLabel: "Получить корабль",
    },
  };
}

export function setupQuests(send, inspectItem, { showTarget, targetChanged, showNotice }) {
  let originFaction = factionOf();
  let QUESTS = story(originFaction);
  const targetName = id => id === originFaction.field ? originFaction.belt : locationName(id);
  const accept = document.querySelector("#delivery-accept");
  const navigate = document.querySelector("#quest-navigate");
  const submit = document.querySelector("#delivery-submit");
  const cancel = document.querySelector("#delivery-cancel");
  const tracker = document.querySelector("#quest-tracker");
  const trackerClose = document.querySelector("#quest-tracker-close");
  enableHudDrag(tracker, tracker.querySelector(".quest-window-header"));
  enableHudResize(tracker, tracker.querySelector("#quest-tracker-resize"));
  const trackerToggle = document.querySelector("#quests-toggle");
  const setTrackerVisibility = createToolbarFold(tracker, trackerToggle);
  function keepTrackerOnscreen() {
    if (tracker.hidden || tracker.inert) return;
    const { left, top, right, bottom } = tracker.getBoundingClientRect();
    if (left < HUD_MARGIN || top < HUD_MARGIN || right > innerWidth - HUD_MARGIN || bottom > innerHeight - HUD_MARGIN) {
      positionHudWindow(tracker, left, top);
    }
  }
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
  const detail = layout.querySelector(".quest-scroll");
  const category = layout.querySelector("#quest-category");
  const total = layout.querySelector("#quest-total");
  const empty = document.querySelector("#quest-empty");
  const title = document.querySelector("#delivery-quest-title");
  const description = document.querySelector("#quest-description");
  const route = document.querySelector("#quest-route");
  const progress = document.querySelector("#quest-progress");
  const journalSteps = progress.querySelector(".quest-steps");
  const journalCount = progress.querySelector(".quest-progress-count");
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
  let mapTarget;
  let trackerAvailable = false;
  let trackerOpen = true;
  const isOfferState = state => state === "available" || state === "failed";
  function activeQuest() {
    return stateFor(tracking) === "accepted" ? tracking : questIds().find(id => stateFor(id) === "accepted");
  }
  function previewRoute(id) {
    tracking = id;
    updateTracker();
    if (mapTarget) showTarget(mapTarget);
  }
  const trackerEntries = new Map();
  function addTrackerEntry(id, quest) {
    const entry = document.createElement("section");
    entry.className = "quest-tracker-entry";
    entry.hidden = true;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "console-action quest-tracker-heading";
    const name = document.createElement("span");
    name.textContent = quest.title;
    const count = document.createElement("span");
    count.className = "quest-progress-count";
    button.append(name, count);
    button.addEventListener("click", () => {
      if (stateFor(id) !== "accepted" && tracking !== id) return;
      tracking = id;
      updateTracker();
    });
    const steps = document.createElement("ol");
    steps.className = "quest-steps";
    steps.setAttribute("aria-label", `Задачи квеста «${quest.title}»`);
    entry.append(button, steps);
    trackerList.append(entry);
    trackerEntries.set(id, { entry, button, steps, count });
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

  function questSteps(id) {
    if (isOfferState(stateFor(id))) {
      return [{ label:"Забрать задание", target:questFor(id).start }];
    }
    if (id === "firstDelivery" || sideQuests.has(id)) {
      const { finish } = questFor(id);
      const loaded = snapshot.cargo.includes(id === "firstDelivery" ? DELIVERY_CARGO : CONTRACT_CARGO);
      return [
        { label: "Взять контейнер на активный корабль", done: loaded },
        { label: "Доставить груз", done: loaded && location === finish, target: finish },
        { label: "Передать контейнер получателю", target: finish },
      ];
    }
    if (id === "aridFlight") {
      const equipped = Boolean(snapshot.equipment.engine || snapshot.aridWeaponReplacement);
      return [
        ...(snapshot.aridWeaponReplacement ? [] : [{ label: "Установить двигатель в ангаре", done: equipped }]),
        { label: "Сесть на планету", done: equipped && location === originFaction.second, target: originFaction.second },
        { label: "Забрать лазер в космопорту", target: originFaction.second },
      ];
    }
    if (id === "materialsQuest") {
      const noctils = Math.min(snapshot.materialsQuestNoctils ?? 0, QUEST_NOCTIL_COUNT);
      return [
        { label: "Уничтожить астероид", done: snapshot.materialsQuestAsteroidDestroyed, target: originFaction.field },
        { label: `Уничтожить Ноктилов · ${noctils}/${QUEST_NOCTIL_COUNT}`, done: noctils === QUEST_NOCTIL_COUNT, target: originFaction.field },
        { label: "Вернуться за кораблём", done: strizhObjectivesComplete(snapshot) && location === originFaction.second, target: originFaction.second },
        { label: "Получить корабль в космопорту", target: originFaction.second },
      ];
    }
    const equipped = hasMountedLaser(snapshot);
    const destroyed = snapshot.weaponFitmentAsteroidDestroyed;
    return [
      { label: "Установить лазер в ангаре", done: equipped },
      { label: "Уничтожить астероид", done: destroyed, target: originFaction.field },
      { label: "Вернуться за наградой", done: equipped && destroyed && location === originFaction.second, target: originFaction.second },
      { label: "Получить награду в космопорту", target: originFaction.second },
    ];
  }

  function renderProgress(count, tasks) {
    const done = tasks.filter((task) => task.done).length;
    count.parentElement.style.setProperty("--completed", `${100 * done / tasks.length}%`);
    count.textContent = `${done}/${tasks.length}`;
    count.setAttribute("aria-label", `Выполнено ${done} из ${tasks.length} целей`);
  }

  function renderSteps(list, id, tasks) {
    const next = tasks.findIndex(({ done }) => !done);
    const rows = tasks.map(({ label, done, target }, index) => {
      const row = document.createElement("li");
      const current = index === next;
      row.dataset.state = done ? "complete" : current ? "current" : "pending";
      if (current) row.setAttribute("aria-current", "step");
      if (done) row.setAttribute("aria-label", `${label} — выполнено`);
      const marker = document.createElement("span");
      marker.className = "quest-step-marker";
      marker.setAttribute("aria-hidden", "true");
      marker.textContent = done ? "✓" : "";
      const content = document.createElement("span");
      content.className = "quest-step-content";
      const text = document.createElement("span");
      text.textContent = label;
      content.append(text);
      if (target && (current || target !== tasks[index - 1]?.target)) {
        const destination = document.createElement("small");
        destination.textContent = targetName(target);
        content.append(destination);
      }
      if (list !== journalSteps && current && target && target !== location) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "quest-step-link";
        const action = document.createElement("span");
        action.className = "quest-step-map";
        action.textContent = "На карте";
        button.append(content, action);
        button.addEventListener("click", () => previewRoute(id));
        row.append(marker, button);
      } else row.append(marker, content);
      return row;
    });
    list.replaceChildren(...rows);
  }

  function updateTracker() {
    const trackedState = stateFor(tracking);
    if (trackedState !== "accepted" && !isOfferState(trackedState)) {
      tracking = activeQuest();
    }
    let target;
    for (const [id, { entry, button, steps, count }] of trackerEntries) {
      const active = id === tracking || stateFor(id) === "accepted";
      entry.hidden = !active;
      if (!active) continue;
      const tracked = id === tracking;
      button.setAttribute("aria-expanded", String(tracked));
      steps.hidden = !tracked;
      const tasks = questSteps(id);
      if (isOfferState(stateFor(id))) {
        button.style.removeProperty("--completed");
        count.textContent = "Выдача";
        count.removeAttribute("aria-label");
        button.firstChild.textContent = questFor(id).title;
      } else renderProgress(count, tasks);
      if (tracked) {
        renderSteps(steps, id, tasks);
        target = tasks.find(({ done }) => !done)?.target;
      }
    }
    const canTravel = Boolean(target && target !== location);
    if (mapTarget?.id !== target || (mapTarget && mapTarget.canTravel !== canTravel)) {
      mapTarget = target ? { id: target, name: targetName(target), canTravel } : undefined;
      targetChanged(mapTarget);
    }
    trackerList.hidden = !tracking;
    objective.hidden = Boolean(tracking);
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
    if (selectedChanged) selected = activeQuest() ?? visible[0];
    total.textContent = visible.length;
    layout.classList.toggle("single-quest", visible.length === 1);
    layout.hidden = visible.length === 0;
    empty.hidden = visible.length > 0;

    for (const [id, button] of buttons) {
      const entryState = stateFor(id);
      button.parentElement.hidden = !visible.includes(id);
      if (button.parentElement.hidden) continue;
      const label = button.querySelector(".quest-state");
      button.dataset.kind = sideQuests.has(id) ? "contract" : "story";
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
      (stateFor(id) === "accepted" && location === questFor(id).finish && questSteps(id).slice(0, -1).every(({ done }) => done))));
    if (!selected) {
      updateTracker();
      return;
    }
    if (selectedChanged && wasSubmitting) buttons.get(selected)?.focus();

    const quest = questFor(selected);
    const state = stateFor(selected);
    const side = Boolean(quest.contract);
    if (detail.dataset.questId !== selected) {
      detail.dataset.questId = selected;
      detail.scrollTop = 0;
    }
    category.textContent = side ? "Контракт на доставку" : "Сюжетное задание";
    const delivery = selected === "firstDelivery" || side;
    const cargoId = side ? CONTRACT_CARGO : DELIVERY_CARGO;
    const flight = selected === "aridFlight";
    const needsCargoSlot = delivery || (flight && snapshot?.aridEngineReplacement);
    const atFinish = location === quest.finish;
    const ready = delivery ? snapshot?.cargo.includes(cargoId)
      : flight ? snapshot?.equipment.engine || snapshot?.aridWeaponReplacement
      : selected === "materialsQuest" ? strizhObjectivesComplete(snapshot)
      : snapshot?.weaponFitmentAsteroidDestroyed && hasMountedLaser(snapshot);
    const isOffer = isOfferState(state);
    const canAccept = isOffer && location === quest.start && (!needsCargoSlot || hasSpace);
    const canSubmit = state === "accepted" && atFinish && ready && (!flight || hasSpace);
    title.textContent = quest.title;
    description.textContent = quest.description;
    route.hidden = quest.start === quest.finish || state === "accepted" && !delivery;
    origin.textContent = locationName(quest.start);
    destination.textContent = locationName(quest.finish);
    progress.hidden = state !== "accepted";
    if (!progress.hidden) {
      const tasks = questSteps(selected);
      renderProgress(journalCount, tasks);
      renderSteps(journalSteps, selected, tasks);
    }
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
    const nextTarget = isOffer ? quest.start : state === "accepted"
      ? questSteps(selected).find(step => !step.done)?.target : undefined;
    navigate.hidden = !nextTarget || location === nextTarget;
    navigate.disabled = pending;
    navigate.textContent = isOffer ? "Маршрут к месту выдачи" : "Маршрут к цели";
    navigate.title = nextTarget ? targetName(nextTarget) : "";
    accept.disabled = pending || !canAccept;
    accept.textContent = state === "failed" ? "Взять заново" : "Принять задание";
    submit.hidden = state !== "accepted" || !atFinish;
    submit.disabled = pending || !canSubmit;
    submit.textContent = quest.submitLabel;
    cancel.hidden = !side || state !== "accepted" || !location;
    cancel.disabled = pending;

    if (state === "loading") status.textContent = "Загружаем контракты…";
    else if (isOffer) {
      status.textContent = location !== quest.start ? `Место выдачи: ${locationName(quest.start)}.`
        : needsCargoSlot && !hasSpace ? "Освободите один слот в грузовом отсеке."
        : flight && snapshot?.aridEngineReplacement ? "При принятии задания станция выдаст двигатель взамен утерянного." : "";
    } else if (flight && atFinish && ready && !hasSpace) {
      status.textContent = "Освободите один слот в трюме для лазера.";
    } else {
      status.textContent = "";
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
    if (next && (!snapshot || next.faction !== snapshot.faction)) {
      originFaction = factionOf(next);
      QUESTS = story(originFaction);
      buttons.get("aridFlight").querySelector("strong").textContent = QUESTS.aridFlight.title;
      trackerEntries.get("aridFlight").button.firstChild.textContent = QUESTS.aridFlight.title;
      trackerEntries.get("aridFlight").steps.setAttribute("aria-label", QUESTS.aridFlight.title);
    }
    snapshot = next;
    syncDeliveryEntries();
    if (newActive && stateFor(newActive) === "accepted") {
      tracking = newActive;
      selected = newActive;
      trackerOpen = true;
      setTrackerVisibility(trackerAvailable, trackerOpen);
    }
    pending = false;
    pendingAction = undefined;
    if (!snapshot) {
      tracking = undefined;
      selected = "firstDelivery";
    }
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
    if (stateFor(selected) === "accepted") tracking = selected;
    render();
  });
  function openJournal() {
    if (!tracking || pending) return;
    selected = tracking;
    render();
    requestAnimationFrame(() => buttons.get(selected)?.scrollIntoView({ block:"nearest", inline:"nearest" }));
  }
  accept.addEventListener("click", () => request(questFor(selected).acceptMessage, accept));
  navigate.addEventListener("click", () => {
    if (!selected || pending || navigate.hidden) return;
    trackerOpen = true;
    setTrackerVisibility(trackerAvailable, trackerOpen);
    previewRoute(selected);
  });
  submit.addEventListener("click", () => request(questFor(selected).submitMessage, submit));
  cancel.addEventListener("click", () => request("delivery:cancel", cancel));
  update(undefined);

  return {
    get mapTarget() { return mapTarget; },
    openJournal,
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
