import { ENGINE_MODELS, LASER_MODELS, MISSILE_MODEL, SHIELD_MODELS, WEAPON_MOUNTS } from "./equipment.js";

export const CARGO_SIZE = 24;
export const STARTER_CARGO_SIZE = 4;
export const STARTER_HULL = "capsule";
export const STARTER_HP = 20;
export const DELIVERY_CARGO = "lumenaFreight";
export const DELIVERY_REWARD = 150;
export const DELIVERY_REWARD_ENGINE = "engine20";
export const ARID_REWARD_WEAPON = "starterLaser";
export const NOCTIL_NAME = "Ноктил";
export const NOCTIL_SLIME = "noctilSlime";
export const NOCTIL_LOOT_RADIUS = 13;
export const NOCTIL_PICKUP_RANGE = 36;
export const WEAPON_FITMENT_REWARD = 75;

export const SHIP_SLOTS = [
  { id: "engine", type: "engine", name: "Двигатель", icon: "engine" },
  { id: "shield", type: "shield", name: "Щит", icon: "shield" },
  { id: "module", type: "module", name: "Модуль", icon: "scanner" },
  ...WEAPON_MOUNTS.map(({ id }, index) => ({
    id, type: "weapon", name: ["Левое оружие", "Правое оружие", "Носовое оружие"][index], icon: "pulse",
  })),
];

export const ITEMS = {
  ...Object.fromEntries(Object.entries(ENGINE_MODELS).map(([id, model]) => [id, {
    ...model, slot: "engine", description: `+${model.speedBonus} ед/с к максимальной скорости корабля.`,
  }])),
  shield: { ...SHIELD_MODELS.shield, slot: "shield", description: "Генератор сферического энергетического поля вокруг корпуса." },
  scanner: { name: "Сканер сектора", slot: "module", description: "Бортовой модуль для исследования пространства." },
  alloy: { name: "Титановый сплав", description: "Материал для ремонта и производства." },
  [NOCTIL_SLIME]: { name: "Сгусток слизи Ноктила", description: "Вязкий бирюзовый сгусток, оставшийся после гибели Ноктила." },
  [DELIVERY_CARGO]: {
    name: "Груз Люмены", icon: "lumena-freight", questItem: true,
    description: "Квестовый контейнер. Сдаётся на грузовой станции Люмены.",
  },
  pulse: { ...LASER_MODELS.pulse, slot: "weapon", description: "Импульсная лазерная пушка." },
  starterLaser: { ...LASER_MODELS.starterLaser, slot: "weapon", description: "Лёгкий лазер для стартовой капсулы." },
  ion: { ...LASER_MODELS.ion, slot: "weapon", description: "Фиолетовый дальнобойный лазер." },
  missile: { ...MISSILE_MODEL, slot: "weapon", description: "Пять ракет веером с наведением на выбранный корабль." },
};

export const CAPSULE_SLOTS = SHIP_SLOTS.filter(({ type, id }) => type !== "weapon" || id === "weapon-nose");

export function inventorySlots(inventory) {
  return inventory?.shipModel === STARTER_HULL ? CAPSULE_SLOTS : SHIP_SLOTS;
}

export function hasMountedLaser(inventory) {
  return inventorySlots(inventory).some(({ type, id }) =>
    type === "weapon" && Object.hasOwn(LASER_MODELS, inventory?.equipment[id]));
}

function shipSlot(inventory, position) {
  return inventorySlots(inventory).find(({ id }) => id === position);
}

export function inventoryItemAt(inventory, position) {
  if (!inventory) return undefined;
  if (Number.isInteger(position)) return inventory.cargo[position];
  if (shipSlot(inventory, position)) return inventory.equipment[position];
}

function fits(inventory, position, item) {
  return Number.isInteger(position) || item === null ||
    (!ITEMS[item]?.questItem && shipSlot(inventory, position)?.type === ITEMS[item]?.slot);
}

export function canMoveInventoryItem(inventory, source, destination) {
  if (source === destination) return false;
  const item = inventoryItemAt(inventory, source);
  const swapped = inventoryItemAt(inventory, destination);
  return Boolean(item) && swapped !== undefined && fits(inventory, destination, item) && fits(inventory, source, swapped);
}

export function defaultInventoryDestination(inventory, source) {
  const item = inventoryItemAt(inventory, source);
  if (!item) return undefined;
  if (typeof source === "string") {
    const empty = inventory.cargo.indexOf(null);
    return empty < 0 ? undefined : empty;
  }
  const compatible = inventorySlots(inventory).filter(({ type }) => type === ITEMS[item].slot);
  return (compatible.find(({ id }) => inventory.equipment[id] === null) ?? compatible[0])?.id;
}
