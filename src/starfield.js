const STAR_COLORS = ["208, 224, 255", "160, 193, 255", "255, 226, 191", "237, 240, 255"];
const LAYERS = [
  { size: 1024, count: 525, speed: .075, radius: .75, opacity: .55 },
  { size: 1280, count: 190, speed: .19, radius: 1.15, opacity: .75 },
  { size: 1536, count: 46, speed: .34, radius: 1.55, opacity: .94 },
];

export function createStarLayers(context) {
  return LAYERS.map(({ size, count, speed, radius, opacity }, index) => {
    const tile = document.createElement("canvas");
    tile.width = tile.height = size;
    const stars = tile.getContext("2d");
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const x = 12 + Math.random() * (size - 24);
      const y = 12 + Math.random() * (size - 24);
      const r = radius * (.44 + Math.random() * .56);
      const alpha = opacity * (.27 + Math.random() * .73);
      const palette = Math.floor(Math.random() * STAR_COLORS.length);
      const color = STAR_COLORS[palette];
      seeds.set([x, y, r, palette + alpha], i * 4);
      if (index > 0) {
        const outer = r * (index === 2 ? 6 : 3);
        const glow = stars.createRadialGradient(x, y, 0, x, y, outer);
        glow.addColorStop(0, `rgba(${color}, ${alpha * .6})`);
        glow.addColorStop(.26, `rgba(${color}, ${alpha * .2})`);
        glow.addColorStop(1, `rgba(${color}, 0)`);
        stars.fillStyle = glow;
        stars.fillRect(x - outer, y - outer, outer * 2, outer * 2);
      }
      stars.fillStyle = `rgba(${color}, ${alpha})`;
      stars.beginPath();
      stars.arc(x, y, r, 0, 2 * Math.PI);
      stars.fill();
      if (index === 2 && i % 7 === 0) {
        stars.fillStyle = `rgba(${color}, ${alpha * .31})`;
        stars.fillRect(x - r * 3.1, y - .35, r * 6.2, .7);
        stars.fillRect(x - .35, y - r * 4.2, .7, r * 8.4);
      }
    }
    return { seeds, pattern: context.createPattern(tile, "repeat"), mapPattern: context.createPattern(tile, "repeat"), size, speed };
  });
}
