import { HABITATS, SPECIES } from "./frontier.js";
import { travelSystems, WORLD_SIZE } from "./world.js";
import { ITEMS } from "./inventory.js";

export const LINK_RANGE = 155;
const sites = {
  lumena: {
    name: "Солнечные паруса", type: "solar", angle: -.55,
    story: "Флотилия собирает осевшую на парусах металлическую пыль.",
    gives: { ironOre: 4 }, xp: 3, minutes: 10,
  },
  nival: {
    name: "Ледосборник «Полюс»", type: "ice", angle: 2.45,
    story: "Ловушки задерживают кобальтовую крошку из хвостов комет.",
    gives: { cobaltOre: 2 }, xp: 3, minutes: 10,
  },
  saffron: {
    name: "Солнечная печь", type: "forge", angle: .72,
    story: "Печь накапливает тепло двойной звезды и плавит медный концентрат.",
    gives: { copperOre: 3 }, xp: 3, minutes: 10,
  },
  belt: {
    name: "Верфь «Киль»", type: "yard", angle: 3.08,
    story: "На ремонт разбитого буксира нужны две пластины сплава.",
    needs: { alloy: 2 }, credits: 95, xp: 8, minutes: 4,
  },
  "frost-belt": {
    name: "Криолаборатория", type: "ice", angle: 1.15,
    story: "Заморозьте слизь Ноктила в кобальтовой матрице для исследования аномалий.",
    needs: { noctilSlime: 1, cobaltOre: 2 }, samples: 1, xp: 12, minutes: 5,
  },
  "copper-belt": {
    name: "Медные катушки", type: "coil", angle: -.85,
    story: "Соберите генератор щита из местной меди и железа.",
    needs: { copperOre: 5, ironOre: 3 }, gives: { shield: 1 }, xp: 8, minutes: 5,
  },
  halo: {
    name: "Интерферометр «Эхо»", type: "coil", angle: 3.94,
    story: "Иридиевые зеркала улавливают слабые сигналы из разлома.",
    needs: { iridiumOre: 3 }, samples: 1, credits: 45, xp: 10, minutes: 5,
  },
  zenith: {
    name: "Двигательный стенд", type: "yard", angle: -.87,
    story: "Инженеры собирают двигатель «Фотон» из сплава и руд Зенита.",
    needs: { ironOre: 8, cobaltOre: 5, alloy: 1 }, gives: { engine60: 1 }, xp: 12, minutes: 8,
  },
  veil: {
    name: "Инкубатор «Линька»", type: "bio", angle: -1.87,
    story: "Вырастите самовосстанавливающуюся оболочку для ремонтного дроида.",
    needs: { noctilSlime: 3, iridiumOre: 2, cobaltOre: 2 }, gives: { repairDroid: 1 }, xp: 12, minutes: 8,
  },
  drift: {
    name: "Разборочный док", type: "yard", angle: 3.47,
    story: "В магнитном сепараторе отсеивают железо и медь, чтобы выделить иридий.",
    needs: { ironOre: 4, copperOre: 2 }, gives: { iridiumOre: 3 }, xp: 6, minutes: 3,
  },
  crucible: {
    name: "Корона Горнила", type: "forge", angle: -.45,
    story: "Спеките медь и иридий в накопитель энергии для корабельного щита.",
    needs: { copperOre: 6, iridiumOre: 5, alloy: 1 }, gives: { capacitor: 1 }, xp: 14, minutes: 8,
  },
  ochre: {
    name: "Золотая центрифуга", type: "solar", angle: 1.68,
    story: "Отладьте модуль обогащения на руде из Охры.",
    needs: { ironOre: 10, cobaltOre: 3, alloy: 1 }, gives: { separator: 1 }, xp: 12, minutes: 8,
  },
  "deep-field": {
    name: "Карантинный ковчег", type: "bio", angle: 1.58,
    story: "Уничтожьте Матриарха в этом секторе и передайте данные о гнезде.",
    trophy: "matriarch", proof: "Матриарх", credits: 240, samples: 2, xp: 35, minutes: 5,
  },
  "quiet-harbor": {
    name: "Слепая частота", type: "relay", angle: -2.35,
    story: "Перехватите код, уничтожив пиратский корабль в Тихой гавани.",
    trophy: "pirate", proof: "Пират гавани", credits: 115, xp: 18, minutes: 3,
  },
};

for (const { id, species, label } of HABITATS) {
  const { boss } = SPECIES[species];
  sites[id] = {
    name: "Маяк «"+label+"»", type: "relay", angle: 0,
    story: "Уничтожьте вожака «"+boss+"» и передайте запись боя через маяк.",
    trophy: species+"Boss", proof: boss, credits: 120, xp: 20, minutes: 3,
  };
}

export const OUTPOSTS = new Map(travelSystems(WORLD_SIZE).map(system => {
  const site = sites[system.id];
  const distance = system.fieldId ? system.radius + 390 : system.kind === "pirate" ? 1080 : 5150;
  const id = "outpost:" + system.id;
  return [id, { ...site, id, sector: system.id, label: site.name, color: system.color,
    description: site.story, radius: 54,
    x: system.x + distance * Math.cos(site.angle), y: system.y + distance * Math.sin(site.angle) }];
}));

export function outpostReward(site) {
  const goods = Object.entries(site.gives ?? {}).map(([item, n]) => `${ITEMS[item].name} ×${n}`);
  if (site.credits) goods.push(`${site.credits} кр.`);
  if (site.samples) goods.push(`Образцы аномалий ×${site.samples}`);
  return [...goods, `+${site.xp} опыта`].join(" · ");
}

export function cargoAmount(state, item) {
  return (state?.cargo.filter(id => id === item).length ?? 0) + (state?.cargoExtras?.[item] ?? 0);
}
