import { createToolbarFold } from "./toolbar-fold.js";

import { enableHudDrag, HUD_MARGIN as EDGE, positionHudWindow } from "./hud-window.js";
const MIN_WIDTH = 156;
const ZOOM_STEP = 1.35;
const LIMITS = { location: [600, 36000], galaxy: [.45, 2.4] };
const SYSTEM_LABEL = "Система Люмены";

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function setupMapWindow(panel, canvas, openButton, redraw, {
  initiallyOpen = true, range = 2400, maxWidth = 460,
} = {}) {
  const header = panel.querySelector(".minimap-header");
  const resize = panel.querySelector("[data-map-resize]");
  const closeButton = panel.querySelector("[data-map-close]");
  const zoomIn = panel.querySelector("[data-zoom-in]");
  const zoomOut = panel.querySelector("[data-zoom-out]");
  const modes = [...panel.querySelectorAll("[data-map-mode]")];
  const tooltip = panel.querySelector(".map-tooltip");
  const setVisibility = createToolbarFold(panel, openButton);
  const zoom = { location: range, galaxy: 1 };
  let mode = "location";
  let focusedPlanet;
  let available = false;
  let open = initiallyOpen;
  let markers = [];
  let pointer;
  let resizing;
  enableHudDrag(panel, header);

  function updateControls() {
    const [min, max] = LIMITS[mode];
    zoomIn.disabled = zoom[mode] <= min;
    zoomOut.disabled = zoom[mode] >= max;
    for (const button of modes) button.setAttribute("aria-pressed", String(button.dataset.mapMode === mode));
  }

  function setZoom(value) {
    zoom[mode] = clamp(value, ...LIMITS[mode]);
    updateControls();
    redraw();
  }

  function markerAt(point, includeAreas = false) {
    if (!point) return;
    const bounds = canvas.getBoundingClientRect();
    const x = point.x - bounds.left;
    const y = point.y - bounds.top;
    if (x < 0 || x >= bounds.width || y < 0 || y >= bounds.height) return;
    let nearest;
    let area;
    let best = Infinity;
    for (const marker of markers) {
      const distance = Math.hypot(x - marker.x, y - marker.y);
      if (marker.hoverOnly) {
        if (includeAreas && distance <= marker.radius) area = { ...marker, x, y };
        continue;
      }
      if (distance <= marker.radius && distance < best) {
        nearest = marker;
        best = distance;
      }
    }
    return nearest ?? area;
  }

  function updateTooltip() {
    const item = markerAt(pointer, true);
    tooltip.hidden = !item;
    if (!item) return;
    if (tooltip.textContent !== item.label) tooltip.textContent = item.label;
    tooltip.style.left = `${clamp(item.x + 9, 4, canvas.clientWidth - tooltip.offsetWidth - 4)}px`;
    tooltip.style.top = `${clamp(item.y + 9, 4, canvas.clientHeight - tooltip.offsetHeight - 4)}px`;
  }

  function setMode(next) {
    if (next === mode) return;
    mode = next;
    panel.dataset.mapMode = mode;
    markers = [];
    updateTooltip();
    canvas.setAttribute("aria-label", mode === "location" ? "Карта локации. Клик по метке — выбрать объект, клик по пустому месту — проложить курс" :
      "Карта галактики. Клик по системе Люмены — открыть карту локации");
    updateControls();
    redraw();
  }

  function resizeTo(width, left, top) {
    const bounds = panel.getBoundingClientRect();
    const chrome = bounds.height - bounds.width;
    const max = Math.max(1, Math.min(maxWidth, innerWidth - 2 * EDGE, innerHeight - chrome - 2 * EDGE));
    panel.style.width = `${clamp(width, Math.min(MIN_WIDTH, max), max)}px`;
    positionHudWindow(panel, left, top);
  }

  function keepOnscreen() {
    if (!available || !open) return;
    const bounds = panel.getBoundingClientRect();
    if (bounds.height > innerHeight - 2 * EDGE || bounds.width > innerWidth - 2 * EDGE) {
      resizeTo(bounds.width, bounds.left, bounds.top);
    } else if (bounds.right > innerWidth - EDGE || bounds.bottom > innerHeight - EDGE || panel.style.left) {
      positionHudWindow(panel, bounds.left, bounds.top);
    }
  }

  function refreshVisibility(animate = false) {
    setVisibility(available, open, animate);
    pointer = undefined;
    tooltip.hidden = true;
    if (available && open) {
      keepOnscreen();
      redraw();
    }
  }

  function toggle() {
    if (!available) return;
    const wasFocused = panel.contains(document.activeElement) || document.activeElement === openButton;
    open = !open;
    if (!open) focusedPlanet = undefined;
    refreshVisibility(true);
    if (wasFocused) (open ? closeButton : openButton).focus();
  }

  resize.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    const { left, top, width } = panel.getBoundingClientRect();
    resizing = { id: event.pointerId, left, top, width, x: event.clientX, y: event.clientY };
    resize.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  resize.addEventListener("pointermove", (event) => {
    if (event.pointerId !== resizing?.id) return;
    const dx = event.clientX - resizing.x;
    const dy = event.clientY - resizing.y;
    resizeTo(resizing.width + (dx + dy) / 2, resizing.left, resizing.top);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    resize.addEventListener(type, (event) => {
      if (event.pointerId === resizing?.id) resizing = undefined;
    });
  }

  resize.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: -20, ArrowUp: -20, ArrowRight: 20, ArrowDown: 20 }[event.key];
    if (!step) return;
    event.preventDefault();
    const { left, top, width } = panel.getBoundingClientRect();
    resizeTo(width + step, left, top);
  });

  new ResizeObserver(() => {
    if (!available || !open) return;
    keepOnscreen();
    redraw();
  }).observe(panel);
  window.addEventListener("resize", keepOnscreen);
  openButton.addEventListener("click", toggle);
  closeButton.addEventListener("click", toggle);
  zoomIn.addEventListener("click", () => setZoom(zoom[mode] / ZOOM_STEP));
  zoomOut.addEventListener("click", () => setZoom(zoom[mode] * ZOOM_STEP));
  for (const button of modes) button.addEventListener("click", () => setMode(button.dataset.mapMode));

  canvas.addEventListener("wheel", (event) => {
    if (!available || !open || event.ctrlKey) return;
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    setZoom(zoom[mode] * Math.exp(event.deltaY * units * .002));
  }, { passive: false });
  canvas.addEventListener("pointermove", (event) => {
    pointer = { x: event.clientX, y: event.clientY };
    updateTooltip();
  });
  canvas.addEventListener("pointerleave", () => {
    pointer = undefined;
    updateTooltip();
  });
  panel.dataset.mapMode = mode;
  updateControls();

  return {
    get hidden() { return !available || !open; },
    get mode() { return mode; },
    get zoom() { return zoom[mode]; },
    get focusedPlanet() { return focusedPlanet; },
    showPlanet(id) {
      if (!available) return;
      focusedPlanet = id;
      setMode("location");
      open = true;
      refreshVisibility();
      closeButton.focus();
    },
    setAvailable(value) {
      if (available === value) return;
      available = value;
      if (!available) focusedPlanet = undefined;
      refreshVisibility();
    },
    toggle,
    setMarkers(next) {
      markers = next;
      updateTooltip();
    },
    selectMarkerAt(x, y) {
      const marker = markerAt({ x, y });
      if (marker?.system) setMode("location");
      return marker?.id;
    },
  };
}

