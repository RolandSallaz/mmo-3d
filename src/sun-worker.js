import { paintSunTexture } from "./sun-texture.js";

self.onmessage = ({ data: size }) => {
  const canvas = paintSunTexture(new OffscreenCanvas(size, size), size);
  const texture = canvas.transferToImageBitmap();
  self.postMessage(texture, [texture]);
};
