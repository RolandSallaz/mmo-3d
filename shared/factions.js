export const FACTIONS = {
  dawn: { name: "Союз Рассвета", system: "Люмена", home: "planet", station: "freight-station", second: "arid", destination: "Арид", field: "frontier:field", belt: "Дальний пояс" },
  polar: { name: "Полярный конкорд", system: "Ниваль", home: "planet:nival:0", station: "station:nival", second: "planet:nival:1", destination: "Крион", field: "frontier:nival", belt: "Инейный пояс" },
  amber: { name: "Янтарная лига", system: "Шафран", home: "planet:saffron:0", station: "station:saffron", second: "planet:saffron:1", destination: "Агат", field: "frontier:saffron", belt: "Медный разлом" },
};
export const factionOf = inventory => FACTIONS[inventory?.faction] ?? FACTIONS.dawn;

export function sameFaction(a, b) {
  return a === b && Object.hasOwn(FACTIONS, a);
}

export function rivalFaction(a, b) {
  return a !== b && Object.hasOwn(FACTIONS, a) && Object.hasOwn(FACTIONS, b);
}
