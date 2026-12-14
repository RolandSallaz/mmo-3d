import { recordDelivery } from "./career.js";
import { awardExperience } from "./workshop.js";
import { createHash } from "node:crypto";
import { CONTRACT_CARGO, DELIVERY_LOADS, DELIVERY_PORTS, deliveryTerms } from "../shared/delivery-contracts.js";

export function deliveryOffers(inventory, characterId, start) {
  if (inventory.deliveryContract || !Object.hasOwn(DELIVERY_PORTS, start)) return [];
  const origin = DELIVERY_PORTS[start];
  const destinations = Object.entries(DELIVERY_PORTS).filter(([, port]) => port.system !== origin.system);
  const loads = Object.keys(DELIVERY_LOADS);
  const hash = createHash("sha256").update(JSON.stringify([characterId, start, inventory.deliverySerial ?? 0])).digest();
  return Array.from({ length: 3 }, (_, index) => {
    // Keep the route and cargo assigned to each existing offer ID.
    const offset = index * 3;
    const [finish] = destinations.splice(hash[offset] % destinations.length, 1)[0];
    const load = loads.splice(hash[offset + 1] % loads.length, 1)[0];
    const terms = deliveryTerms(start, finish);
    terms.credits += Math.floor(terms.credits * 5 * (inventory.skills?.courier ?? 0) / 100);
    return {
      id: `${hash.subarray(12, 24).toString("hex")}-${index}`, start, finish, load,
      ...terms,
    };
  });
}

export function acceptDeliveryContract(inventory, message, port, characterId) {
  const slot = inventory.cargo.indexOf(null);
  if (slot < 0) return false;
  const offer = deliveryOffers(inventory, characterId, port).find(({ id }) => id === message?.id);
  if (!offer) return false;
  inventory.cargo[slot] = CONTRACT_CARGO;
  inventory.deliveryContract = offer;
  inventory.deliverySerial = (inventory.deliverySerial ?? 0) + 1;
  delete inventory.deliveryFailure;
  return true;
}

export function completeDeliveryContract(inventory, message, port) {
  const contract = inventory.deliveryContract;
  if (!contract || contract.id !== message?.id || contract.finish !== port) return false;
  const slot = inventory.cargo.indexOf(CONTRACT_CARGO);
  if (slot < 0) return false;
  inventory.cargo[slot] = null;
  inventory.credits += contract.credits;
  awardExperience(inventory, 20);
  recordDelivery(inventory);
  delete inventory.deliveryContract;
  return true;
}

export function cancelDeliveryContract(inventory, message) {
  if (!inventory.deliveryContract || inventory.deliveryContract.id !== message?.id) return false;
  for (const ship of [inventory, ...inventory.ownedShips]) {
    const slot = ship.cargo?.indexOf(CONTRACT_CARGO);
    if (slot >= 0) ship.cargo[slot] = null;
    if (ship.storedCargo?.includes(CONTRACT_CARGO)) {
      ship.storedCargo = ship.storedCargo.filter((item) => item !== CONTRACT_CARGO);
    }
  }
  delete inventory.deliveryContract;
  return true;
}
