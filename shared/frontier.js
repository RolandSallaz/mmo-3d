// Shared catalogue. The server owns combat, clocks and rewards.
export const RARITIES = {
  common: ["Обычный", "#c0c9db"], improved: ["Улучшенный", "#83df95"],
  rare: ["Редкий", "#75baff"], epic: ["Эпический", "#ca9aff"],
  legendary: ["Легендарный", "#ffcf68"], alien: ["Инопланетный", "#60eadf"],
};

export const SPECIES = {
  vespid: { name: "Веспид", boss: "Королева роя", color: "#ffda72", sector: "hive",
    drop: "Хитин роя", trait: "Быстро сближаются и выпускают парные заряды" },
  ignid: { name: "Игнид", boss: "Сердце магмы", color: "#ff8051", sector: "caldera",
    drop: "Плазма игнида", trait: "Попадания вызывают горение на 3 секунды" },
  phantom: { name: "Фантом", boss: "Тень Миража", color: "#c998ff", sector: "mirage",
    drop: "Фазовая ткань", trait: "Уходят из захвата на 2 секунды каждые 10 секунд" },
  ferrite: { name: "Феррит", boss: "Страж Кузни", color: "#f0a487", sector: "foundry",
    drop: "Ферритовая броня", trait: "Восстанавливают броню после паузы в обстреле" },
  devourer: { name: "Пожиратель", boss: "Левиафан", color: "#7ef7ac", sector: "abyss",
    drop: "Сингулярное ядро", trait: "Поглощают энергию щита для собственного лечения" },
};

// Each hunting ground has a single entrance. Coordinates are relative to Lumena.
export const HABITATS = [
  ["vespid", "Улей", "zenith", 145000, 50000],
  ["ignid", "Кальдера", "ochre", 55000, 317000],
  ["phantom", "Мираж", "drift", -190000, 120000],
  ["ferrite", "Кузня", "crucible", 62000, 158000],
  ["devourer", "Бездна", "deep-field", -46000, 147000],
].map(([species, label, entrance, offsetX, offsetY]) => {
  const { sector:id, color, boss, drop } = SPECIES[species];
  return { id, species, label, entrance, offsetX, offsetY, color, kind:"hunt",
    fieldId:"hunt:"+id, radius:2200, description:boss+" · "+drop };
});

export const VARIANTS = {};
export const SALVAGE = {
  frostShard: { name: "Ледяной осколок", rarity: "rare", description: "Кристалл крионита. Добывается в поясах." },
  sovereignCore: { name: "Ядро вожака", rarity: "legendary", description: "Трофей за победу над боссом." },
};
for (const [id, species] of Object.entries(SPECIES)) {
  const item = id + "Part";
  SALVAGE[item] = { name: species.drop, rarity: "rare", description: species.name + " · " + species.trait };
  for (const [suffix, name, hp, radius] of [["", species.name, 18, 22],
    ["Elite", species.name + " · элита", 48, 32], ["Boss", species.boss, 240, 60]]) {
    VARIANTS[id + suffix] = { name, hp, radius, species:id, item, color:species.color,
      boss:suffix === "Boss", elite:suffix === "Elite" };
  }
}
export const ACTIVE_MODULES = {
  afterburner: ["Форсаж", 18, "Ускорение на 60% на 4 с", "improved", 45, { vespidPart:1, copperOre:2 }],
  shieldSurge: ["Импульс щита", 28, "Восстанавливает до 35 единиц щита", "rare", 85, { frostShard:2, cobaltOre:2 }],
  empPulse: ["ЭМИ", 30, "Прерывает подготовку атак существ в радиусе 300 на 4 с", "epic", 130, { ignidPart:2, alloy:1 }],
  decoy: ["Ложная цель", 22, "Уводит нацеленные ракеты и заряды пришельцев", "rare", 75, { vespidPart:2, ironOre:3 }],
  cloak: ["Маскировка", 32, "На 6 с скрывает от диких существ. Стрельба снимает эффект", "epic", 145, { phantomPart:2, iridiumOre:2 }],
  gravityWell: ["Гравитационный захват", 24, "Удерживает выбранное существо в радиусе 360 на 5 с", "epic", 110, { ferritePart:2, alloy:1 }],
  mineLayer: ["Мина", 20, "Через секунду взводит мину на 30 с. Урон 32 по существам в радиусе 120", "legendary", 190, { ignidPart:1, ferritePart:1, sovereignCore:1 }],
  blink: ["Микропрыжок", 35, "Прыжок на 200 единиц по курсу через свободное пространство", "alien", 260, { devourerPart:1, phantomPart:1, sovereignCore:1 }],
};
export const FRONTIER_ITEMS = Object.fromEntries([
  ...Object.entries(SALVAGE).map(([id,item]) => [id, { ...item, icon:"scanner", stackable:true }]),
  ...Object.entries(ACTIVE_MODULES).map(([id,[name,seconds,detail,rarity]]) =>
    [id, { name, rarity, slot:"module", icon:id === "shieldSurge" ? "shield" : "scanner",
      description:detail + ". Активация — Q · перезарядка " + seconds + " с." }]),
]);
export const MODULE_RECIPES = Object.fromEntries(Object.entries(ACTIVE_MODULES)
  .map(([id,[,,,,cost,needs]]) => [id,{cost,needs}]));

export const EVENT_MS = 10 * 60_000;
export function sectorEvent(ms, fields) {
  const cycle = Math.floor(ms / EVENT_MS);
  const round = Math.floor(cycle / 3);
  const field = cycle % 3 === 0 ? HABITATS[round % HABITATS.length] : fields[cycle % fields.length];
  const type = ["hunt","vein","wreck"][cycle % 3];
  const [name,detail] = {
    hunt:["Большая охота","За каждого уничтоженного пришельца выпадает титановый сплав."],
    vein:["Иридиевая жила","В каждом разрушенном астероиде есть дополнительный иридий."],
    wreck:["Обломки конвоя","У центра сектора каждые 45 с появляются грузы. Первым прибывшим достанутся материалы."],
  }[type];
  return { cycle, type, name, detail, sector:field.id, label:field.label, endsAt:(cycle+1)*EVENT_MS };
}
export const phased = (kind,ms) => VARIANTS[kind]?.species === "phantom" && ms%10000 >= 8000;
