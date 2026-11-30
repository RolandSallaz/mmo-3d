import {
  DELIVERY_CARGO, DELIVERY_REWARD, DELIVERY_REWARD_WEAPON, STARTER_CARGO_SIZE, STARTER_HULL,
  WEAPON_FITMENT_ENGINE, WEAPON_FITMENT_REWARD,
  canMoveInventoryItem, defaultInventoryDestination, hasMountedLaser, inventoryItemAt, inventorySlots,
} from "../shared/inventory.js";

const STARTING_CREDITS = 0;

export function createInventory() {
  const cargo = Array(STARTER_CARGO_SIZE).fill(null);
  const inventory = { cargo, equipment: {}, shipModel: STARTER_HULL };
  upgradeInventory(inventory);
  return inventory;
}

export function upgradeInventory(inventory) {
  let changed = false;
  if (!inventory.ownedShips) {
    inventory.activeShipId = "initial";
    inventory.ownedShips = [{ id: inventory.activeShipId, model: inventory.shipModel ?? "" }];
    changed = true;
  }
  if (!Object.hasOwn(inventory, "credits")) {
    inventory.credits = STARTING_CREDITS;
    changed = true;
  }
  for (const { id } of inventorySlots(inventory)) {
    if (Object.hasOwn(inventory.equipment, id)) continue;
    inventory.equipment[id] = null;
    changed = true;
  }
  if (inventory.shipModel === STARTER_HULL &&
      (inventory.cargo.length !== STARTER_CARGO_SIZE || inventory.storedCargo?.length)) {
    const cargo = inventory.cargo.slice(0, STARTER_CARGO_SIZE);
    const stored = [...inventory.cargo.slice(STARTER_CARGO_SIZE).filter(Boolean), ...(inventory.storedCargo ?? [])];
    while (cargo.length < STARTER_CARGO_SIZE) cargo.push(null);
    for (let slot = 0; slot < cargo.length && stored.length; slot++) {
      if (cargo[slot] !== null) continue;
      cargo[slot] = stored.shift();
    }
    if (inventory.cargo.length !== STARTER_CARGO_SIZE || stored.length !== inventory.storedCargo?.length) {
      inventory.cargo = cargo;
      if (stored.length) inventory.storedCargo = stored;
      else delete inventory.storedCargo;
      changed = true;
    }
  }
  return changed;
}

export function switchInventoryShip(inventory, shipId) {
  if (shipId === inventory.activeShipId) return false;
  const next = inventory.ownedShips.find(({ id }) => id === shipId);
  const current = inventory.ownedShips.find(({ id }) => id === inventory.activeShipId);
  if (!current || !next?.cargo || !next.equipment) return false;

  current.cargo = inventory.cargo;
  current.equipment = inventory.equipment;
  if (inventory.storedCargo?.length) current.storedCargo = inventory.storedCargo;
  inventory.activeShipId = next.id;
  inventory.shipModel = next.model;
  inventory.cargo = next.cargo;
  inventory.equipment = next.equipment;
  if (next.storedCargo?.length) inventory.storedCargo = next.storedCargo;
  else delete inventory.storedCargo;
  delete next.cargo;
  delete next.equipment;
  delete next.storedCargo;
  return true;
}

export function acceptFirstDelivery(inventory) {
  const slot = inventory.cargo.indexOf(null);
  if (inventory.firstDelivery || slot === -1) return false;
  inventory.cargo[slot] = DELIVERY_CARGO;
  inventory.firstDelivery = "accepted";
  return true;
}

export function completeFirstDelivery(inventory) {
  const slot = inventory.cargo.indexOf(DELIVERY_CARGO);
  if (inventory.firstDelivery !== "accepted" || slot === -1) return false;
  inventory.cargo[slot] = DELIVERY_REWARD_WEAPON;
  inventory.credits += DELIVERY_REWARD;
  inventory.firstDelivery = "completed";
  return true;
}

export function acceptWeaponFitment(inventory) {
  if (inventory.firstDelivery !== "completed" || inventory.weaponFitment) return false;
  inventory.weaponFitment = "accepted";
  return true;
}

export function recordWeaponFitmentKill(inventory) {
  if (inventory.weaponFitment !== "accepted" || inventory.weaponFitmentAlienDefeated) return false;
  inventory.weaponFitmentAlienDefeated = true;
  return true;
}

export function completeWeaponFitment(inventory) {
  const slot = inventory.cargo.indexOf(null);
  if (inventory.weaponFitment !== "accepted" || !inventory.weaponFitmentAlienDefeated ||
      slot === -1 || !hasMountedLaser(inventory)) return false;
  inventory.cargo[slot] = WEAPON_FITMENT_ENGINE;
  inventory.credits += WEAPON_FITMENT_REWARD;
  inventory.weaponFitment = "completed";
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
