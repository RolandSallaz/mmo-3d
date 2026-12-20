import { hash } from "./space-textures.js";

const TAU = Math.PI * 2;

// Diffuse emission and young star clusters have separate pattern speeds.
function puff(color) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 64;
  const c = tile.getContext("2d");
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, color);
  g.addColorStop(1, color + "00");
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return tile;
}

function disk(layer) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 768;
  const c = tile.getContext("2d");
  c.translate(384, 384);
  c.globalCompositeOperation = "lighter";
  const random = (i, n) => hash(i, n + layer * 31, 749);
  const clouds = layer === 0;
  const brushes = clouds && [puff("#d466f5"), puff("#726aff")];
  const count = clouds ? 5200 : 15500;
  for (let i = 0; i < count; i++) {
    const r = random(i, 1);
    const arm = (i % 3) * TAU / 3;
    const spread = random(i, 2) + random(i, 3) + random(i, 4) - 1.5;
    const angle = arm + 3.9 * Math.log(1 + r * 3.6) + spread * (clouds ? .73 : .44)
      + .09 * Math.sin(19 * r + arm) + .038 * Math.sin(51 * r);
    const x = 340 * r * Math.cos(angle), y = 340 * r * Math.sin(angle);
    const fade = (1 - r ** 2) ** 2;
    if (clouds) {
      const size = 8 + random(i, 6) * 35;
      c.globalAlpha = fade * .044;
      c.drawImage(brushes[random(i, 5) > .6 ? 0 : 1], x-size, y-size, size*2, size*2);
    } else {
      c.fillStyle = random(i, 5) > .75 ? "#ffc5eb" : "#b3caff";
      c.globalAlpha = fade * (.15 + random(i, 6) * .8);
      const size = .65 + random(i, 7) ** 6 * 2.8;
      c.fillRect(x, y, size, size);
    }
  }
  return tile;
}

export const spiralPoints = Array.from({ length: 560 }, (_, i) => ({
  r: hash(i, 7, 86),
  angle: hash(i, 8, 201) * TAU,
}));

export function createSpiral() {
  const gas = disk(0), knots = disk(1);
  const draw = (c, x, y, radius, t, count) => {
    c.save();
    c.translate(x, y);
    c.rotate(-.43);
    c.scale(radius / 384, radius / 384 * .55);
    c.globalCompositeOperation = "lighter";
    const phase = t * .095;
    c.rotate(phase);
    c.globalAlpha = .76;
    c.drawImage(gas, -384, -384);
    const offset = .14 * Math.sin(t * .42);
    c.rotate(offset);
    c.globalAlpha = .65;
    c.drawImage(knots, -384, -384);
    c.rotate(-phase - offset);
    for (let i = 0; i < count; i++) {
      const { r, angle: start } = spiralPoints[i];
      const angle = start + t * (.055 + .28 * (1-r) ** 2);
      const px = 312 * r * Math.cos(angle), py = 312 * r * Math.sin(angle);
      c.globalAlpha = (.59 + .38 * Math.sin(i + t * 1.3)) * (1 - r ** 3);
      c.fillStyle = i % 4 ? "#deeaff" : "#ffbcf8";
      c.fillRect(px, py, 1.8, 2.8);
    }
    const core = c.createRadialGradient(0, 0, 0, 0, 0, 150);
    core.addColorStop(0, "#fffada");
    core.addColorStop(.14, "#ffcd96c0");
    core.addColorStop(.5, "#ff77984a");
    core.addColorStop(1, "#fa559900");
    c.globalAlpha = .93 + .07 * Math.sin(t * .9);
    c.fillStyle = core;
    c.fillRect(-150, -150, 300, 300);
    c.restore();
  };
  return Object.assign(draw, { gas, knots });
}
