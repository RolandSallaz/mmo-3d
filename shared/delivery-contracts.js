import {
  WORLD_SIZE, desertPlanetPosition, freightStationPosition, jumpGates, planetPosition,
  remotePlanets, remoteStations, sunPosition, systemRoute,
} from "./world.js";

export const CONTRACT_CARGO = "deliveryContainer";

export const DELIVERY_PORTS = {
  ...Object.fromEntries(remoteStations(WORLD_SIZE,0).map(body => [body.id,{ system:body.system.id, name:body.label }])),
  planet: { system: "lumena", name: "Космопорт Люмены" },
  "freight-station": { system: "lumena", name: "Грузовая станция Люмены" },
  arid: { system: "lumena", name: "Космопорт Арида" },
  "planet:nival:0": { system: "nival", name: "Иней · Ниваль" },
  "planet:nival:1": { system: "nival", name: "Крион · Ниваль" },
  "planet:saffron:0": { system: "saffron", name: "Сурик · Шафран" },
  "planet:saffron:1": { system: "saffron", name: "Агат · Шафран" },
};

export const DELIVERY_LOADS = {
  filters: "Атмосферные фильтры",
  medical: "Медицинские модули",
  telemetry: "Кассеты телеметрии",
  optics: "Оптические датчики",
  refrigerant: "Колбы хладагента",
  samples: "Запечатанные пробы породы",
};

// Use fixed orbital positions so a quote stays valid while the ports move.
const lumena = planetPosition(WORLD_SIZE, 0);
const portPositions = {
  planet: lumena,
  arid: desertPlanetPosition(WORLD_SIZE, 0),
  "freight-station": freightStationPosition(lumena, sunPosition(WORLD_SIZE)),
  ...Object.fromEntries([...remotePlanets(WORLD_SIZE, 0), ...remoteStations(WORLD_SIZE, 0)].map((port) => [port.id, port])),
};
const gates = new Map(jumpGates(WORLD_SIZE).map((gate) => [gate.id, gate]));
const distanceBetween = (from, to) => Math.hypot(to.x - from.x, to.y - from.y);

export function deliveryTerms(start, finish) {
  const route = systemRoute(DELIVERY_PORTS[start].system, DELIVERY_PORTS[finish].system);
  let position = portPositions[start];
  let distance = 0;
  for (let i = 1; i < route.length; i++) {
    const gate = gates.get(`gate:${route[i - 1]}:${route[i]}`);
    distance += distanceBetween(position, gate);
    position = gates.get(gate.exitId);
  }
  distance = Math.round(distance + distanceBetween(position, portPositions[finish]));
  return { distance, credits: 145 + Math.ceil(distance / 100) };
}

export function deliveryFine(credits) {
  return Math.ceil(credits / 4);
}

export const FIRST_DELIVERY = {
  start: "planet", finish: "freight-station", ...deliveryTerms("planet", "freight-station"),
};
