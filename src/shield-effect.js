import { createShell, FRAME_COLUMNS, FRAME_COUNT } from "./shield-atlas.js";

const SHIMMER_PERIOD = 2900;
const shellImages = new WeakMap();
const pending = new Set();
let worker;
let useWorker = typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined";

function fallback(model) {
  const build = () => {
    shellImages.set(model, createShell(model, (width, height) => {
      const image = document.createElement("canvas");
      image.width = width;
      image.height = height;
      return image;
    }));
    pending.delete(model);
  };
  if (window.requestIdleCallback) window.requestIdleCallback(build, { timeout: 1000 });
  else setTimeout(build, 0);
}

function stopWorker() {
  worker?.terminate();
  worker = undefined;
}

function onFailure() {
  stopWorker();
  useWorker = false;
  for (const model of pending) fallback(model);
}

export function prewarmShield(model) {
  if (!model || shellImages.has(model) || pending.has(model)) return;
  pending.add(model);
  if (!useWorker) return fallback(model);
  try {
    if (!worker) {
      worker = new Worker(new URL("./shield-worker.js", import.meta.url), { type: "module" });
      // The worker produces exactly one atlas per request in FIFO order.
      worker.onmessage = ({ data }) => {
        const first = pending.values().next().value;
        shellImages.set(first, data);
        pending.delete(first);
        if (!pending.size) stopWorker();
      };
      worker.onerror = worker.onmessageerror = onFailure;
    }
    worker.postMessage(model);
  } catch {
    onFailure();
  }
}

export function drawShieldShell(context, model, x, y, time, batch) {
  const shell = shellImages.get(model);
  if (!shell) {
    prewarmShield(model);
    // Keep shield status visible during decoding and on slower devices.
    context.save();
    context.strokeStyle = `rgba(${model.color}, .72)`;
    context.lineWidth = 1.4;
    context.beginPath();
    context.arc(x, y, model.radius, 0, Math.PI * 2);
    context.stroke();
    context.restore();
    return;
  }
  const { atlas, frameExtent, extent } = shell;
  const frame = Math.floor(time * FRAME_COUNT / SHIMMER_PERIOD) % FRAME_COUNT;
  if (batch?.add(atlas, x, y, extent, frame)) return;
  const sourceX = (frame % FRAME_COLUMNS) * frameExtent;
  const sourceY = Math.floor(frame / FRAME_COLUMNS) * frameExtent;
  context.drawImage(atlas, sourceX, sourceY, frameExtent, frameExtent,
    x - extent / 2, y - extent / 2, extent, extent);
}
