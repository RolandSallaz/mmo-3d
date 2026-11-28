import { STARTER_ENGINE } from "../shared/equipment.js";
import {
  CARGO_SIZE, STARTER_HULL, canMoveInventoryItem, defaultInventoryDestination, inventoryItemAt, inventorySlots,
} from "../shared/inventory.js";

const STARTING_CREDITS = 100;

export function createInventory() {
  const cargo = Array(CARGO_SIZE).fill(null);
  ["shield", "scanner", "alloy", "pulse", "ion"].forEach((item, index) => { cargo[index] = item; });
  const inventory = { cargo, equipment: {}, shipModel: STARTER_HULL };
  for (const { id } of inventorySlots(inventory)) inventory.equipment[id] = id === "engine" ? STARTER_ENGINE : null;
  upgradeInventory(inventory);
  return inventory;
}

export function upgradeInventory(inventory) {
  let changed = false;
  if (!Object.hasOwn(inventory, "credits")) {
    inventory.credits = STARTING_CREDITS;
    changed = true;
  }
  for (const { id } of inventorySlots(inventory)) {
    if (Object.hasOwn(inventory.equipment, id)) continue;
    inventory.equipment[id] = null;
    changed = true;
  }
  if (inventory.shipModel === STARTER_HULL && !inventory.starterLaserGranted) {
    const cell = inventory.cargo.indexOf(null);
    if (inventory.equipment["weapon-nose"] === null || cell >= 0) {
      if (inventory.equipment["weapon-nose"] === null) {
        inventory.equipment["weapon-nose"] = "starterLaser";
      } else {
        inventory.cargo[cell] = "starterLaser";
      }
      inventory.starterLaserGranted = true;
      changed = true;
    }
  }
  if (inventory.launcherGranted) return changed;
  const cell = inventory.cargo.indexOf(null);
  if (cell < 0) return changed;
  inventory.cargo[cell] = "missile";
  inventory.launcherGranted = true;
  return true;
}

export function moveInventoryItem(inventory, source, requestedDestination) {
  const destination = requestedDestination === undefined
    ? defaultInventoryDestination(inventory, source)
    : requestedDestination;
  if (!canMoveInventoryItem(inventory, source, destination)) return false;

  const item = inventoryItemAt(inventory, source);
  const swapped = inventoryItemAt(inventory, destination);
  const sourceSlots = typeof source === "number" ? inventory.cargo : inventory.equipment;
  const destinationSlots = typeof destination === "number" ? inventory.cargo : inventory.equipment;
  sourceSlots[source] = swapped;
  destinationSlots[destination] = item;
  return true;
}
