import { oreCapacity, oreVolume, oreSpace, ORE_VALUES } from "../shared/ore-market.js";
import { RARITIES } from "../shared/frontier.js";
import { engineModel, MISSILE_MODELS, WEAPON_MOUNTS } from "../shared/equipment.js";
import { getShipSpeed } from "../shared/flight.js";
import { DELIVERY_PORTS } from "../shared/delivery-contracts.js";
import { isStationDock, PIRATE_STATION_ID, solarSystems, WORLD_SIZE } from "../shared/world.js";
import { shipProfile } from "./ship-profile.js";
import courierProfileUrl from "./courier-profile.webp";
import { resourceIcon } from "./resource-sprites.js";
import {
  workingEquipment, ITEMS, COURIER_CARGO_SIZE, COURIER_HULL, REPAIR_DROID, SCOUT_HP, STARTER_HULL, BUILDABLE_HULLS, hullHp,
  canStoreItem, canWithdrawTo, storageAt, canMoveInventoryItem, defaultInventoryDestination, isStackableCargo, inventoryItemAt, inventorySlots,
} from "../shared/inventory.js";

const formatSeconds = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
const ICONS = ["engine", "shield", "scanner", "alloy", "pulse", "ion"];
const ENGINE_ICONS = import.meta.glob("./engine-icons/*.webp", { eager: true, query: "?url", import: "default" });
const SYSTEM_NAMES = new Map(solarSystems(WORLD_SIZE).map(({ id, label }) => [id, label]));

export const courierReward = {
  id: COURIER_HULL,
  name: "Стриж С‑2",
  description: `Корабль с ${COURIER_CARGO_SIZE} грузовыми слотами. После получения доступен в ангаре.`,
};

export function itemIcon(item) {
  if (item === courierReward.id) {
    const icon = document.createElement("img");
    icon.src = courierProfileUrl;
    icon.className = "inventory-icon";
    icon.style.objectFit = "contain";
    icon.style.backgroundImage = "none";
    icon.alt = "";
    return icon;
  }
  const resource = resourceIcon(item);
  if (resource) return resource;
  const icon = document.createElement("span");
  if (item === REPAIR_DROID) {
    icon.className = "inventory-icon repair-droid-icon";
    icon.setAttribute("aria-hidden", "true");
    return icon;
  }
  const model = ITEMS[item];
  const rarity = RARITIES[model?.rarity];
  if (rarity) {
    icon.style.boxShadow = "inset 0 -3px " + rarity[1];
    icon.title = rarity[0] + " · " + model.name;
  }
  const engineIcon = ENGINE_ICONS[`./engine-icons/${item}.webp`];
  const index = ICONS.indexOf(model?.icon ?? item);
  const missile = Object.hasOwn(MISSILE_MODELS, item);
  icon.className = missile ? "inventory-icon missile-icon" : "inventory-icon";
  if (engineIcon) {
    icon.classList.add("engine-icon");
    icon.style.backgroundImage = `url("${engineIcon}")`;
  }
  if (item === "starterLaser") icon.classList.add("starter-laser-icon");
  if (model?.icon === "lumena-freight") icon.classList.add("lumena-freight-icon");
  icon.setAttribute("aria-hidden", "true");
  if (!engineIcon && !missile && item !== "starterLaser") {
    icon.style.backgroundPosition = `${index % 3 * 50}% ${Math.floor(index / 3) * 100}%`;
  }
  return icon;
}

