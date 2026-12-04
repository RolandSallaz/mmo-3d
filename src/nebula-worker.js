import { paintNebulaTile, paintPlanet } from "./space-textures.js";

const canvas = new OffscreenCanvas(1, 1);
self.onmessage = ({ data: { key, kind, x, y, seed, color } }) => {
  if (kind === "planet") paintPlanet(seed, color, canvas);
  else paintNebulaTile(canvas, x, y, seed);
  const tile = canvas.transferToImageBitmap();
  self.postMessage({ key, kind, tile }, [tile]);
};
