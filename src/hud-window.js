export const HUD_MARGIN = 8;

export function positionHudWindow(panel, left, top) {
  const { width, height } = panel.getBoundingClientRect();
  const boundedLeft = Math.max(HUD_MARGIN, Math.min(innerWidth - width - HUD_MARGIN, left));
  const boundedTop = Math.max(HUD_MARGIN, Math.min(innerHeight - height - HUD_MARGIN, top));
  panel.style.left = `${boundedLeft}px`;
  panel.style.top = `${boundedTop}px`;
  panel.style.right = "auto";
  panel.style.bottom = "auto";
}

export function keepHudWindowOnscreen(panel) {
  if (panel.hidden || panel.inert || !panel.style.left) return;
  const { left, top } = panel.getBoundingClientRect();
  positionHudWindow(panel, left, top);
}

export function enableHudDrag(panel, handle) {
  let drag;
  handle.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0 || event.target.closest("button")) return;
    const bounds = panel.getBoundingClientRect();
    drag = { id: event.pointerId, x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
  });

  handle.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.id) return;
    positionHudWindow(panel, event.clientX - drag.x, event.clientY - drag.y);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    handle.addEventListener(type, (event) => {
      if (event.pointerId === drag?.id) drag = undefined;
    });
  }
}

export function enableHudResize(panel, handle) {
  let drag;
  function resize(bounds, dx, dy) {
    panel.style.width = `${Math.max(0, bounds.width + dx)}px`;
    panel.style.height = `${Math.max(0, bounds.height + dy)}px`;
    positionHudWindow(panel, bounds.left, bounds.top);
  }

  handle.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    drag = { id: event.pointerId, bounds: panel.getBoundingClientRect(), x: event.clientX, y: event.clientY };
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  handle.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.id) return;
    resize(drag.bounds, event.clientX - drag.x, event.clientY - drag.y);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    handle.addEventListener(type, (event) => {
      if (event.pointerId === drag?.id) drag = undefined;
    });
  }
  handle.addEventListener("keydown", (event) => {
    const offset = {
      ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20],
    }[event.key];
    if (!offset) return;
    event.preventDefault();
    resize(panel.getBoundingClientRect(), ...offset);
  });
}
