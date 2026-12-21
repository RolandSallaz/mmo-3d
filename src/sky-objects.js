// Small stars reuse the same radial profile at different positions and sizes.
const glows = new Map();
export function glow(c, x, y, radius, color, alpha) {
  if (c.light) return c.light(x, y, radius, color, alpha);
  if (radius <= 48) {
    let tile = glows.get(color);
    if (!tile) {
      tile = document.createElement("canvas");
      tile.width = tile.height = 128;
      paintGlow(tile.getContext("2d"), 64, 64, 64, color, 1);
      glows.set(color, tile);
    }
    c.globalAlpha = alpha;
    c.drawImage(tile, x - radius, y - radius, radius * 2, radius * 2);
    return;
  }
  paintGlow(c, x, y, radius, color, alpha);
}

function paintGlow(c, x, y, radius, color, alpha) {
  const gradient = c.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(.24, color + "65");
  gradient.addColorStop(1, color + "00");
  c.globalAlpha = alpha;
  c.fillStyle = gradient;
  c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

export function streak(c, x, y, dx, dy, color, alpha, width = 1) {
  if (c.beam) return c.beam(x, y, dx, dy, color, alpha, width);
  const trail = c.createLinearGradient(x, y, x - dx, y - dy);
  trail.addColorStop(0, color);
  trail.addColorStop(1, color + "00");
  c.strokeStyle = trail;
  c.lineWidth = width;
  c.globalAlpha = alpha;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x - dx, y - dy);
  c.stroke();
}

const tau = 2 * Math.PI;
const { sin, cos, PI } = Math;

function arc(c, rx, ry, angle, sweep, color, alpha, width) {
  if (c.ring) return c.ring(rx, ry, angle, sweep, color, alpha, width);
  c.beginPath();
  c.ellipse(0, 0, rx, ry, 0, angle, angle + sweep);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.globalAlpha = alpha;
  c.stroke();
}

function star(c, x, y, size, tint, t) {
  glow(c, x, y, size * 4.5, tint, .66);
  glow(c, x, y, size * 1.65, tint, .89);
  c.save();
  c.translate(x, y);
  for (let i = 0; i < 24; i++) {
    const radius = size * (1.04 + .09 * sin(t + i * 7.2));
    arc(c, radius, radius, i * 2.4 + t * .13, .52, tint, .44, size * .09);
  }
  c.restore();
  if (c.light) return c.light(x, y, size, tint, .93, 4);
  const g = c.createRadialGradient(x, y, 0, x, y, size);
  g.addColorStop(0, "#fffdeb");
  g.addColorStop(.72, "#ffe7b9");
  g.addColorStop(1, tint);
  c.globalAlpha = .93;
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, size, 0, tau);
  c.fill();
}

function pulsar(c, t) {
  c.rotate(-.43);
  c.save();
  c.scale(1, .28);
  for (let i = 0; i < 22; i++) {
    const r = 28 + i * 2.6;
    arc(c, r, r, i * 1.77 + t * 38 / r, 2.8, "#51caff", .25, 1.4);
  }
  c.restore();
  const phase = t * .75;
  const length = 137 + 22 * cos(phase);
  const tilt = sin(phase) * .46;
  c.rotate(tilt);
  for (const sign of [-1, 1]) {
    const dy = sign * length;
    for (const width of [22, 8, 2]) {
      streak(c, 0, 0, 0, dy, "#66dfff", 1.5 / width, width);
    }
    for (let i = 0; i < 8; i++) {
      const p = (t * .38 + i / 8) % 1;
      glow(c, 0, dy * p, 4 + 8 * p, "#75ebff", .34 * (1 - p));
    }
  }
  star(c, 0, 0, 10 + cos(phase * 2), "#64dbff", t);
  glow(c, 0, 0, 86, "#437eff", .48);
}

function binary(c, t) {
  c.rotate(-.33);
  const angle = t * .23;
  const x = 56 * cos(angle), y = 33 * sin(angle);
  const r = Math.hypot(x, y);
  c.rotate(Math.atan2(y, x));
  // Flow from the large primary follows a curved stream into the companion.
  for (let i = 0; i < 100; i++) {
    const p = (t * .23 + i * .618034) % 1;
    const px = r * (2 * p - 1);
    const py = sin(p * PI) * (15 - p * 37 + 4 * sin(i * 43 + t));
    glow(c, px, py, i % 4 ? 4 : 15, "#ff6d22", .31);
  }
  star(c, -r, 0, 23 + 1.2 * sin(t), "#ff601c", t);
  star(c, r, 0, 13, "#ffb14d", -t);
}

