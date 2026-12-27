import { ORE_VALUES, oreSpace } from "../shared/ore-market.js";
import { catalogLevelRequirement, catalogPrice, oreCompensation } from "../shared/workshop.js";
import { awardExperience } from "./workshop.js";
import {
  ARID_REWARD_WEAPON, DELIVERY_CARGO, DELIVERY_REWARD_ENGINE, STARTER_CARGO_SIZE, STARTER_HULL,
  QUEST_NOCTIL_COUNT, hasWorkingEngine, strizhObjectivesComplete, WEAPON_FITMENT_REWARD, COURIER_CARGO_SIZE, COURIER_HULL,
  ITEMS, REPAIR_DROID, storageAt, isStackableCargo, canStoreItem, canWithdrawTo, canMoveInventoryItem, defaultInventoryDestination,
  hasMountedLaser, inventoryItemAt, inventorySlots,
} from "../shared/inventory.js";
import { CONTRACT_CARGO, FIRST_DELIVERY, deliveryFine } from "../shared/delivery-contracts.js";

const STARTING_CREDITS = 0;

export function createInventory() {
  const cargo = Array(STARTER_CARGO_SIZE).fill(null);
  const inventory = { cargo, equipment: { module: REPAIR_DROID }, shipModel: STARTER_HULL };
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
    changed = true;
  }
  for (const entry of inventory.ownedShips) {
    if (entry.model !== COURIER_HULL) continue;
    const ship = entry.id === inventory.activeShipId ? inventory : entry;
    if (!ship.cargo || !ship.equipment) continue;
    const cargo = ship.cargo.slice(0, COURIER_CARGO_SIZE);
    const reserve = [...ship.cargo.slice(COURIER_CARGO_SIZE).filter(Boolean), ...(ship.storedCargo ?? [])];
    const hadNoseSlot = Object.hasOwn(ship.equipment, "weapon-nose");
    if (hadNoseSlot) {
      if (ship.equipment["weapon-nose"]) reserve.push(ship.equipment["weapon-nose"]);
      delete ship.equipment["weapon-nose"];
      changed = true;
    }
    while (cargo.length < COURIER_CARGO_SIZE) cargo.push(null);
    for (let slot = 0; slot < cargo.length && reserve.length; slot++) {
      if (cargo[slot] === null) cargo[slot] = reserve.shift();
    }
    if (hadNoseSlot || cargo.length !== ship.cargo.length || reserve.length !== (ship.storedCargo?.length ?? 0)) {
      ship.cargo = cargo;
      if (reserve.length) ship.storedCargo = reserve;
      else delete ship.storedCargo;
      changed = true;
    }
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

export function wearEquipment(inventory, shipId, amount) {
  const ship = shipId === inventory.activeShipId ? inventory : inventory.ownedShips.find(({ id }) => id === shipId);
  let changed = false;
  for (const [slot, item] of Object.entries(ship?.equipment ?? {})) {
    if (!item || ship.wear?.[slot] >= 100) continue;
    ship.wear ??= {};
    ship.wear[slot] = Math.min(100, (ship.wear[slot] ?? 0) + amount);
    changed = true;
  }
  return changed;
}

export function loseShipCargo(inventory, shipId) {
  const ship = shipId === inventory.activeShipId ? inventory : inventory.ownedShips.find(({ id }) => id === shipId);
  if (!ship?.cargo) return false;
  const protectedCargo = (item) => item !== CONTRACT_CARGO && ITEMS[item]?.questItem;
  const reserve = ship.storedCargo ?? [];
  const lost = new Set([...ship.cargo, ...reserve].filter((item) => item && !protectedCargo(item)));
  if (!lost.size) return false;
  for (const i of ship.cargo.keys()) if (lost.has(ship.cargo[i])) delete ship.wear?.[i];
  const payout = inventory.orePolicies?.includes(shipId) && oreCompensation(ship);
  if (payout) {
    inventory.lastOrePayout = payout;
    inventory.credits += inventory.lastOrePayout;
    inventory.orePolicies = inventory.orePolicies.filter((id) => id !== shipId);
  }
  const contract = inventory.deliveryContract;
  if (contract && lost.has(CONTRACT_CARGO)) {
    const fine = deliveryFine(contract.credits);
    inventory.credits -= fine;
    inventory.deliveryFailure = { contract: { id: contract.id, load: contract.load, fine } };
    delete inventory.deliveryContract;
  }
  if (inventory.firstDelivery === "completed" && inventory.aridFlight !== "completed" && lost.has(DELIVERY_REWARD_ENGINE)) {
    inventory.aridEngineReplacement = true;
    delete inventory.aridFlight;
  }
  if (inventory.aridFlight === "completed" && inventory.weaponFitment !== "completed" && lost.has(ARID_REWARD_WEAPON)) {
    inventory.aridWeaponReplacement = true;
    inventory.aridFlight = "accepted";
  }
  ship.cargo = ship.cargo.map((item) => protectedCargo(item) ? item : null);
  const keptReserve = reserve.filter(protectedCargo);
  if (keptReserve.length) ship.storedCargo = keptReserve;
  else delete ship.storedCargo;
  delete ship.cargoExtras;
  return true;
}

export function switchInventoryShip(inventory, shipId, port) {
  if (shipId === inventory.activeShipId) return false;
  const next = inventory.ownedShips.find(({ id }) => id === shipId);
  const current = inventory.ownedShips.find(({ id }) => id === inventory.activeShipId);
  if (!current || !next?.cargo || !next.equipment) return false;

  // A parked hull cannot carry bulk goods to the next port remotely.
  if (port) {
    for (const [slot, item] of inventory.cargo.entries()) {
      if (Object.hasOwn(ORE_VALUES, item)) depositAtStation(inventory, slot, port);
    }
  }
  current.cargo = inventory.cargo;
  current.equipment = inventory.equipment;
  if (inventory.wear) current.wear = inventory.wear;
  if (next.wear) inventory.wear = next.wear;
  else delete inventory.wear;
  delete next.wear;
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
  if (slot === -1 || (inventory.firstDelivery && inventory.firstDelivery !== "failed")) return false;
  inventory.cargo[slot] = DELIVERY_CARGO;
  inventory.firstDelivery = "accepted";
  delete inventory.deliveryFailure;
  return true;
}

export function completeFirstDelivery(inventory) {
  const slot = inventory.cargo.indexOf(DELIVERY_CARGO);
  if (inventory.firstDelivery !== "accepted" || slot === -1) return false;
  inventory.cargo[slot] = DELIVERY_REWARD_ENGINE;
  inventory.deliveryEngineGranted = true;
  inventory.credits += FIRST_DELIVERY.credits;
  awardExperience(inventory, 10);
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
  if (inventory.aridFlight !== "accepted" || (!hasWorkingEngine(inventory) && !inventory.aridWeaponReplacement) || slot < 0) return false;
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

export function recordQuestAsteroid(inventory) {
  if (inventory.materialsQuest === "accepted" && !inventory.materialsQuestAsteroidDestroyed) {
    inventory.materialsQuestAsteroidDestroyed = true;
    return true;
  }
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

export function recordQuestNoctil(inventory) {
  const count = inventory.materialsQuestNoctils ?? 0;
  if (inventory.materialsQuest !== "accepted" || count >= QUEST_NOCTIL_COUNT) return false;
  inventory.materialsQuestNoctils = count + 1;
  return true;
}

export function completeMaterialsQuest(inventory) {
  if (inventory.materialsQuest !== "accepted" || !strizhObjectivesComplete(inventory)) return false;
  const equipment = Object.fromEntries(inventorySlots({ shipModel: COURIER_HULL }).map(({ id }) => [id, null]));
  inventory.ownedShips.push({ id: "materials-scout", model: COURIER_HULL, cargo: Array(COURIER_CARGO_SIZE).fill(null), equipment });
  inventory.materialsQuest = "completed";
  return true;
}

export function buyEquipment(inventory, { item, side, quantity, total }) {
  const price = catalogPrice(inventory, item);
  if (price === undefined || side !== "buy" || quantity !== 1 || total !== price) return "Проверьте количество и цену.";
  const restriction = catalogLevelRequirement(inventory, item);
  if (restriction) return restriction;
  if (inventory.credits < price) return "Недостаточно кредитов.";
  const slot = inventory.cargo.indexOf(null);
  if (slot < 0) return "В трюме нет свободной ячейки.";
  inventory.cargo[slot] = item;
  inventory.credits -= price;
}

export function tradeOre(inventory, { item, side, quantity }, total) {
  const { cargo } = inventory;
  const slots = cargo.flatMap((entry, slot) => entry === item ? [slot] : []);
  const extras = inventory.cargoExtras?.[item] ?? 0;
  if (side === "buy") {
    if (quantity > oreSpace(inventory)) return "Превышена вместимость рудного отсека.";
    if (inventory.credits < total) return "Недостаточно кредитов.";
    if (!slots.length) {
      const empty = cargo.indexOf(null);
      if (empty < 0) return "В трюме нет свободной ячейки.";
      cargo[empty] = item;
    }
    const addedExtras = quantity - Number(!slots.length);
    if (addedExtras) {
      inventory.cargoExtras ??= {};
      inventory.cargoExtras[item] = extras + addedExtras;
    }
    inventory.credits -= total;
  } else {
    if (slots.length + extras < quantity) return "В трюме недостаточно этой руды.";
    if (extras) {
      if (quantity < extras) inventory.cargoExtras[item] -= quantity;
      else delete inventory.cargoExtras[item];
    }
    for (const slot of slots.slice(0, Math.max(0, quantity - extras))) cargo[slot] = null;
    inventory.credits += total;
  }
}

// Sell first so the same exchange can reuse both credits and cargo slots.
// updateInventory also returns a snapshot on rejection, so never mutate it on partial success.
export function exchangeOre(inventory, lines) {
  const draft = structuredClone(inventory);
  for (const side of ["sell", "buy"]) {
    for (const line of lines) {
      if (line.side !== side) continue;
      const error = tradeOre(draft, line, line.total);
      if (error) return error;
    }
  }
  Object.assign(inventory, draft);
}

export function storeAtPort(inventory, port, item, quantity) {
  const storage = port && Object.hasOwn(ORE_VALUES, item)
    ? ((inventory.oreStores ??= {})[port] ??= {})
    : (inventory.stationStorage ??= {});
  storage[item] = (storage[item] ?? 0) + quantity;
}

function storeWear(inventory, item, position) {
  if (!inventory.wear?.[position]) return;
  inventory.storageWear ??= {};
  (inventory.storageWear[item] ??= []).push(inventory.wear[position]);
  delete inventory.wear[position];
}

export function unloadToStation(inventory, port) {
  const items = [...inventory.cargo, ...(inventory.storedCargo ?? []), ...Object.values(inventory.equipment)]
    .filter((item) => item && item !== CONTRACT_CARGO);
  if (!items.length) return false;
  inventory.cargo.forEach((item, i) => storeWear(inventory, item, i));
  for (const [slot, item] of Object.entries(inventory.equipment)) storeWear(inventory, item, slot);
  for (const item of items) storeAtPort(inventory, port, item, 1);
  for (const [item, count] of Object.entries(inventory.cargoExtras ?? {})) {
    if (items.includes(item)) storeAtPort(inventory, port, item, count);
  }
  inventory.cargo = inventory.cargo.map((item) => item === CONTRACT_CARGO ? item : null);
  if (inventory.storedCargo?.includes(CONTRACT_CARGO)) {
    inventory.storedCargo = inventory.storedCargo.filter((item) => item === CONTRACT_CARGO);
  } else delete inventory.storedCargo;
  delete inventory.cargoExtras;
  for (const slot of Object.keys(inventory.equipment)) inventory.equipment[slot] = null;
  return true;
}

export function depositAtStation(inventory, source, port) {
  if (!canStoreItem(inventory, source)) return false;
  const item = inventoryItemAt(inventory, source);
  const fromCargo = Number.isInteger(source);
  const stack = fromCargo && inventory.cargo.indexOf(item) === source;
  const amount = 1 + (stack ? inventory.cargoExtras?.[item] ?? 0 : 0);
  storeWear(inventory, item, source);
  storeAtPort(inventory, port, item, amount);
  if (stack && inventory.cargoExtras) delete inventory.cargoExtras[item];
  const slots = fromCargo ? inventory.cargo : inventory.equipment;
  slots[source] = null;
  return true;
}

export function withdrawFromStation(inventory, item, destination, port) {
  const stock = storageAt(inventory, port)[item];
  if (!Object.hasOwn(ITEMS, item) || !stock) return false;
  const stackable = isStackableCargo(item);
  const existing = stackable ? inventory.cargo.indexOf(item) : -1;
  const slot = destination === undefined ? (existing >= 0 ? existing : inventory.cargo.indexOf(null)) : destination;
  if (!canWithdrawTo(inventory, item, slot, port)) return false;
  const amount = Object.hasOwn(ORE_VALUES, item)
    ? Math.min(oreSpace(inventory), stock)
    : stackable ? stock : 1;
  if (!amount) return false;
  // Stacks share a single extras counter. Move the existing stack to the chosen empty cell.
  if (existing >= 0 && inventory.cargo[slot] === null) inventory.cargo[existing] = null;
  inventory.cargo[slot] = item;
  const wear = inventory.storageWear?.[item]?.pop();
  if (wear) (inventory.wear ??= {})[slot] = wear;
  const extras = amount - (existing >= 0 ? 0 : 1);
  if (extras) {
    inventory.cargoExtras ??= {};
    inventory.cargoExtras[item] = (inventory.cargoExtras[item] ?? 0) + extras;
  }
  let remaining = amount;
  for (const storage of [inventory.oreStores?.[port], inventory.stationStorage]) {
    if (!storage?.[item] || !remaining) continue;
    const moved = Math.min(storage[item], remaining);
    remaining -= moved;
    storage[item] -= moved;
    if (!storage[item]) delete storage[item];
  }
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
  const from = inventory.wear?.[source], to = inventory.wear?.[destination];
  delete inventory.wear?.[source];
  delete inventory.wear?.[destination];
  if (from) inventory.wear[destination] = from;
  if (to) inventory.wear[source] = to;
  sourceSlots[source] = swapped;
  destinationSlots[destination] = item;
  return true;
}
