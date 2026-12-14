import { paintNebulaTile, paintPlanet } from "./space-textures.js";

const canvas = new OffscreenCanvas(1, 1);
self.onmessage = ({ data: { key, kind, x, y, seed, color, size } }) => {
  if (kind === "planet") paintPlanet(seed, color, canvas, size);
  else paintNebulaTile(canvas, x, y, seed);
  const tile = canvas.transferToImageBitmap();
  self.postMessage({ key, kind, tile }, [tile]);
};