function blackHole(c, t, low) {
  c.rotate(-.21);
  glow(c, 0, 0, 142, "#ff4116", .39);
  // Project the far side of the disk into arcs above and below the shadow.
  for (let i = 0; i < 32; i++) {
    const r = 34 + i * .54;
    const intensity = (1 - i / 32);
    const color = i < 6 ? "#ffdeaa" : "#ff5525";
    arc(c, r, r, PI, PI, color, intensity * .62, 1.3);
    arc(c, r, 33 + i * .19, 0, PI, color, intensity * .36, 1);
    arc(c, r, r, i * 2.4 + t * 30 / r, .84, color, intensity * .44, 1);
  }
  if (c.light) c.light(0, 0, 32, "#030107", 1, 6);
  else {
    c.globalCompositeOperation = "source-over";
    c.fillStyle = "#030107";
    c.globalAlpha = 1;
    c.beginPath();
    c.arc(0, 0, 32, 0, tau);
    c.fill();
    c.globalCompositeOperation = "lighter";
  }
  arc(c, 32.6, 32.6, 0, tau, "#ffb889", .82, 1);
  // Foreground material crosses the silhouette. Inner orbits rotate faster.
  for (let i = 0; i < 84; i += low ? 2 : 1) {
    const r = 41 + i * 1.13;
    const a = i * 2.4 + t * (54 / r) ** 1.5;
    const alpha = (1 - i / 84) ** 2 * (low ? 1 : .58);
    const color = i < 14 ? "#ffbe72" : "#ff4f19";
    arc(c, r, r * .117, 0, PI, color, alpha * .32, 1.5);
    arc(c, r, r * .117, a, .65, color, alpha, 1.6);
  }
  glow(c, -47, 5, 37, "#ff8327", .72);
}

function asteroidBelt(c, t, low) {
  c.rotate(-.29);
  for (let i = 0; i < (low ? 18 : 42); i++) {
    const depth = .5 + .5 * sin(i * 73);
    const x = ((i * 193 + t * (2 + 5 * depth)) % 340) - 170;
    const y = sin(i * 42) * 28 + 9 * cos(x * .03);
    const size = 1 + depth ** 3 * 7;
    c.save();
    c.translate(x, y);
    c.rotate(i + t * .14);
    c.scale(size, size * .72);
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = Math.min(.82, (170 - Math.abs(x)) / 36);
    if (c.light) {
      c.light(0, 0, 1, "#ffffff", c.globalAlpha, 5);
      c.restore();
      continue;
    }
    c.beginPath();
    for (let k = 0; k < 8; k++) {
      const r = .84 + .19 * sin(i + k * 32);
      c.lineTo(r * cos(k * PI / 4), r * sin(k * PI / 4));
    }
    c.closePath();
    const g = c.createLinearGradient(-1, -1, 1, 1);
    g.addColorStop(0, "#d5a984");
    g.addColorStop(.42, "#504057");
    g.addColorStop(.48, "#251d31");
    g.addColorStop(1, "#100d19");
    c.fillStyle = g;
    c.fill();
    c.restore();
  }
}

function ice(c, t) {
  c.rotate(-.38);
  for (let i = 0; i < 7; i++) {
    const p = (t * (.045 + .003 * i) + .38 * i) % 1;
    const x = p * 430 - 215, y = 58 * sin(i * 47) + 22 * p;
    const alpha = sin(PI * p) ** 2;
    const length = 62 + i * 12;
    streak(c, x, y, length, 8, "#6cfaff", alpha * .64, 1.6);
    for (let j = -4; j <= 4; j++) {
      streak(c, x, y, length * .82, 7 + j * 2.6, "#589eff", alpha * .11, 3.6);
    }
    glow(c, x, y, 10 + i, "#54dbff", alpha);
    glow(c, x, y, 4, "#ffffff", alpha);
  }
}

// One reusable strip for the ninety radial tails in the copper belt.
let ember;
function remnant(c, t, low) {
  if (!ember) {
    ember = document.createElement("canvas");
    ember.width = 128;
    ember.height = 8;
    const brush = ember.getContext("2d");
    const fade = brush.createLinearGradient(0, 0, 128, 0);
    fade.addColorStop(0, "#ffd269");
    fade.addColorStop(1, "#ffd26900");
    brush.fillStyle = fade;
    brush.fillRect(0, 1, 128, 6);
  }
  c.rotate(.38);
  for (let i = 0; i < (low ? 42 : 90); i++) {
    const a = i * 2.4 + t * .04 + .14 * sin(i * 19.7);
    const r = 62 + 13 * sin(3 * a) + 8 * cos(i * 38 + t * .38);
    const x = r * 1.37 * cos(a), y = r * sin(a);
    glow(c, x, y, 34, "#ff7731", .22);
    c.save();
    c.globalAlpha = .34;
    c.translate(x, y);
    c.rotate(Math.atan2(-y * .53, -x * .49));
    c.drawImage(ember, 0, -.87, Math.hypot(x * .49, y * .53), 1.74);
    c.restore();
    c.beginPath();
    for (let j = 0; j < 17; j++) {
      const theta = a + j * .025;
      const radius = r + .62 * j * sin(i) + 3 * sin(j * .66 + t + i) + sin(i * j);
      c.lineTo(radius * 1.37 * cos(theta), radius * sin(theta));
    }
    c.strokeStyle = i % 3 ? "#ff9033" : "#ffda8b";
    c.lineWidth = .65 + .42 * cos(i);
    c.globalAlpha = .38;
    c.stroke();
  }
  glow(c, 0, 0, 42, "#ff9c23", .53);
  glow(c, 0, 0, 7, "#ffeeac", .87);
}

