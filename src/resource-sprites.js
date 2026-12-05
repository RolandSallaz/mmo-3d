import atlasUrl from "./resource-atlas.webp";
import { NOCTIL_SLIME } from "../shared/inventory.js";

const ROWS = new Map(["ironOre", "copperOre", "cobaltOre", "iridiumOre", "alloy", NOCTIL_SLIME]
  .map((item, row) => [item, row]));
const FRAMES = 12;
const TILE = 112;
const DROP_SIZE = 28;
const TURN = 2 * Math.PI;
const atlas = new Image();
atlas.src = atlasUrl;

export function resourceIcon(item) {
  const row = ROWS.get(item);
  if (row === undefined) return;
  const icon = document.createElement("span");
  icon.className = "inventory-icon resource-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.style.backgroundImage = `url("${atlasUrl}")`;
  icon.style.backgroundSize = `${FRAMES * 100}% ${ROWS.size * 100}%`;
  icon.style.backgroundPosition = `0% ${100 * row / (ROWS.size - 1)}%`;
  return icon;
}

export function paintResource(item, context, phase) {
  if (!atlas.naturalWidth) return;
  const row = ROWS.get(item) ?? ROWS.get("alloy");
  const turn = ((phase % TURN) + TURN) % TURN;
  const frame = Math.floor(turn * FRAMES / TURN);
  context.drawImage(atlas, frame * TILE, row * TILE, TILE, TILE,
    -DROP_SIZE / 2, -DROP_SIZE / 2, DROP_SIZE, DROP_SIZE);
}
