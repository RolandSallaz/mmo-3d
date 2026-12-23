const BASE_SPEED = 220;

const ENGINE_TIERS = [
  ["engine20", "Импульс ИД‑20", 20, "#5dbcff", "#d9f4ff"],
  ["engine30", "Факел ИД‑30", 30, "#59d6f5", "#c8fcff"],
  ["engine40", "Стриж ИД‑40", 40, "#46dfbc", "#d4fff1"],
  ["engine50", "Комета ИД‑50", 50, "#91e56e", "#ebffce"],
  ["engine60", "Фотон ИД‑60", 60, "#f2d46a", "#fff3b4"],
  ["engine70", "Спектр ИД‑70", 70, "#ffad52", "#fff4cf"],
  ["engine80", "Форсаж ИД‑80", 80, "#ff8052", "#ffe1bb"],
  ["engine", "Вектор ИД‑1", 90, "#ff7528", "#fff0a3"],
  ["engine100", "Пульсар ИД‑100", 100, "#b584ff", "#efd9ff"],
];

export const ENGINE_MODELS = Object.fromEntries(ENGINE_TIERS.map(([id, name, speedBonus, outer, inner]) => [
  id, { name, icon: "engine", speedBonus, speed: BASE_SPEED + speedBonus, turnSpeed: speedBonus <= 30 ? 3.8 : speedBonus <= 60 ? 4.2 : speedBonus <= 80 ? 3.6 : 3.2, exhaust: [outer, inner] },
]));

export const SHIELD_MODELS = {
  prism: {
    name: "Призма СФ‑9", icon: "shield", radius: 46, capacity: 105,
    color: "173, 129, 255", shimmerHues: [255, 305],
  },
  shield: {
    name: "Аурион СФ‑7",
    icon: "shield",
    radius: 42,
    capacity: 65,
    color: "91, 211, 255",
    shimmerHues: [185, 274],
  },
};

const MANEUVERING_THRUSTERS = {
  speed: BASE_SPEED,
  turnSpeed: 2.6,
  exhaust: ["#5dbcff", "#d9f4ff"],
};

export function engineModel(id) {
  return Object.hasOwn(ENGINE_MODELS, id) ? ENGINE_MODELS[id] : MANEUVERING_THRUSTERS;
}

export const LASER_MODELS = {
  starterLaser: {
    name: "Искра ЛП‑1",
    icon: "pulse",
    range: 220,
    damage: 5,
    cooldown: 800,
    color: "#70ddff",
    lifetime: 150,
  },
  pulse: {
    name: "Луч ЛП‑2",
    icon: "pulse",
    range: 370,
    damage: 12,
    cooldown: 450,
    color: "#ffad45",
    lifetime: 190,
  },
  ion: {
    name: "Призма ЛС‑4",
    icon: "ion",
    range: 570,
    damage: 26,
    cooldown: 1150,
    color: "#bc84ff",
    lifetime: 245,
  },
};

const MISSILE_STATS = {
  icon: "pulse", color: "#8cffa9", damage: 14, cooldown: 5000, missileHp: 10,
};

export const MISSILE_MODELS = {
  missile3: { ...MISSILE_STATS, name: "Вихрь РК‑3", salvo: 3, range: 660, price: 1200, minLevel: 4 },
  missile4: { ...MISSILE_STATS, name: "Вихрь РК‑4", salvo: 4, range: 740, price: 2400, minLevel: 7 },
  missile: { ...MISSILE_STATS, name: "Вихрь РК‑5", salvo: 5, range: 820, price: 4200, minLevel: 10 },
};

export const MISSILE_MODEL = MISSILE_MODELS.missile;
export const WEAPON_MODELS = { ...LASER_MODELS, ...MISSILE_MODELS };

export const WEAPON_MOUNTS = [
  { id: "weapon-left", field: "weaponLeft" },
  { id: "weapon-right", field: "weaponRight" },
  { id: "weapon-nose", field: "weaponNose" },
];
