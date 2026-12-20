import { createShell } from "./shield-atlas.js";

self.onmessage = ({ data }) => {
  const result = createShell(data, (width, height) => new OffscreenCanvas(width, height));
  result.atlas = result.atlas.transferToImageBitmap();
  self.postMessage(result, [result.atlas]);
};
