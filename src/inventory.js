import { engineModel, WEAPON_MOUNTS } from "../shared/equipment.js";
import capsuleProfileUrl from "./capsule-profile.webp";
import scoutProfileUrl from "./ship-profile.webp";
import {
  ITEMS, STARTER_HULL, STARTER_HP, canMoveInventoryItem, defaultInventoryDestination, inventoryItemAt, inventorySlots,
} from "../shared/inventory.js";

const formatSeconds = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
const ICONS = ["engine", "shield", "scanner", "alloy", "pulse", "ion"];
const ENGINE_ICONS = import.meta.glob("./engine-icons/*.webp", { eager: true, query: "?url", import: "default" });

export function itemIcon(item) {
  const icon = document.createElement("span");
  const model = ITEMS[item];
  const engineIcon = ENGINE_ICONS[`./engine-icons/${item}.webp`];
  const index = ICONS.indexOf(model?.icon ?? item);
  icon.className = item === "missile" ? "inventory-icon missile-icon" : "inventory-icon";
  if (engineIcon) {
    icon.classList.add("engine-icon");
    icon.style.backgroundImage = `url("${engineIcon}")`;
  }
  if (item === "starterLaser") icon.classList.add("starter-laser-icon");
  icon.setAttribute("aria-hidden", "true");
  if (!engineIcon && item !== "missile" && item !== "starterLaser") {
    icon.style.backgroundPosition = `${index % 3 * 50}% ${Math.floor(index / 3) * 100}%`;
  }
  return icon;
}

