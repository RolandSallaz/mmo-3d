import { createHash } from "node:crypto";
import { CONTRACT_CARGO, DELIVERY_LOADS, DELIVERY_PORTS } from "../shared/delivery-contracts.js";
import { systemRoute } from "../shared/world.js";

export function deliveryOffers(inventory, characterId, start) {
  if (inventory.deliveryContract || !Object.hasOwn(DELIVERY_PORTS, start)) return [];
  const origin = DELIVERY_PORTS[start];
  const destinations = Object.entries(DELIVERY_PORTS).filter(([, port]) => port.system !== origin.system);
  const loads = Object.keys(DELIVERY_LOADS);
  const hash = createHash("sha256").update(JSON.stringify([characterId, start, inventory.deliverySerial ?? 0])).digest();
  return Array.from({ length: 3 }, (_, index) => {
    const [finish, port] = destinations.splice(hash[index * 3] % destinations.length, 1)[0];
    const load = loads.splice(hash[index * 3 + 1] % loads.length, 1)[0];
    const jumps = systemRoute(origin.system, port.system).length - 1;
    return {
      id: `${hash.subarray(12, 24).toString("hex")}-${index}`, start, finish, load,
      credits: 105 + jumps * 35 + (hash[index * 3 + 2] % 9) * 5,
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
  return true;
}

export function completeDeliveryContract(inventory, message, port) {
  const contract = inventory.deliveryContract;
  if (!contract || contract.id !== message?.id || contract.finish !== port) return false;
  const slot = inventory.cargo.indexOf(CONTRACT_CARGO);
  if (slot < 0) return false;
  inventory.cargo[slot] = null;
  inventory.credits += contract.credits;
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
