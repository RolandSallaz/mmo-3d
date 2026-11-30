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
