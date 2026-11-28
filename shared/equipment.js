const BASE_SPEED = 220;
export const STARTER_ENGINE = "engine20";

const ENGINE_TIERS = [
  [STARTER_ENGINE, "Импульс ИД‑20", 20, "#5dbcff", "#d9f4ff"],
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
  id, { name, icon: "engine", speedBonus, speed: BASE_SPEED + speedBonus, turnSpeed: 3.8, exhaust: [outer, inner] },
]));

export const SHIELD_MODELS = {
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
    range: 150,
    damage: 3,
    cooldown: 650,
    color: "#70ddff",
    lifetime: 150,
  },
  pulse: {
    name: "Луч ЛП‑2",
    icon: "pulse",
    range: 430,
    damage: 18,
    cooldown: 390,
    color: "#ffad45",
    lifetime: 190,
  },
  ion: {
    name: "Призма ЛС‑4",
    icon: "ion",
    range: 545,
    damage: 28,
    cooldown: 650,
    color: "#bc84ff",
    lifetime: 245,
  },
};

export const MISSILE_MODEL = {
  name: "Вихрь РК‑5", icon: "pulse", color: "#8cffa9",
  range: 700, damage: 8, cooldown: 2300, salvo: 5, missileHp: 10,
};

export const WEAPON_MODELS = { ...LASER_MODELS, missile: MISSILE_MODEL };

export const WEAPON_MOUNTS = [
  { id: "weapon-left", field: "weaponLeft" },
  { id: "weapon-right", field: "weaponRight" },
  { id: "weapon-nose", field: "weaponNose" },
];