function drawGrid(context, size, spacing, originX, originY) {
  const minor = spacing / 4;
  context.save();
  context.lineWidth = 1;
  for (const [step, color] of [[minor, "#8aa6d40b"], [spacing, "#8aa6d428"]]) {
    const firstX = ((originX % step) + step) % step;
    const firstY = ((originY % step) + step) % step;
    context.strokeStyle = color;
    context.beginPath();
    for (let x = firstX; x < size; x += step) {
      context.moveTo(x, 0);
      context.lineTo(x, size);
    }
    for (let y = firstY; y < size; y += step) {
      context.moveTo(0, y);
      context.lineTo(size, y);
    }
    context.stroke();
  }
  context.restore();
}

export function drawLocationGrid(context, size, left, top, scale) {
  const spacing = 2 ** Math.round(Math.log2(58 / scale));
  drawGrid(context, size, spacing * scale, -(left % spacing) * scale, -(top % spacing) * scale);
}

const galaxyStars = Array.from({ length: 165 }, (_, index) => {
  const arm = index % 3;
  const radius = .043 + ((index * 37) % 169) / 420;
  const angle = arm * 2 * Math.PI / 3 + radius * 12 + Math.sin(index * 83.1) * .67;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, alpha: .12 + (index % 7) * .07 };
});

export function drawGalaxyMap(context, size, range) {
  const center = size / 2;
  const extent = size / range;
  const haze = context.createRadialGradient(center, center, 0, center, center, Math.min(size, extent) * .55);
  haze.addColorStop(0, "#232743");
  haze.addColorStop(.4, "#141a31");
  haze.addColorStop(1, "#070b15");
  context.fillStyle = haze;
  context.fillRect(0, 0, size, size);

  drawGrid(context, size, 56, center, center);

  context.strokeStyle = "#aab2ed36";
  context.beginPath();
  for (let i = 1; i <= 3; i++) {
    const radius = extent * i / 7.1;
    context.moveTo(center + radius, center);
    context.arc(center, center, radius, 0, 2 * Math.PI);
  }
  context.stroke();
  for (const star of galaxyStars) {
    context.fillStyle = `rgba(178, 208, 255, ${star.alpha})`;
    context.fillRect(center + star.x * extent, center + star.y * extent, 1.2, 1.2);
  }

  context.strokeStyle = "#89ecf7";
  context.lineWidth = 1.3;
  context.beginPath();
  context.arc(center, center, 7, 0, 2 * Math.PI);
  context.stroke();
  context.fillStyle = "#e2fbff";
  context.beginPath();
  context.arc(center, center, 3, 0, 2 * Math.PI);
  context.fill();
  context.font = "600 11px system-ui";
  context.textAlign = "center";
  context.fillText(SYSTEM_LABEL, center, center + 24);
  return [{ x: center, y: center, radius: 14, label: SYSTEM_LABEL, system: true }];
}