export function setupInventory(beforeOpen, onSnapshot, onError, onJournalOpen) {
  const tools = document.querySelector(".ship-tools");
  const toggle = tools.querySelector("#inventory-toggle");
  const dialog = document.querySelector("#inventory");
  const dialogTitle = dialog.querySelector("#inventory-title");
  const dockSystem = dialog.querySelector("#dock-system");
  const closeForm = dialog.querySelector("#inventory-close");
  const launch = dialog.querySelector("#dock-launch");
  const dockTabs = dialog.querySelector("#dock-tabs");
  const tabs = [...dockTabs.querySelectorAll('[role="tab"]')];
  const panels = tabs.map(tab => dialog.querySelector(`#${tab.getAttribute("aria-controls")}`));
  const questPanel = dialog.querySelector("#planet-quest-board");
  const hangarPanel = dialog.querySelector("#dock-hangar");
  let activeTab = 0;
  let returnTab = 0;
  let dockDestination;
  let dockName;
  const fleet = dialog.querySelector("#hangar-fleet");
  const shipList = dialog.querySelector("#hangar-ships");
  const credits = dialog.querySelector("#inventory-credits");
  const pilot = dialog.querySelector("#inventory-pilot");
  const preview = dialog.querySelector("#inventory-ship-render");
  const previewImage = dialog.querySelector(".ship-preview");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const inspector = dialog.querySelector("#reward-ship-inspector");
  const inspectorCanvas = inspector.querySelector("canvas");
  const inspectorImage = inspector.querySelector("img");
  const stats = inspector.querySelector("#reward-ship-stats");
  let previewRenderer;

  function loadPreviewRenderer() {
    previewRenderer ??= import("./ship-model.js")
      .then(({ createShipRenderer }) => createShipRenderer(218, { cameraHeight: 8 }));
    return previewRenderer;
  }

  let inspectionVersion = 0;
  let drawInspection;
  let dragRotation;
  let inspectionAngle = 0;
  inspectorCanvas.addEventListener("pointerdown", (event) => {
    if (dragRotation || event.button !== 0 || !drawInspection) return;
    dragRotation = { pointerId: event.pointerId, x: event.clientX, angle: inspectionAngle };
    inspectorCanvas.setPointerCapture(event.pointerId);
    inspectorCanvas.classList.add("is-rotating");
  });
  inspectorCanvas.addEventListener("pointermove", (event) => {
    if (dragRotation?.pointerId !== event.pointerId) return;
    const rotation = dragRotation.angle - (event.clientX - dragRotation.x) * 1.5;
    inspectionAngle = rotation % 360;
    drawInspection?.();
  });
  inspectorCanvas.addEventListener("lostpointercapture", (event) => {
    if (dragRotation?.pointerId !== event.pointerId) return;
    dragRotation = undefined;
    inspectorCanvas.classList.remove("is-rotating");
  });
  inspector.addEventListener("close", () => {
    if (dragRotation && inspectorCanvas.hasPointerCapture(dragRotation.pointerId)) {
      inspectorCanvas.releasePointerCapture(dragRotation.pointerId);
    }
    dragRotation = undefined;
    inspectorCanvas.classList.remove("is-rotating");
    inspectionVersion++;
    drawInspection = undefined;
  });

  async function inspectCourier() {
    stopShipPreview();
    const version = ++inspectionVersion;
    const statsRows = [
      ["Прочность корпуса", `${SCOUT_HP} HP`],
      ["Макс. скорость без двигателя", `${getShipSpeed(COURIER_HULL, engineModel().speed)} ед/с`],
      ["Грузовой отсек", COURIER_CARGO_SIZE],
      ["Слоты двигателей", inventorySlots({ shipModel: COURIER_HULL }).filter(({ type }) => type === "engine").length],
      ["Оружейные слоты", inventorySlots({ shipModel: COURIER_HULL }).filter(({ type }) => type === "weapon").length],
    ];
    stats.replaceChildren(...statsRows.map(([label, value]) => {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      const data = document.createElement("dd");
      term.textContent = label;
      data.textContent = value;
      row.append(term, data);
      return row;
    }));
    inspectorCanvas.hidden = true;
    inspectorImage.hidden = false;
    inspectionAngle = 0;
    inspector.showModal();
    try {
      const render = await loadPreviewRenderer();
      if (!render || !inspector.open || version !== inspectionVersion) return;
      const context = inspectorCanvas.getContext("2d");
      if (!context) return;
      const sprite = { model: COURIER_HULL, heading: 0 };
      const entries = [{ x: 120, y: 120, sprite }];
      drawInspection = () => {
        sprite.heading = inspectionAngle * Math.PI / 180;
        const source = render(entries, 240, 240, 1.5);
        if (!source) return;
        context.clearRect(0, 0, 240, 240);
        context.drawImage(source, 0, 0, 240, 240);
        inspectorCanvas.hidden = false;
        inspectorImage.hidden = true;
      };
      drawInspection();
    } catch {
      previewRenderer = undefined;
    }
  }
  let previewVersion = 0;
  let previewFrame = 0;
  let previewStartedAt = 0;

  function stopShipPreview() {
    previewVersion++;
    cancelAnimationFrame(previewFrame);
    previewFrame = 0;
  }

  async function showShipPreview({ equipment, shipModel }) {
    stopShipPreview();
    const version = previewVersion;
    try {
      const render = await loadPreviewRenderer();
      if (!render || version !== previewVersion || !dialog.open || hangarPanel.hidden) return;
      const sprite = { heading: 0, model: shipModel };
      for (const { id, field } of WEAPON_MOUNTS) sprite[field] = equipment[id];
      const resolution = dialog.classList.contains("dock-services") && preview.parentElement.clientWidth > 260 ? 3 : 1.5;
      preview.width = preview.height = 240 * resolution;
      const canvas = preview.getContext("2d");
      const entries = [{ x: 120, y: 120, sprite }];
      function draw(time) {
        previewFrame = 0;
        if (!dialog.open || version !== previewVersion || hangarPanel.hidden) return;
        sprite.heading = -.78 + (reducedMotion.matches ? 0 : ((time - previewStartedAt) / 20_000 % 1) * 2 * Math.PI);
        const source = render(entries, 240, 240, resolution);
        preview.hidden = !source;
        previewImage.hidden = Boolean(source);
        if (source) {
          canvas.clearRect(0, 0, preview.width, preview.height);
          canvas.drawImage(source, 0, 0, preview.width, preview.height);
        }
        if (!reducedMotion.matches) previewFrame = requestAnimationFrame(draw);
      }
      draw(performance.now());
    } catch {
      if (version !== previewVersion) return;
      preview.hidden = true;
      previewImage.hidden = false;
    }
  }
  const slots = dialog.querySelector("#ship-slots");
  const grid = dialog.querySelector("#cargo-grid");
  const storage = dialog.querySelector("#station-storage");
  const storageItems = storage.querySelector("#storage-items");
  const storageEmpty = storage.querySelector("#storage-empty");
  const unload = dialog.querySelector("#storage-unload");

  function storageAction(type, payload = {}) {
    if (pending || !inventory || !room || !dockDestination) return;
    pending = true;
    renderStorage();
    room.send(type, { ...payload, revision: inventory.revision });
  }

  function renderStorage() {
    storage.hidden = !dockDestination;
    unload.hidden = storage.hidden;
    if (storage.hidden) return;
    setPosition(storage, "storage");
    const contents = Object.entries(storageAt(inventory, dockDestination));
    unload.disabled = pending || !inventory || !(
      inventory.cargo.some(Boolean) || inventory.storedCargo?.length || Object.values(inventory.equipment).some(Boolean)
    );
    storageEmpty.hidden = contents.length > 0;
    const cells = contents.map(([item, amount]) => {
      const cell = document.createElement("div");
      cell.className = "cargo-cell";
      cell.dataset.storageItem = item;
      const button = document.createElement("button");
      button.className = "inventory-item";
      button.type = "button";
      button.title = `${ITEMS[item].name} ×${amount} · Забрать в трюм`;
      const nextWear = inventory.storageWear?.[item]?.at(-1);
      if (nextWear) button.title += " · Прочность " + (100 - nextWear) + "%";
      button.setAttribute("aria-label", button.title);
      button.disabled = pending || (Object.hasOwn(ORE_VALUES, item) && !oreSpace(inventory)) || (!inventory.cargo.includes(null) &&
        !(isStackableCargo(item) && inventory.cargo.includes(item)));
      button.append(itemIcon(item));
      if (amount > 1) {
        const badge = document.createElement("span");
        badge.className = "cargo-stack-count";
        badge.textContent = amount;
        button.append(badge);
      }
      button.addEventListener("click", () => storageAction("storage:withdraw", { item }));
      cell.append(button);
      return cell;
    });
    storageItems.replaceChildren(...cells);
  }
  unload.addEventListener("click", () => storageAction("storage:unload"));
  const count = dialog.querySelector("#cargo-count");
  const title = dialog.querySelector("#item-title");
  const description = dialog.querySelector("#item-description");
  const weaponStats = dialog.querySelector("#weapon-stats");
  const weaponDamageLabel = dialog.querySelector("#weapon-damage-label");
  const weaponDamage = dialog.querySelector("#weapon-damage");
  const weaponRange = dialog.querySelector("#weapon-range");
  const weaponCooldown = dialog.querySelector("#weapon-cooldown");
  const action = dialog.querySelector("#item-action");
  const itemMenu = dialog.querySelector("#item-menu");
  const ghost = document.createElement("div");
  ghost.className = "inventory-drag-ghost";
  ghost.hidden = true;
  ghost.setAttribute("aria-hidden", "true");
  dialog.append(ghost);

  const shipSpeed = dialog.querySelector("#ship-speed");

  let room;
  let inventory;
  let selection;
  let pending = false;

  function shipName(model) {
    if (model === COURIER_HULL) return courierReward.name;
    return model === STARTER_HULL ? "Кедр К‑1" : BUILDABLE_HULLS[model]?.name ?? "Лёгкий разведчик";
  }

  function renderFleet() {
    shipList.replaceChildren(...(inventory?.ownedShips ?? []).map(({ id, model }) => {
      const row = document.createElement("li");
      const active = id === inventory.activeShipId;
      const button = document.createElement("button");
      button.type = "button";
      const icon = document.createElement("img");
      icon.className = "hangar-ship-icon";
      icon.src = shipProfile(model);
      icon.alt = "";
      icon.width = 36;
      icon.height = 36;
      const caption = document.createElement("span");
      caption.textContent = shipName(model);
      button.append(icon, caption);
      button.disabled = active || pending;
      if (!active && oreVolume(inventory)) button.title = "При смене корабля руда останется на складе этого порта";
      if (active) {
        button.setAttribute("aria-current", "true");
        const label = document.createElement("small");
        label.textContent = "Активный";
        caption.append(label);
      }
      button.addEventListener("click", () => {
        if (!room || pending) return;
        pending = true;
        clearSelection();
        for (const option of shipList.querySelectorAll("button")) option.disabled = true;
        room.send("hangar:select", { shipId: id, revision: inventory.revision });
      });
      row.append(button);
      return row;
    }));
  }
  let drag;
  let dropSlot;
  let ignoreClick = false;
  const itemButtons = new Map();
  const dropTargets = new Map();
  const positions = new WeakMap();
  let inspectedItem;

  function setPosition(element, position) {
    element.dataset.inventorySlot = "";
    positions.set(element, position);
    dropTargets.set(position, element);
  }

  const repairOpen = document.querySelector("#repair-open");
  repairOpen.onclick = () => {
    document.querySelector("#dock-tab-trade").click();
    document.querySelector("#planet-workshop").click();
    document.querySelector('[aria-controls="maintenance"]').click();
  };

  function showSelection() {
    const id = inspectedItem?.id ?? inventoryItemAt(inventory, selection);
    const item = id === courierReward.id ? courierReward : ITEMS[id];
    const destination = defaultInventoryDestination(inventory, selection);
    for (const [position, button] of itemButtons) {
      button.setAttribute("aria-pressed", String(position === selection));
      button.classList.toggle("slot-compatible", typeof selection === "number" &&
        typeof position === "string" && canMoveInventoryItem(inventory, selection, position));
    }

    const selectedSlot = inventorySlots(inventory).find(({ id }) => id === selection);
    title.textContent = item?.name ?? selectedSlot?.name ?? "";
    description.textContent = item?.description ??
      (selectedSlot ? "Свободный слот" : inventory ? "" : "Загружаем инвентарь…");
    if (!inspectedItem && item?.slot) {
      const health = 100 - (inventory.wear?.[selection] ?? 0);
      description.textContent += " Прочность " + health + "%." + (health ? "" : " Отключено до ремонта.");
    }
    const isWeapon = item?.slot === "weapon";
    weaponStats.hidden = !isWeapon;
    if (isWeapon) {
      weaponDamageLabel.textContent = item.salvo ? "Урон за залп" : "Урон";
      weaponDamage.textContent = item.salvo ? `${item.salvo} × ${item.damage}` : String(item.damage);
      weaponRange.textContent = `${item.range} ед.`;
      weaponCooldown.textContent = `${formatSeconds.format(item.cooldown / 1000)} с`;
    }
    action.hidden = Boolean(inspectedItem) || !item || (typeof selection === "number" && !item.slot);
    action.disabled = pending || destination === undefined;
    action.textContent = typeof selection === "number" ? "Установить" : "Снять в грузовой отсек";
    if (!itemMenu.hidden) positionItemMenu();
  }

  function positionItemMenu() {
    const button = inspectedItem?.button ?? itemButtons.get(selection);
    if (!button) {
      itemMenu.hidden = true;
      return;
    }

    const bounds = button.getBoundingClientRect();
    const width = itemMenu.offsetWidth;
    const height = itemMenu.offsetHeight;
    const gap = 8;
    let x = bounds.right + gap;
    let y = bounds.top;
    if (x + width > window.innerWidth - gap) {
      x = bounds.left - width - gap;
      if (x < gap) {
        x = bounds.left + (bounds.width - width) / 2;
        y = bounds.top - height - gap;
        if (y < gap) y = bounds.bottom + gap;
      }
    }
    itemMenu.style.left = `${Math.max(gap, Math.min(x, window.innerWidth - width - gap))}px`;
    itemMenu.style.top = `${Math.max(gap, Math.min(y, window.innerHeight - height - gap))}px`;
  }
  function closeItemMenu() {
    itemMenu.hidden = true;
    inspectedItem?.button.setAttribute("aria-expanded", "false");
    inspectedItem = undefined;
  }

  function clearSelection(blur = false) {
    if (blur) itemButtons.get(selection)?.blur();
    selection = undefined;
    closeItemMenu();
    showSelection();
  }

  dialog.querySelector("#item-menu-close").addEventListener("click", () => {
    const anchor = inspectedItem?.button;
    clearSelection(true);
    anchor?.focus();
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || itemMenu.hidden) return;
    event.preventDefault();
    const anchor = inspectedItem?.button ?? itemButtons.get(selection);
    clearSelection();
    anchor?.focus();
  });
  dialog.addEventListener("scroll", () => {
    if (!itemMenu.hidden) positionItemMenu();
  });
  window.addEventListener("resize", () => {
    if (!itemMenu.hidden) positionItemMenu();
  });

  function moveItem(source, destination = defaultInventoryDestination(inventory, source)) {
    if (!room || pending || !canMoveInventoryItem(inventory, source, destination)) return;
    clearSelection(true);
    pending = true;
    action.disabled = true;
    room.send("inventory:move", { source, destination, revision: inventory.revision });
  }

  function itemButton(position, itemId, label, emptyIcon) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "inventory-item";
    button.classList.toggle("slot-empty", !itemId);
    button.append(itemIcon(itemId ?? emptyIcon));
    const wear = inventory.wear?.[position];
    if (wear) {
      const bar = document.createElement("span");
      bar.className = "item-condition";
      bar.style.setProperty("--condition", 100 - wear + "%");
      bar.dataset.level = wear >= 80 ? "low" : wear >= 50 ? "mid" : "high";
      button.append(bar);
    }
    button.title = label + (wear ? " · Прочность " + (100 - wear) + "%" : "");
    button.setAttribute("aria-label", label);
    button.addEventListener("click", (event) => {
      if (pending) return;
      if (typeof selection === "number" && typeof position === "string" &&
          canMoveInventoryItem(inventory, selection, position)) {
        moveItem(selection, position);
        return;
      }
      if (selection === position || !itemId) {
        clearSelection(event.detail > 0);
        if (!itemId && event.detail > 0) button.blur();
        return;
      }
      selection = position;
      itemMenu.hidden = false;
      showSelection();
    });
    itemButtons.set(position, button);
    return button;
  }

  function render(snapshot) {
    cancelDrag();
    inventory = snapshot;
    credits.textContent = Number.isInteger(snapshot.credits) ? snapshot.credits.toLocaleString("ru-RU") : "—";
    if (dialog.open && !hangarPanel.hidden) void showShipPreview(inventory);
    const name = shipName(inventory.shipModel);
    dialog.querySelector("#ship-title").textContent = name;
    previewImage.src = shipProfile(inventory.shipModel);
    previewImage.alt = name;
    dialog.querySelector("#ship-hull").textContent = String(hullHp(inventory.shipModel));
    const damaged = Object.keys(inventory.wear ?? {}).length;
    repairOpen.hidden = !damaged;
    repairOpen.textContent = "Ремонт · " + damaged;
    const equipment = workingEquipment(inventory);
    const engine = engineModel(equipment.engine);
    shipSpeed.textContent = `${getShipSpeed(inventory.shipModel, engine.speed, equipment["engine-secondary"])} ед/с`;
    pending = false;
    if (!fleet.hidden) renderFleet();
    itemButtons.clear();
    dropTargets.clear();
    slots.replaceChildren(...inventorySlots(inventory).map(({ id, name, icon }) => {
      const itemId = inventory.equipment[id];
      const label = itemId ? `${name}: ${ITEMS[itemId].name}` : `${name}: свободен`;
      const slot = itemButton(id, itemId, label, icon);
      slot.classList.add("ship-slot");
      slot.dataset.slot = id;
      setPosition(slot, id);
      return slot;
    }));

    renderStorage();
    grid.replaceChildren(...inventory.cargo.map((itemId, index) => {
      const cell = document.createElement("div");
      cell.className = "cargo-cell";
      setPosition(cell, index);
      if (itemId) {
        const stack = inventory.cargo.indexOf(itemId) === index ? 1 + (inventory.cargoExtras?.[itemId] ?? 0) : 1;
        const button = itemButton(index, itemId, stack > 1 ? `${ITEMS[itemId].name} ×${stack}` : ITEMS[itemId].name);
        if (stack > 1) {
          const badge = document.createElement("span");
          badge.className = "cargo-stack-count";
          badge.textContent = stack;
          button.append(badge);
        }
        cell.append(button);
      }
      return cell;
    }));
    const stored = inventory.storedCargo?.length ?? 0;
    count.textContent = `${inventory.cargo.filter(Boolean).length} / ${inventory.cargo.length} · Руда ${oreVolume(inventory)} / ${oreCapacity(inventory.shipModel)} м³` +
      (stored ? ` · В резерве: ${stored}` : "");
    showSelection();
  }

  function canDrop(source, destination) {
    if (source?.storageItem) return Boolean(dockDestination) && canWithdrawTo(inventory, source.storageItem, destination, dockDestination);
    if (destination === "storage") return Boolean(dockDestination) && canStoreItem(inventory, source);
    return canMoveInventoryItem(inventory, source, destination);
  }

  function slotUnderPointer(event) {
    return document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-inventory-slot]");
  }

  function cancelDrag() {
    if (!drag) return;
    const { id, element } = drag;
    drag = undefined;
    element.classList.remove("drag-source");
    for (const slot of dropTargets.values()) slot.classList.remove("drop-compatible");
    dropSlot?.classList.remove("drop-target");
    dropSlot = undefined;
    ghost.hidden = true;
    if (dialog.hasPointerCapture(id)) dialog.releasePointerCapture(id);
  }

  dialog.addEventListener("pointerdown", (event) => {
    if (event.target.closest("#item-menu")) return;
    closeItemMenu();
    if (!inventory || pending || drag || event.button !== 0 || !event.isPrimary) return;
    const element = event.target.closest("[data-storage-item], [data-inventory-slot]");
    const storageItem = element?.dataset.storageItem;
    const source = storageItem ? { storageItem } : positions.get(element);
    const item = storageItem ?? inventoryItemAt(inventory, source);
    if (!item) return;
    drag = { id: event.pointerId, source, item, element, x: event.clientX, y: event.clientY };
  });

  dialog.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.id) return;
    if (ghost.hidden) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
      clearSelection(true);
      dialog.setPointerCapture(event.pointerId);
      drag.element.classList.add("drag-source");
      for (const [position, slot] of dropTargets) {
        slot.classList.toggle("drop-compatible", canDrop(drag.source, position));
      }
      ghost.replaceChildren(itemIcon(drag.item));
      ghost.hidden = false;
    }

    ghost.style.left = `${event.clientX}px`;
    ghost.style.top = `${event.clientY}px`;
    const target = slotUnderPointer(event);
    const next = canDrop(drag.source, positions.get(target)) ? target : undefined;
    if (dropSlot !== next) {
      dropSlot?.classList.remove("drop-target");
      next?.classList.add("drop-target");
      dropSlot = next;
    }
  });

  dialog.addEventListener("pointerup", (event) => {
    if (event.pointerId !== drag?.id) return;
    const { source } = drag;
    const didDrag = !ghost.hidden;
    const destination = didDrag ? positions.get(slotUnderPointer(event)) : undefined;
    cancelDrag();
    if (!didDrag) return;
    ignoreClick = true;
    setTimeout(() => { ignoreClick = false; }, 0);
    if (destination === undefined || !canDrop(source, destination)) return;
    if (destination === "storage") storageAction("storage:deposit", { source });
    else if (source.storageItem) storageAction("storage:withdraw", { item: source.storageItem, destination });
    else moveItem(source, destination);
  });

  dialog.addEventListener("click", (event) => {
    if (ignoreClick) {
      event.stopImmediatePropagation();
      return;
    }
    if (!event.target.closest(".inventory-item, .quest-item, #item-menu") &&
        (selection !== undefined || !itemMenu.hidden)) clearSelection(event.detail > 0);
  }, true);
  for (const type of ["pointercancel", "lostpointercapture"]) {
    dialog.addEventListener(type, (event) => {
      if (event.pointerId === drag?.id &&
          (type !== "lostpointercapture" || event.target === dialog)) cancelDrag();
    });
  }
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    stopShipPreview();
    cancelDrag();
    clearSelection();
  });
  function closeJournal() {
    if (dockDestination) selectTab(returnTab, true);
    else dialog.close();
  }
  dialog.querySelector("#journal-close").addEventListener("click", closeJournal);
  dialog.addEventListener("cancel", (event) => {
    if (!dockDestination) return;
    event.preventDefault();
    if (!questPanel.hidden) closeJournal();
  });
  function onBackdrop(event) {
    if (event.target !== dialog) return false;
    const { left, top, right, bottom } = dialog.getBoundingClientRect();
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
  }

  let pressedBackdrop = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressedBackdrop = event.button === 0 && onBackdrop(event);
  });
  dialog.addEventListener("click", (event) => {
    if (!dockDestination && pressedBackdrop && onBackdrop(event)) dialog.close();
    pressedBackdrop = false;
  });

  function selectTab(index, focus = false) {
    if (panels[index] !== questPanel) returnTab = index;
    activeTab = index;
    cancelDrag();
    clearSelection();
    for (const [tabIndex, tab] of tabs.entries()) {
      const selected = tabIndex === index;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      panels[tabIndex].hidden = !selected;
      if (selected) panels[tabIndex].scrollTop = 0;
    }
    if (hangarPanel.hidden) stopShipPreview();
    else if (dialog.open && inventory) void showShipPreview(inventory);
    if (!questPanel.hidden) onJournalOpen();
    if (focus) tabs[index].focus();
  }

  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener("click", () => selectTab(index, true));
  }
  dockTabs.addEventListener("keydown", (event) => {
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!direction && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const last = tabs.length - 1;
    selectTab(event.key === "Home" ? 0 : event.key === "End" ? last : (activeTab + direction + tabs.length) % tabs.length, true);
  });

  function openDialog(destination, panel) {
    if (!room) return;
    if (dialog.open) {
      if (!destination) return;
      if (dialog.classList.contains("dock-services")) {
        if (panel) selectTab(panels.indexOf(panel), true);
        return;
      }
      dialog.close();
    }
    beforeOpen();
    selection = undefined;
    showSelection();
    const services = Boolean(destination);
    const quests = panel === questPanel;
    const atStation = isStationDock(destination);
    const system = DELIVERY_PORTS[destination]?.system;
    dialog.dataset.dock = destination ?? "";
    dialog.dataset.dockSystem = system ?? "";
    dockSystem.hidden = !services;
    const placeType = atStation ? "Орбитальный док" : "Космопорт";
    dockSystem.textContent = destination === PIRATE_STATION_ID ? "Тихая гавань" :
      dockName ? `${placeType} · ${SYSTEM_NAMES.get(system)}` : placeType;
    dialogTitle.textContent = atStation ? dockName ?? "Грузовая станция Люмены"
      : services ? dockName ?? (destination === "arid" ? "Арид" : "Люмена")
      : quests ? "Задания" : "Корабль";
    dockTabs.hidden = !services;
    closeForm.hidden = services;
    launch.hidden = !services;
    launch.querySelector("#dock-launch-label").textContent = atStation ? "Отстыковаться" : "Взлететь";
    dialog.classList.toggle("dock-services", services);
    fleet.hidden = !services;
    if (services) {
      hangarPanel.setAttribute("role", "tabpanel");
      hangarPanel.setAttribute("aria-labelledby", "dock-tab-hangar");
      questPanel.setAttribute("role", "tabpanel");
      questPanel.setAttribute("aria-labelledby", "dock-tab-quests");
      selectTab(panel ? panels.indexOf(panel) : activeTab);
    } else {
      hangarPanel.removeAttribute("role");
      hangarPanel.removeAttribute("aria-labelledby");
      questPanel.removeAttribute("role");
      questPanel.removeAttribute("aria-labelledby");
      for (const panel of panels) panel.hidden = panel !== (quests ? questPanel : hangarPanel);
      if (quests) onJournalOpen();
    }
    if (!fleet.hidden) renderFleet();
    renderStorage();
    dialog.showModal();
    previewStartedAt = performance.now();
    if (inventory && !hangarPanel.hidden) void showShipPreview(inventory);
    if (services) tabs[activeTab].focus();
    room.send("inventory:get");
  }

  toggle.addEventListener("click", () => openDialog(dockDestination, hangarPanel));
  const openQuests = () => openDialog(dockDestination, questPanel);
  document.querySelector("#quest-tracker-open").addEventListener("click", openQuests);

  action.addEventListener("click", () => moveItem(selection));

  return {
    toggleQuests() {
      if (!dialog.open) openQuests();
      else if (!questPanel.hidden) closeJournal();
      else if (dockDestination) selectTab(panels.indexOf(questPanel), true);
      else {
        dialog.close();
        openQuests();
      }
    },
    inspectItem(id, button) {
      if (id === courierReward.id) {
        clearSelection();
        void inspectCourier();
        return;
      }
      const alreadyOpen = inspectedItem?.button === button;
      clearSelection();
      if (alreadyOpen) return;
      inspectedItem = { id, button };
      button.setAttribute("aria-expanded", "true");
      itemMenu.hidden = false;
      showSelection();
    },
    openServices(destination, name) {
      dockDestination = destination;
      dockName = name;
      openDialog(destination);
    },
    reopenServices() {
      if (dockDestination) openDialog(dockDestination);
    },
    close() {
      dockDestination = undefined;
      dockName = undefined;
      dialog.close();
    },
    bind(nextRoom) {
      room = nextRoom;
      dockDestination = undefined;
      dockName = undefined;
      tools.hidden = true;
      dialog.close();
      stopShipPreview();
      preview.hidden = true;
      previewImage.hidden = false;
      cancelDrag();
      inventory = undefined;
      credits.textContent = "—";
      selection = undefined;
      pending = false;
      itemButtons.clear();
      dropTargets.clear();
      slots.replaceChildren();
      grid.replaceChildren();
      shipList.replaceChildren();
      count.textContent = "";
      if (!room) return;

      const boundRoom = room;
      room.onMessage("inventory:state", (snapshot) => {
        if (room !== boundRoom || snapshot.revision < inventory?.revision) return;
        render(snapshot);
        onSnapshot(snapshot);
      });
      room.onMessage("inventory:error", (message) => {
        if (room !== boundRoom) return;
        onError(message);
        pending = false;
        renderStorage();
        if (!fleet.hidden) renderFleet();
        showSelection();
        weaponStats.hidden = true;
        title.textContent = "Корабль";
        description.textContent = message;
        itemMenu.hidden = false;
        itemMenu.style.left = "16px";
        itemMenu.style.top = "16px";
      });
      room.onReconnect(() => {
        if (room === boundRoom) room.send("inventory:get");
      });
      // A restored pilot can already be in flight, with no dock dialog to request the journal.
      room.send("inventory:get");
    },
    setPilot(name) {
      pilot.textContent = name;
      tools.hidden = false;
    },
  };
}