function rift(c, t) {
  c.rotate(.59);
  c.scale(.46, 1);
  for (let i = 0; i < 50; i++) {
    const r = 62 + 13 * sin(t + i * 31);
    arc(c, r, r, t * 1.6 + i * 4, 1.2, "#33ffbf", .28, 2);
  }
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4 + t * .52;
    let prevX, prevY;
    const alpha = .38 + .29 * sin(i * 7 + t * 3);
    if (!c.beam) c.beginPath();
    for (let j = 0; j <= 22; j++) {
      const r = 3 * j;
      const bend = sin(j * .31 + t * 2) * 9 + sin(j * 17.12 + t * 9 + i * j) * 5 + cos(j * 24.7 + t * 5) * 3;
      const x = r * cos(a) + bend * sin(a), y = r * sin(a) - bend * cos(a);
      if (!c.beam) c.lineTo(x, y);
      else if (j) c.beam(x, y, x - prevX, y - prevY, "#baffde", alpha, 1.4, true);
      prevX = x;
      prevY = y;
    }
    if (c.beam) continue;
    c.strokeStyle = "#baffde";
    c.globalAlpha = alpha;
    c.lineWidth = 1.4;
    c.stroke();
  }
  glow(c, 0, 0, 92, "#23ec99", .48);
}

// The inner sectors carry a faint echo of the central rift in their moving rings.
function resonance(c, t, low, color, rings, tilt) {
  c.rotate(tilt);
  glow(c, 0, 0, 105, color, .38);
  for (let j = 0; j < rings; j++) {
    c.save();
    c.rotate(j * PI / rings + .12 * sin(t * .27));
    c.scale(1, .32 + .15 * cos(t * .35 + j));
    for (let i = 0; i < (low ? 8 : 20); i++) {
      const r = 62 + 14 * sin(i * 43 + t * .16);
      const a = i * 2.4 + (j % 2 ? -1 : 1) * t * 24 / r;
      arc(c, r, r, a, 1.24, color, .36, 1.7);
      glow(c, r * cos(a), r * sin(a), 7, color, .54);
    }
    c.restore();
  }
  glow(c, 0, 0, 21 + 4 * sin(t), color, .88);
  glow(c, 0, 0, 6, "#ffffff", .95);
}

function zenith(c, t) {
  for (let i = 0; i < 3; i++) {
    const a = t * .16 + i * tau / 3;
    const x = 68 * cos(a), y = 36 * sin(a);
    glow(c, x, y, 42, "#9691ff", .62);
    glow(c, x, y, 9, "#fafaff", .93);
    streak(c, x, y, 46, 0, "#b8bfff", .57);
    streak(c, x, y, -46, 0, "#b8bfff", .57);
  }
}

function drift(c, t, low) {
  c.rotate(-.43);
  for (let i = 0; i < (low ? 24 : 55); i++) {
    const x = (t * 9 + i * 137) % 310 - 155;
    const y = sin(x * .032 + t * .4) * 23 + 15 * cos(i * 24);
    const alpha = cos(x / 155 * PI / 2);
    glow(c, x, y, 17, "#60bfff", alpha * .32);
    streak(c, x, y, 9, 47 + 28 * sin(i + t), "#7effff", alpha * .45, 2);
  }
}

function ochre(c, t, low) {
  c.rotate(-.55);
  for (let i = 0; i < (low ? 32 : 85); i++) {
    const a = i * 2.4 + t * .1;
    const r = 28 + 54 * sin(i * 13 + t * .08) ** 2;
    const x = r * cos(a), y = .67 * r * sin(a);
    glow(c, x, y, 32, "#ff9426", .13);
    streak(c, x, y, 65 * cos(a), 35 * sin(a), "#ffe374", .35, 1.1);
  }
  glow(c, 0, 0, 37, "#ffd183", .82);
}

const objects = {
  hive: (c, t, low) => resonance(c, t, low, "#ffda72", 3, .2),
  caldera: binary,
  mirage: (c, t, low) => resonance(c, t, low, "#c998ff", 1, -.7),
  foundry: asteroidBelt,
  abyss: blackHole,
  halo: (c, t, low) => resonance(c, t, low, "#b990ff", 2, -.44),
  veil: (c, t, low) => resonance(c, t, low, "#61ffe3", 1, .6),
  crucible: (c, t, low) => resonance(c, t, low, "#ff8046", 3, -.25),
  zenith, drift, ochre,
  nival: pulsar, saffron: binary, "quiet-harbor": blackHole,
  belt: asteroidBelt, "frost-belt": ice, "copper-belt": remnant, "deep-field": rift };

export function drawSkyObject(c, system, x, y, scale, t, low) {
  const draw = objects[system];
  if (!draw) return;
  c.save();
  c.globalAlpha = 1;
  c.translate(x, y);
  c.scale(scale, scale);
  draw(c, t, low);
  c.restore();
}
