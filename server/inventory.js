import {
  ARID_REWARD_WEAPON, DELIVERY_CARGO, DELIVERY_REWARD, DELIVERY_REWARD_ENGINE, STARTER_CARGO_SIZE, STARTER_HULL,
  WEAPON_FITMENT_REWARD, COURIER_CARGO_SIZE, COURIER_HULL, MATERIALS_REQUIRED, hasQuestMaterials,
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
  const previousReward = inventory.ownedShips.find(ship => ship.id === "materials-scout" && ship.model === "scout");
  if (previousReward) {
    previousReward.model = COURIER_HULL;
    const ship = previousReward.id === inventory.activeShipId ? inventory : previousReward;
    if (ship === inventory) inventory.shipModel = COURIER_HULL;
    while (ship.cargo.length < COURIER_CARGO_SIZE) ship.cargo.push(null);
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
  if (inventory.firstDelivery === "completed" && !inventory.deliveryEngineGranted) {
    const hasEngine = [inventory, ...inventory.ownedShips].some((ship) =>
      ship.equipment?.engine || ship.cargo?.includes(DELIVERY_REWARD_ENGINE) || ship.storedCargo?.includes(DELIVERY_REWARD_ENGINE));
    const slot = inventory.cargo.indexOf(null);
    if (hasEngine || slot >= 0) {
      if (!hasEngine) inventory.cargo[slot] = DELIVERY_REWARD_ENGINE;
      inventory.deliveryEngineGranted = true;
      changed = true;
    }
  }
  return changed;
}

export function loseShipCargo(inventory, shipId) {
  const ship = shipId === inventory.activeShipId ? inventory : inventory.ownedShips.find(({ id }) => id === shipId);
  if (!ship?.cargo || (!ship.cargo.some(Boolean) && !ship.storedCargo?.length)) return false;
  const lostDeliveryCargo = ship.cargo.includes(DELIVERY_CARGO) || ship.storedCargo?.includes(DELIVERY_CARGO);
  const lost = (item) => ship.cargo.includes(item) || ship.storedCargo?.includes(item);
  if (inventory.firstDelivery === "completed" && inventory.aridFlight !== "completed" && lost(DELIVERY_REWARD_ENGINE)) {
    inventory.aridEngineReplacement = true;
    delete inventory.aridFlight;
  }
  if (inventory.aridFlight === "completed" && inventory.weaponFitment !== "completed" && lost(ARID_REWARD_WEAPON)) {
    inventory.aridWeaponReplacement = true;
    inventory.aridFlight = "accepted";
  }
  ship.cargo.fill(null);
  delete ship.cargoExtras;
  delete ship.storedCargo;
  if (lostDeliveryCargo && inventory.firstDelivery === "accepted") delete inventory.firstDelivery;
  return true;
}

export function switchInventoryShip(inventory, shipId) {
  if (shipId === inventory.activeShipId) return false;
  const next = inventory.ownedShips.find(({ id }) => id === shipId);
  const current = inventory.ownedShips.find(({ id }) => id === inventory.activeShipId);
  if (!current || !next?.cargo || !next.equipment) return false;

  current.cargo = inventory.cargo;
  current.equipment = inventory.equipment;
  current.cargoExtras = inventory.cargoExtras;
  if (inventory.storedCargo?.length) current.storedCargo = inventory.storedCargo;
  inventory.activeShipId = next.id;
  inventory.shipModel = next.model;
  inventory.cargo = next.cargo;
  inventory.equipment = next.equipment;
  inventory.cargoExtras = next.cargoExtras;
  delete next.cargoExtras;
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
  inventory.cargo[slot] = DELIVERY_REWARD_ENGINE;
  inventory.deliveryEngineGranted = true;
  inventory.credits += DELIVERY_REWARD;
  inventory.firstDelivery = "completed";
  return true;
}

export function acceptAridFlight(inventory) {
  if (inventory.firstDelivery !== "completed" || inventory.aridFlight) return false;
  if (inventory.aridEngineReplacement) {
    const slot = inventory.cargo.indexOf(null);
    if (slot < 0) return false;
    inventory.cargo[slot] = DELIVERY_REWARD_ENGINE;
    delete inventory.aridEngineReplacement;
  }
  inventory.aridFlight = "accepted";
  return true;
}

export function completeAridFlight(inventory) {
  const slot = inventory.cargo.indexOf(null);
  if (inventory.aridFlight !== "accepted" || (!inventory.equipment.engine && !inventory.aridWeaponReplacement) || slot < 0) return false;
  inventory.cargo[slot] = ARID_REWARD_WEAPON;
  inventory.aridFlight = "completed";
  delete inventory.aridWeaponReplacement;
  return true;
}

export function acceptWeaponFitment(inventory) {
  if (inventory.aridFlight !== "completed" || inventory.weaponFitment) return false;
  inventory.weaponFitment = "accepted";
  return true;
}

export function recordWeaponFitmentAsteroid(inventory) {
  if (inventory.aridFlight !== "completed" || inventory.weaponFitment !== "accepted" || inventory.weaponFitmentAsteroidDestroyed) return false;
  inventory.weaponFitmentAsteroidDestroyed = true;
  return true;
}

export function completeWeaponFitment(inventory) {
  if (inventory.aridFlight !== "completed" || inventory.weaponFitment !== "accepted" ||
      !inventory.weaponFitmentAsteroidDestroyed || !hasMountedLaser(inventory)) return false;
  inventory.credits += WEAPON_FITMENT_REWARD;
  inventory.weaponFitment = "completed";
  return true;
}

export function acceptMaterialsQuest(inventory) {
  if (inventory.weaponFitment !== "completed" || inventory.materialsQuest) return false;
  inventory.materialsQuest = "accepted";
  return true;
}

export function completeMaterialsQuest(inventory) {
  if (inventory.materialsQuest !== "accepted" || !hasQuestMaterials(inventory)) return false;
  for (const [item, amount] of Object.entries(MATERIALS_REQUIRED)) {
    const extras = inventory.cargoExtras?.[item] ?? 0;
    const taken = Math.min(extras, amount);
    if (taken) inventory.cargoExtras[item] -= taken;
    for (let index = taken; index < amount; index++) inventory.cargo[inventory.cargo.indexOf(item)] = null;
  }
  const equipment = Object.fromEntries(inventorySlots({ shipModel: COURIER_HULL }).map(({ id }) => [id, null]));
  inventory.ownedShips.push({ id: "materials-scout", model: COURIER_HULL, cargo: Array(COURIER_CARGO_SIZE).fill(null), equipment });
  inventory.materialsQuest = "completed";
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
