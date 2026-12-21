import { VARIANTS } from "./frontier.js";
import { CRYONITE, FROST, FROST_HEART } from "./cryonite.js";

export const NOCTIL_MATRIARCH = "matriarch";
export const NOCTIL_HATCHLING = "hatchling";

export const NOCTIL_VARIANTS = {
  ...VARIANTS,
  [FROST_HEART]: { name: "Сердце Инея", radius: FROST.radius, hp: FROST.hp },
  [CRYONITE]: { name: "Крионит", radius: 24, hp: 15 },
  [NOCTIL_MATRIARCH]: { name: "Матриарх Ноктилов", radius: 72, hp: 360 },
  [NOCTIL_HATCHLING]: { name: "Детёныш ноктила", radius: 13, hp: 6 },
};
