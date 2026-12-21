import { SPECIES } from "../shared/frontier.js";
import atlasUrl from "./resource-atlas.webp";
import { NOCTIL_SLIME } from "../shared/inventory.js";

const shards = new Map([["frostShard","#93ecff"],["sovereignCore","#ffcd58"],
  ...Object.entries(SPECIES).map(([id,s])=>[id+"Part",s.color])]);
const ROWS = new Map(["ironOre", "copperOre", "cobaltOre", "iridiumOre", "alloy", NOCTIL_SLIME]
  .map((item, row) => [item, row]));
const FRAMES = 12;
const TILE = 112;
const DROP_SIZE = 28;
const TURN = 2 * Math.PI;
const atlas = new Image();
atlas.src = atlasUrl;

export function resourceIcon(item) {
  if (shards.has(item)) {
    const icon = document.createElement("canvas");
    icon.width = icon.height = 44;
    icon.className = "inventory-icon";
    icon.style.background = "none";
    const ctx = icon.getContext("2d");
    ctx.translate(22,22);
    ctx.scale(1.5,1.5);
    paintResource(item,ctx,0);
    return icon;
  }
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
  if (shards.has(item)) {
    context.save();
    context.rotate(phase*.5);
    context.strokeStyle = shards.get(item);
    context.fillStyle = context.strokeStyle + "77";
    context.beginPath();
    context.moveTo(0,-13);
    context.lineTo(8,0);
    context.lineTo(0,13);
    context.lineTo(-8,0);
    context.closePath();
    context.fill();
    context.moveTo(0,-13);
    context.lineTo(0,13);
    context.stroke();
    context.fillStyle = "white";
    context.fillRect(-2,-2,4,4);
    context.restore();
    return;
  }
  if (!atlas.naturalWidth) return;
  const row = ROWS.get(item) ?? ROWS.get("alloy");
  const turn = ((phase % TURN) + TURN) % TURN;
  const frame = Math.floor(turn * FRAMES / TURN);
  context.drawImage(atlas, frame * TILE, row * TILE, TILE, TILE,
    -DROP_SIZE / 2, -DROP_SIZE / 2, DROP_SIZE, DROP_SIZE);
}
