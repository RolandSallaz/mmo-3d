import { oreSpace, ORE_VALUES } from "./ore-market.js";
import { FRONTIER_ITEMS } from "./frontier.js";
import { ENGINE_MODELS, LASER_MODELS, MISSILE_MODELS, SHIELD_MODELS, WEAPON_MOUNTS } from "./equipment.js";
import { CONTRACT_CARGO } from "./delivery-contracts.js";

export const CARGO_SIZE = 24;
export const STARTER_CARGO_SIZE = 4;
export const STARTER_HULL = "capsule";
export const STARTER_HP = 20;
export const SCOUT_HP = 100;
export const BUILDABLE_HULLS = {
  vega: { name: "Вега М‑3", hp: 100, cargo: 10, speedDelta: -75 },
  scout: { branch: "Универсальная", name: "Лёгкий разведчик", hp: SCOUT_HP, cargo: CARGO_SIZE, speedDelta: 0 },
  falcon: { branch: "Боевая", laserCooldownReduction: 15, name: "Сапсан Р‑4", hp: 80, cargo: 12, speedDelta: 55 },
  atlasFreighter: { branch: "Грузовая", name: "Атлант Т‑6", hp: 145, cargo: 36, speedDelta: -55 },
};

export function hullHp(model) {
  return model === STARTER_HULL ? STARTER_HP : BUILDABLE_HULLS[model]?.hp ?? SCOUT_HP;
}

export const DELIVERY_CARGO = "lumenaFreight";
export const DELIVERY_REWARD_ENGINE = "engine20";
export const ARID_REWARD_WEAPON = "starterLaser";
export const NOCTIL_NAME = "Ноктил";
export const NOCTIL_SLIME = "noctilSlime";
export const NOCTIL_LOOT_RADIUS = 13;
export const NOCTIL_PICKUP_RANGE = 36;
export const COURIER_HULL = "courier";
export const COURIER_CARGO_SIZE = 8;
export const QUEST_NOCTIL_COUNT = 2;
export const REPAIR_DROID = "repairDroid";
export const REPAIR_DROID_PRICE = 340;

export function repairDroidDeployed({ repairDroid, online, hp, landing }) {
  return repairDroid && online && hp > 0 &&
    landing !== "launching" && landing !== "landing" && landing !== "landed";
}

export function strizhObjectivesComplete(inventory) {
  return Boolean(inventory?.materialsQuestAsteroidDestroyed) && inventory.materialsQuestNoctils >= QUEST_NOCTIL_COUNT;
}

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
  ...FRONTIER_ITEMS,
  ...Object.fromEntries(Object.entries(ENGINE_MODELS).map(([id, model]) => [id, {
    ...model, slot: "engine", price: ({ engine20: 80, engine30: 130, engine40: 240 })[id],
    description: `+${model.speedBonus} ед/с к скорости. Поворот с основным двигателем — ${model.turnSpeed} рад/с.`,
  }])),
  prism: { ...SHIELD_MODELS.prism, slot: "shield", description: "Редкий щит из иридия. Ёмкость 105 ед. Изучается по образцам из аномалий." },
  shield: { ...SHIELD_MODELS.shield, price: 600, slot: "shield", description: "Генератор сферического энергетического поля вокруг корпуса." },
  separator: { name: "Сепаратор руды", slot: "module", icon: "scanner", description: "+20% к сбору руды в космосе. Бонус накапливается и складывается с навыком шахтёра." },
  capacitor: { name: "Буфер поля", slot: "module", icon: "shield", description: "+30 к максимальной ёмкости установленного щита. Без щита не действует." },
  scanner: { name: "Сканер сектора", slot: "module", description: "Бортовой модуль для исследования пространства." },
  [REPAIR_DROID]: {
    name: "Дроид-ремонтник", slot: "module", price: REPAIR_DROID_PRICE,
    description: "Сопровождает корабль в полёте и восстанавливает 1 ед. прочности корпуса в секунду.",
  },
  ironOre: { name: "Железная руда", description: "Каменная порода с включениями железа.", oreColor: "#bf8065" },
  copperOre: { name: "Медная руда", description: "Руда с зеленоватыми прожилками меди.", oreColor: "#70c49b" },
  cobaltOre: { name: "Кобальтовая руда", description: "Тяжёлая руда с синими минеральными включениями.", oreColor: "#719ef0" },
  iridiumOre: { name: "Иридиевая руда", description: "Редкая порода с фиолетовым отблеском.", oreColor: "#c4a1ef" },
  alloy: { name: "Титановый сплав", description: "Материал для ремонта и производства." },
  [NOCTIL_SLIME]: { name: "Сгусток слизи Ноктила", description: "Вязкий бирюзовый сгусток, оставшийся после гибели Ноктила." },
  [DELIVERY_CARGO]: {
    name: "Стартовый груз", icon: "lumena-freight", questItem: true,
    description: "Квестовый контейнер сохраняется при гибели. Сдаётся на торговой станции родной системы.",
  },
  [CONTRACT_CARGO]: {
    name: "Опломбированный контейнер", icon: "lumena-freight", questItem: true,
    description: "Груз по межсистемному контракту. Передаётся получателю через доску заданий.",
  },
  pulse: { ...LASER_MODELS.pulse, price: 520, slot: "weapon", description: "Импульсная лазерная пушка." },
  starterLaser: { ...LASER_MODELS.starterLaser, price: 90, slot: "weapon", description: "Лёгкий лазер для стартовой капсулы." },
  ion: { ...LASER_MODELS.ion, slot: "weapon", description: "Фиолетовый дальнобойный лазер." },
  ...Object.fromEntries(Object.entries(MISSILE_MODELS).map(([id, model]) => [id, {
    ...model, slot: "weapon", description: `Ракет в залпе: ${model.salvo}. После запуска наводятся на выбранный корабль.`,
  }])),
};

