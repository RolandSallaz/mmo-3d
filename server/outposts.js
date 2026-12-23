import { oreCapacity, oreVolume } from "../shared/ore-market.js";
import { isStackableCargo } from "../shared/inventory.js";
import { cargoAmount, LINK_RANGE } from "../shared/outposts.js";
import { awardExperience } from "./workshop.js";

export function inLinkRange(ship, site) {
  return Boolean(site && ship?.online && ship.hp > 0 && !ship.landing &&
    Math.hypot(ship.x - site.x, ship.y - site.y) <= LINK_RANGE);
}

// Stage cargo changes so a full hold never loses ingredients or consumes a reward.
export function tradeAtOutpost(state, site, now) {
  const wait = (state.outpostTimers?.[site.sector] ?? 0) - now;
  if (wait > 0) return `Повтор через ${Math.ceil(wait / 1000)} с.`;
  if (site.trophy && !(state.trophies?.[site.trophy] > 0)) return "Нет подтверждения победы в этом секторе.";
  const cargo = state.cargo.slice();
  const extras = { ...state.cargoExtras };
  for (const [item, amount] of Object.entries(site.needs ?? {})) {
    if (cargoAmount(state, item) < amount) return "Недостаточно материалов в трюме.";
    const stacked = Math.min(amount, extras[item] ?? 0);
    if (stacked) {
      extras[item] -= stacked;
      if (!extras[item]) delete extras[item];
    }
    for (let i = stacked; i < amount; i++) cargo[cargo.indexOf(item)] = null;
  }
  for (const [item, amount] of Object.entries(site.gives ?? {})) {
    for (let i = 0; i < amount; i++) {
      if (isStackableCargo(item) && cargo.includes(item)) {
        extras[item] = (extras[item] ?? 0) + 1;
      } else {
        const slot = cargo.indexOf(null);
        if (slot < 0) return "Освободите место в трюме.";
        cargo[slot] = item;
      }
    }
  }
  if (oreVolume({ cargo, cargoExtras: extras }) > Math.max(oreCapacity(state.shipModel), oreVolume(state))) {
    return "Освободите место в рудном отсеке.";
  }
  state.cargo = cargo;
  state.cargoExtras = extras;
  if (site.trophy) state.trophies[site.trophy]--;
  state.credits += site.credits ?? 0;
  if (site.samples) state.samples = (state.samples ?? 0) + site.samples;
  awardExperience(state, site.xp);
  state.outpostTimers ??= {};
  state.outpostTimers[site.sector] = now + site.minutes * 60_000;
}