export function setupInventory(beforeOpen, onSnapshot, onError) {
  const toggle = document.querySelector("#inventory-toggle");
  const dialog = document.querySelector("#inventory");
  const credits = dialog.querySelector("#inventory-credits");
  const pilot = dialog.querySelector("#inventory-pilot");
  const preview = dialog.querySelector("#inventory-ship-render");
  const previewImage = dialog.querySelector(".ship-preview");
  let previewRenderer;
  let previewVersion = 0;

  async function showShipPreview({ equipment, shipModel }) {
    const version = ++previewVersion;
    try {
      previewRenderer ??= import("./ship-model.js").then(({ createShipRenderer }) => createShipRenderer(218));
      const render = await previewRenderer;
      if (!render || version !== previewVersion || !dialog.open) return;
      const sprite = { heading: 0, model: shipModel };
      for (const { id, field } of WEAPON_MOUNTS) sprite[field] = equipment[id];
      const source = render([{ x: 120, y: 120, sprite }], 240, 240, 1.5);
      if (!source) return;
      const canvas = preview.getContext("2d");
      canvas.clearRect(0, 0, 240, 240);
      canvas.drawImage(source, 0, 0, 240, 240);
      preview.hidden = false;
      previewImage.hidden = true;
    } catch {
      preview.hidden = true;
      previewImage.hidden = false;
    }
  }
  const slots = dialog.querySelector("#ship-slots");
  const grid = dialog.querySelector("#cargo-grid");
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
  const shipTurn = dialog.querySelector("#ship-turn-speed");

  let room;
  let inventory;
  let selection;
  let pending = false;
  let drag;
  let dropSlot;
  let ignoreClick = false;
  const itemButtons = new Map();
  const dropTargets = new Map();
  const positions = new WeakMap();

  function setPosition(element, position) {
    element.dataset.inventorySlot = "";
    positions.set(element, position);
    dropTargets.set(position, element);
  }

  function showSelection() {
    const item = ITEMS[inventoryItemAt(inventory, selection)];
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
    const isWeapon = item?.slot === "weapon";
    weaponStats.hidden = !isWeapon;
    if (isWeapon) {
      weaponDamageLabel.textContent = item.salvo ? "Урон за залп" : "Урон";
      weaponDamage.textContent = item.salvo ? `${item.salvo} × ${item.damage}` : String(item.damage);
      weaponRange.textContent = `${item.range} ед.`;
      weaponCooldown.textContent = `${formatSeconds.format(item.cooldown / 1000)} с`;
    }
    action.hidden = !item || (typeof selection === "number" && !item.slot);
    action.disabled = pending || destination === undefined;
    action.textContent = typeof selection === "number" ? "Установить" : "Снять в грузовой отсек";
    if (!itemMenu.hidden) positionItemMenu();
  }

  function positionItemMenu() {
    const button = itemButtons.get(selection);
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
  }

  function clearSelection(blur = false) {
    if (blur) itemButtons.get(selection)?.blur();
    selection = undefined;
    closeItemMenu();
    showSelection();
  }

  dialog.querySelector("#item-menu-close").addEventListener("click", () => clearSelection(true));
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || itemMenu.hidden) return;
    event.preventDefault();
    const anchor = itemButtons.get(selection);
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
    button.title = label;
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
    credits.textContent = `Кредиты: ${Number.isInteger(snapshot.credits) ? snapshot.credits.toLocaleString("ru-RU") : "—"}`;
    if (dialog.open) void showShipPreview(inventory);
    const capsule = inventory.shipModel === STARTER_HULL;
    const name = capsule ? "Стартовая капсула" : "Лёгкий разведчик";
    dialog.querySelector("#ship-title").textContent = name;
    previewImage.src = capsule ? capsuleProfileUrl : scoutProfileUrl;
    previewImage.alt = name;
    dialog.querySelector("#ship-hull").textContent = String(capsule ? STARTER_HP : 100);
    const engine = engineModel(inventory.equipment.engine);
    shipSpeed.textContent = `${engine.speed} ед/с`;
    shipTurn.textContent = `${Math.round(engine.turnSpeed * 180 / Math.PI)}°/с`;
    pending = false;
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

    grid.replaceChildren(...inventory.cargo.map((itemId, index) => {
      const cell = document.createElement("div");
      cell.className = "cargo-cell";
      setPosition(cell, index);
      if (itemId) cell.append(itemButton(index, itemId, ITEMS[itemId].name));
      return cell;
    }));
    count.textContent = `${inventory.cargo.filter(Boolean).length} / ${inventory.cargo.length}`;
    showSelection();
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
    const element = event.target.closest("[data-inventory-slot]");
    const source = positions.get(element);
    const item = inventoryItemAt(inventory, source);
    if (!item) return;
    drag = { id: event.pointerId, source, element, x: event.clientX, y: event.clientY };
  });

  dialog.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.id) return;
    if (ghost.hidden) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
      clearSelection(true);
      dialog.setPointerCapture(event.pointerId);
      drag.element.classList.add("drag-source");
      for (const [position, slot] of dropTargets) {
        slot.classList.toggle("drop-compatible", canMoveInventoryItem(inventory, drag.source, position));
      }
      ghost.replaceChildren(itemIcon(inventoryItemAt(inventory, drag.source)));
      ghost.hidden = false;
    }

    ghost.style.left = `${event.clientX}px`;
    ghost.style.top = `${event.clientY}px`;
    const target = slotUnderPointer(event);
    const next = canMoveInventoryItem(inventory, drag.source, positions.get(target)) ? target : undefined;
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
    if (destination !== undefined) moveItem(source, destination);
  });

  dialog.addEventListener("click", (event) => {
    if (ignoreClick) {
      event.stopImmediatePropagation();
      return;
    }
    if (!event.target.closest(".inventory-item, #item-menu") &&
        (selection !== undefined || !itemMenu.hidden)) clearSelection(event.detail > 0);
  }, true);
  for (const type of ["pointercancel", "lostpointercapture"]) {
    dialog.addEventListener(type, (event) => {
      if (event.pointerId === drag?.id &&
          (type !== "lostpointercapture" || event.target === dialog)) cancelDrag();
    });
  }
  dialog.addEventListener("close", () => {
    cancelDrag();
    clearSelection();
  });

  toggle.addEventListener("click", () => {
    if (!room) return;
    beforeOpen();
    selection = undefined;
    showSelection();
    dialog.showModal();
    room.send("inventory:get");
  });

  action.addEventListener("click", () => moveItem(selection));

  return {
    bind(nextRoom) {
      room = nextRoom;
      toggle.hidden = true;
      dialog.close();
      previewVersion++;
      preview.hidden = true;
      previewImage.hidden = false;
      cancelDrag();
      inventory = undefined;
      credits.textContent = "Кредиты: —";
      selection = undefined;
      pending = false;
      itemButtons.clear();
      dropTargets.clear();
      slots.replaceChildren();
      grid.replaceChildren();
      count.textContent = "";
      if (!room) return;

      const boundRoom = room;
      room.onMessage("inventory:state", (snapshot) => {
        if (room !== boundRoom) return;
        render(snapshot);
        onSnapshot(snapshot);
      });
      room.onMessage("inventory:error", (message) => {
        if (room !== boundRoom) return;
        onError(message);
        pending = false;
        showSelection();
        weaponStats.hidden = true;
        title.textContent = "Инвентарь";
        description.textContent = message;
        itemMenu.hidden = false;
        itemMenu.style.left = "16px";
        itemMenu.style.top = "16px";
      });
      room.onReconnect(() => {
        if (room === boundRoom && dialog.open) room.send("inventory:get");
      });
    },
    setPilot(name) {
      pilot.textContent = name;
      toggle.hidden = false;
    },
  };
}
