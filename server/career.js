import { VARIANTS } from "../shared/frontier.js";
import { FROST_HEART } from "../shared/cryonite.js";
import { OUTPOSTS } from "../shared/outposts.js";
import { awardExperience } from "./workshop.js";

export function recordEncounter(inventory, kind, sector) {
  if (kind && OUTPOSTS.get("outpost:" + sector)?.trophy === kind) {
    inventory.trophies ??= {};
    inventory.trophies[kind] = (inventory.trophies[kind] ?? 0) + 1;
  }
  const standing = inventory.standing ??= { patrol: 0, merchants: 0 };
  if (kind === "civilian") {
    standing.merchants -= 3;
    standing.patrol -= 2;
    return true;
  }
  const boss = VARIANTS[kind]?.boss || kind === "matriarch" || kind === FROST_HEART;
  const pirate = kind === "pirate";
  standing.patrol += boss ? 5 : pirate ? 2 : 1;
  const bounty = boss ? 100 : pirate ? 30 : 5;
  inventory.credits += Math.floor(bounty * (1 + (inventory.skills?.defender ?? 0) * .2));
  awardExperience(inventory, boss ? 40 : pirate ? 12 : 4);
  return true;
}

export function recordSurvey(inventory) {
  inventory.samples = (inventory.samples ?? 0) + 1;
  awardExperience(inventory, 3 + 2 * (inventory.skills?.explorer ?? 0));
}

export function recordDelivery(inventory) {
  const standing = inventory.standing ??= { patrol: 0, merchants: 0 };
  standing.merchants++;
}
