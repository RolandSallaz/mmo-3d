import { createToolbarFold } from "./toolbar-fold.js";
import { SYSTEM_CONNECTIONS, systemRoute } from "../shared/world.js";

import { enableHudDrag, HUD_MARGIN as EDGE, positionHudWindow } from "./hud-window.js";
const MIN_WIDTH = 156;
const ZOOM_STEP = 1.35;
const LIMITS = { location: [600, 36000], galaxy: [.45, 2.4] };
const SOLAR_MARKER_COLOR = "#7cddff";
const MINING_MARKER_COLOR = "#ffab65";
const PIRATE_MARKER_COLOR = "#ff777b";

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function setupMapWindow(panel, canvas, openButton, redraw, {
  initiallyOpen = true, range = 2400, maxWidth = 460,
} = {}) {
  const header = panel.querySelector(".minimap-header");
  const title = header.querySelector("strong");
  const defaultTitle = title.textContent;
  const resize = panel.querySelector("[data-map-resize]");
  const closeButton = panel.querySelector("[data-map-close]");
  const zoomIn = panel.querySelector("[data-zoom-in]");
  const zoomOut = panel.querySelector("[data-zoom-out]");
  const modes = [...panel.querySelectorAll("[data-map-mode]")];
  const tooltip = panel.querySelector(".map-tooltip");
  const contextMenu = panel.querySelector(".map-context-menu");
  const setVisibility = createToolbarFold(panel, openButton);
  const zoom = { location: range, galaxy: 1 };
  let mode = "location";
  let focusedPlanet;
  let inspectedSystem;
  let inspectionZoom = 12_800;
  let contextMarker;
  let available = false;
  let open = initiallyOpen;
  let markers = [];
  let pointer;
  let pinch;
  let resizing;
  enableHudDrag(panel, header);

  function currentZoom() {
    return mode === "location" && inspectedSystem ? inspectionZoom : zoom[mode];
  }

  function updateControls() {
    const inspecting = mode === "location" && Boolean(inspectedSystem);
    title.textContent = inspecting ? `Карта · ${inspectedSystem.name}` : defaultTitle;
    panel.toggleAttribute("data-map-inspecting", inspecting);
    canvas.setAttribute("aria-label", inspecting ? `Карта системы ${inspectedSystem.name} · Осмотр` :
      mode === "location" ? "Карта локации. Клик по метке — выбрать объект, клик по пустому месту — проложить курс" :
        "Карта галактики. ЛКМ — маршрут, ПКМ — меню системы");
    const [min, max] = LIMITS[mode];
    zoomIn.disabled = currentZoom() <= min;
    zoomOut.disabled = currentZoom() >= max;
    title.textContent = mode === "location" && inspectedSystem ? `Карта · ${inspectedSystem.name}` : defaultTitle;
    panel.toggleAttribute("data-inspecting", mode === "location" && Boolean(inspectedSystem));
    for (const button of modes) button.setAttribute("aria-pressed", String(button.dataset.mapMode === mode));
  }

  function setZoom(value) {
    const next = clamp(value, ...LIMITS[mode]);
    if (mode === "location" && inspectedSystem) inspectionZoom = next;
    else zoom[mode] = next;
    closeContextMenu();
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
      const overLabel = marker.captionWidth && Math.abs(x - marker.x) <= marker.captionWidth / 2 &&
        y >= marker.y + 9 && y <= marker.y + 25;
      if ((distance <= marker.radius || overLabel) && distance < best) {
        nearest = marker;
        best = distance;
      }
    }
    return nearest ?? area;
  }

  function updateTooltip() {
    if (contextMarker) return;
    const item = markerAt(pointer, true);
    tooltip.hidden = !item;
    if (!item) return;
    if (tooltip.textContent !== item.label) tooltip.textContent = item.label;
    tooltip.style.left = `${clamp(item.x + 9, 4, canvas.clientWidth - tooltip.offsetWidth - 4)}px`;
    tooltip.style.top = `${clamp(item.y + 9, 4, canvas.clientHeight - tooltip.offsetHeight - 4)}px`;
  }

  function closeContextMenu() {
    if (!contextMarker) return;
    contextMarker = undefined;
    contextMenu.hidden = true;
  }

  function setMode(next) {
    if (next === mode) return;
    closeContextMenu();
    mode = next;
    panel.dataset.mapMode = mode;
    markers = [];
    updateTooltip();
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
    closeContextMenu();
    setVisibility(available, open, animate);
    pointer = undefined;
    pinch = undefined;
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
    if (!open) {
      focusedPlanet = undefined;
      inspectedSystem = undefined;
      updateControls();
    }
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
  zoomIn.addEventListener("click", () => setZoom(currentZoom() / ZOOM_STEP));
  zoomOut.addEventListener("click", () => setZoom(currentZoom() * ZOOM_STEP));
  for (const button of modes) button.addEventListener("click", () => {
    inspectedSystem = undefined;
    if (button.dataset.mapMode === mode) {
      updateControls();
      redraw();
    } else setMode(button.dataset.mapMode);
  });

  if (contextMenu) {
    canvas.addEventListener("contextmenu", (event) => {
      if (!available || !open || mode !== "galaxy") return;
      event.preventDefault();
      const marker = markerAt({ x: event.clientX, y: event.clientY });
      if (!marker) return;
      contextMarker = marker;
      tooltip.hidden = true;
      contextMenu.hidden = false;
      contextMenu.setAttribute("aria-label", `Действия · ${marker.name}`);
      const routeButton = contextMenu.querySelector('[data-galaxy-action="route"]');
      routeButton.disabled = marker.current;
      const bounds = canvas.getBoundingClientRect();
      contextMenu.style.left = `${clamp(event.clientX - bounds.left, 3, Math.max(3, bounds.width - contextMenu.offsetWidth - 3))}px`;
      contextMenu.style.top = `${clamp(event.clientY - bounds.top, 3, Math.max(3, bounds.height - contextMenu.offsetHeight - 3))}px`;
      (routeButton.disabled ? contextMenu.querySelector('[data-galaxy-action="inspect"]') : routeButton).focus();
    });
    contextMenu.addEventListener("click", (event) => {
      const action = event.target.closest("[data-galaxy-action]")?.dataset.galaxyAction;
      if (!action || !contextMarker) return;
      const marker = contextMarker;
      closeContextMenu();
      canvas.dispatchEvent(new CustomEvent("galaxy:action", { detail: { action, marker } }));
    });
    document.addEventListener("pointerdown", (event) => {
      if (!contextMenu.contains(event.target)) closeContextMenu();
    });
    panel.addEventListener("keydown", (event) => {
      if (!contextMarker || event.key !== "Escape") return;
      event.stopPropagation();
      closeContextMenu();
      modes.find((button) => button.dataset.mapMode === "galaxy")?.focus();
    });
  }

  canvas.addEventListener("wheel", (event) => {
    if (!available || !open || event.ctrlKey) return;
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    setZoom(currentZoom() * Math.exp(event.deltaY * units * .002));
  }, { passive: false });

  function touchDistance(touches) {
    const a = touches[0];
    const b = touches[1];
    return Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
  }

  canvas.addEventListener("touchstart", (event) => {
    if (!available || !open || event.targetTouches.length < 2) return;
    event.preventDefault();
    pinch = { distance: touchDistance(event.targetTouches), zoom: currentZoom() };
    pointer = undefined;
    tooltip.hidden = true;
  }, { passive: false });
  canvas.addEventListener("touchmove", (event) => {
    if (!pinch) return;
    event.preventDefault();
    if (event.targetTouches.length >= 2) {
      setZoom(pinch.zoom * pinch.distance / touchDistance(event.targetTouches));
    }
  }, { passive: false });
  for (const type of ["touchend", "touchcancel"]) {
    canvas.addEventListener(type, (event) => {
      if (!pinch) return;
      event.preventDefault();
      if (!event.targetTouches.length) pinch = undefined;
      else if (event.targetTouches.length >= 2) {
        pinch = { distance: touchDistance(event.targetTouches), zoom: currentZoom() };
      }
    }, { passive: false });
  }
  canvas.addEventListener("pointermove", (event) => {
    if (pinch && event.pointerType === "touch") return;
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
    get zoom() { return currentZoom(); },
    get focusedPlanet() { return focusedPlanet; },
    get inspectedSystemId() { return inspectedSystem?.id; },
    inspectSystem(id, name) {
      focusedPlanet = undefined;
      inspectedSystem = { id, name };
      inspectionZoom = 12_800;
      setMode("location");
      updateControls();
      refreshVisibility();
      modes.find((button) => button.dataset.mapMode === "galaxy")?.focus();
    },
    showPlanet(id) {
      if (!available) return;
      inspectedSystem = undefined;
      focusedPlanet = id;
      setMode("location");
      updateControls();
      open = true;
      refreshVisibility();
      closeButton.focus();
    },
    setAvailable(value) {
      if (available === value) return;
      available = value;
      if (!available) {
        focusedPlanet = undefined;
        inspectedSystem = undefined;
        updateControls();
      }
      refreshVisibility();
    },
    toggle,
    setMarkers(next) {
      markers = next;
      updateTooltip();
    },
    selectMarkerAt(x, y) {
      return markerAt({ x, y })?.id;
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

function createGalaxyStars() {
  let seed = 0x1a57963b;
  const sample = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: 460 }, (_, index) => {
    const along = (sample() - .5) * 1.56;
    const across = (sample() + sample() + sample() - 1.5) * .27;
    const inBand = index >= 160;
    const light = sample() ** 3;
    return {
      x: inBand ? along * .86 - across * .5 : (sample() - .5) * 2.65,
      y: inBand ? along * .5 + across * .86 : (sample() - .5) * 2.65,
      alpha: .08 + light * .48,
      size: .65 + light * .95,
    };
  });
}

const galaxyStars = createGalaxyStars();

export function drawGalaxyMap(context, size, range, systems, currentId, destinationId) {
  const center = size / 2;
  const extent = size / range;
  context.fillStyle = "#060912";
  context.fillRect(0, 0, size, size);

  for (const [x, y, radius, color] of [
    [-.27, -.16, .44, "#30375c86"],
    [.16, .1, .37, "#223f5875"],
    [.4, .24, .24, "#48364f59"],
  ]) {
    const px = center + x * extent;
    const py = center + y * extent;
    const glow = context.createRadialGradient(px, py, 0, px, py, radius * extent);
    glow.addColorStop(0, color);
    glow.addColorStop(1, "#00000000");
    context.fillStyle = glow;
    context.fillRect(px - radius * extent, py - radius * extent, radius * extent * 2, radius * extent * 2);
  }
  for (const star of galaxyStars) {
    context.fillStyle = `rgba(178, 208, 255, ${star.alpha})`;
    context.fillRect(center + star.x * extent, center + star.y * extent, star.size, star.size);
  }

  const positions = new Map(systems.map(({ id, mapX, mapY }) =>
    [id, { x: center + mapX * extent, y: center + mapY * extent }]));
  const names = new Map(systems.map(({ id, label }) => [id, label]));
  context.save();
  context.strokeStyle = "#8dbde84f";
  context.lineWidth = 1;
  context.setLineDash([2, 4]);
  for (const [from, to] of SYSTEM_CONNECTIONS) {
    const start = positions.get(from);
    const end = positions.get(to);
    if (!start || !end) continue;
    context.beginPath();
    context.moveTo(start.x, start.y);
    context.lineTo(end.x, end.y);
    context.stroke();
  }
  context.restore();
  const route = destinationId && positions.has(destinationId) ? systemRoute(currentId, destinationId) : [];
  if (route.length) {
    context.save();
    context.strokeStyle = "#ffe486";
    context.shadowColor = "#ffbd59";
    context.shadowBlur = 9;
    context.lineWidth = 2.5;
    context.lineJoin = "round";
    context.beginPath();
    const start = positions.get(route[0]);
    context.moveTo(start.x, start.y);
    for (const id of route.slice(1)) {
      const point = positions.get(id);
      context.lineTo(point.x, point.y);
    }
    context.stroke();
    context.restore();
  }
  context.font = "600 11px system-ui";
  context.textAlign = "center";
  return systems.map(({ id, label, kind, fieldId, description }) => {
    const { x, y } = positions.get(id);
    const current = id === currentId;
    const destination = !current && id === destinationId;
    const pirate = kind === "pirate";
    const color = pirate ? PIRATE_MARKER_COLOR : fieldId ? MINING_MARKER_COLOR : SOLAR_MARKER_COLOR;
    context.strokeStyle = color;
    context.lineWidth = current ? 2 : 1.2;
    context.beginPath();
    const radius = current ? 8 : 6;
    if (pirate) {
      context.moveTo(x, y - radius);
      context.lineTo(x + radius, y + radius * .7);
      context.lineTo(x - radius, y + radius * .7);
      context.closePath();
    } else if (fieldId) {
      context.moveTo(x, y - radius);
      context.lineTo(x + radius, y);
      context.lineTo(x, y + radius);
      context.lineTo(x - radius, y);
      context.closePath();
    } else {
      context.arc(x, y, radius, 0, 2 * Math.PI);
    }
    context.stroke();
    if (destination) {
      context.strokeStyle = "#ffe486";
      context.beginPath();
      context.arc(x, y, 11, 0, 2 * Math.PI);
      context.stroke();
    }
    context.fillStyle = color;
    context.beginPath();
    context.arc(x, y, 3, 0, 2 * Math.PI);
    context.fill();
    context.fillText(label, x, y + 21);
    const stops = systemRoute(currentId, id).slice(1, -1).map((stop) => names.get(stop));
    const hint = current ? "Вы здесь" : stops.length ? `Промежуточные системы · ${stops.join(" → ")}` : "Прямой переход";
    return { x, y, radius: 14, id, name: label, current,
      captionWidth: context.measureText(label).width + 8,
      label: [label, description, hint].filter(Boolean).join(" · ") };
  });
}