export function isStackableCargo(item) {
  return item === NOCTIL_SLIME || ITEMS[item]?.stackable === true || Boolean(ITEMS[item]?.oreColor);
}

export const CAPSULE_SLOTS = SHIP_SLOTS.filter(({ type, id }) => type !== "weapon" || id === "weapon-nose");

const COURIER_SLOTS = [...SHIP_SLOTS.filter(({ id }) => id !== "weapon-nose"),
  { id: "engine-secondary", type: "engine", name: "Правый двигатель", icon: "engine" },
].map(slot => {
  if (slot.id === "engine") return { ...slot, name: "Левый двигатель" };
  if (slot.id === "weapon-left") return { ...slot, name: "Левое кормовое оружие" };
  if (slot.id === "weapon-right") return { ...slot, name: "Правое кормовое оружие" };
  return slot;
});

export function inventorySlots(inventory) {
  if (inventory?.shipModel === COURIER_HULL) return COURIER_SLOTS;
  return inventory?.shipModel === STARTER_HULL ? CAPSULE_SLOTS : SHIP_SLOTS;
}

export function workingEquipment({ equipment, wear }) {
  const active = { ...equipment };
  for (const slot of Object.keys(active)) if (wear?.[slot] >= 100) active[slot] = null;
  return active;
}

export function hasWorkingEngine(inventory) {
  return Boolean(inventory?.equipment.engine && !(inventory.wear?.engine >= 100));
}

export function hasMountedLaser(inventory) {
  return inventorySlots(inventory).some(({ type, id }) =>
    type === "weapon" && !(inventory?.wear?.[id] >= 100) && Object.hasOwn(LASER_MODELS, inventory?.equipment[id]));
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

export function canStoreItem(inventory, source) {
  const item = inventoryItemAt(inventory, source);
  return Boolean(item) && item !== CONTRACT_CARGO;
}

// Previously stored ore remains claimable from the old shared warehouse.
export function storageAt(inventory, port) {
  const contents = { ...inventory?.stationStorage };
  for (const [id, amount] of Object.entries(inventory?.oreStores?.[port] ?? {})) {
    contents[id] = (contents[id] ?? 0) + amount;
  }
  return contents;
}

export function canWithdrawTo(inventory, item, slot, port) {
  if (!Number.isInteger(slot) || !Object.hasOwn(ITEMS, item) || !storageAt(inventory, port)[item]) return false;
  if (Object.hasOwn(ORE_VALUES, item) && !oreSpace(inventory)) return false;
  const target = inventory.cargo[slot];
  return target === null || (target === item && isStackableCargo(item));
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
