// A fixed atlas avoids allocating a canvas per pilot. Keep native text for the
// pilot, selected target, very high zoom and overflow beyond the atlas budget.
export function createNicknameCache() {
  const columns = 8, capacity = 128, width = 116, height = 26;
  const slots = new Map();
  const keys = [];
  let atlas, ratio, cursor = 0;
  function reset() {
    keys.length = 0;
    slots.clear();
    cursor = 0;
  }
  function draw(ctx, text, color, x, y, scale) {
    const density = scale <= 1 ? 1 : 2;
    if (!atlas || density !== ratio) {
      reset();
      ratio = density;
      atlas ??= document.createElement("canvas").getContext("2d");
      atlas.canvas.width = columns * width * ratio;
      atlas.canvas.height = capacity / columns * height * ratio;
      atlas.scale(ratio, ratio);
      atlas.font = "13px system-ui";
      atlas.textAlign = "center";
    }
    const key = color + "\n" + text;
    let index = slots.get(key);
    if (index === undefined) {
      index = cursor;
      cursor = (cursor + 1) % capacity;
      slots.delete(keys[index]);
      keys[index] = key;
      slots.set(key, index);
      const u = index % columns * width, v = Math.floor(index / columns) * height;
      atlas.clearRect(u, v, width, height);
      atlas.fillStyle = color;
      atlas.fillText(text, u + width / 2, v + 18, 108);
    }
    ctx.drawImage(atlas.canvas, index % columns * width * ratio, Math.floor(index / columns) * height * ratio,
      width * ratio, height * ratio, Math.round((x - width / 2) * scale) / scale,
      Math.round((y - 18) * scale) / scale, width, height);
  }
  return { draw, reset };
}
