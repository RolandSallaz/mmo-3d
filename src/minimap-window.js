import { createToolbarFold } from "./toolbar-fold.js";
import { DEEP_RIFT_ID, FRONTIERS, HOME_BELTS, SYSTEM_CONNECTIONS, systemRoute } from "../shared/world.js";

import { enableHudDrag, HUD_MARGIN as EDGE, positionHudWindow } from "./hud-window.js";
const MIN_WIDTH = 156;
const ZOOM_STEP = 1.35;
const LIMITS = { location: [600, 36000], galaxy: [.45, 2.4] };
const INSPECTION_RANGE = 16_000;
const beltRange = id => id === HOME_BELTS.lumena ? 9400
  : id === HOME_BELTS.nival || id === HOME_BELTS.saffron ? 6500 : undefined;
const DRAG_THRESHOLD = 6;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function setupMapWindow(panel, canvas, openButton, redraw, {
  initiallyOpen = true, range = 2400, maxWidth = 460, startQuestTravel,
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
  const galaxyConsole = panel.querySelector(".galaxy-console");
  const galaxyCurrent = panel.querySelector("#galaxy-current");
  const galaxyRoute = panel.querySelector("#galaxy-route");
  const outpostButton = panel.querySelector("#map-outpost");
  const questCoursePanel = panel.querySelector(".map-quest-course");
  const questCourseName = questCoursePanel?.querySelector("strong");
  const questTravelButton = questCoursePanel?.querySelector("button");
  const setVisibility = createToolbarFold(panel, openButton);
  const zoom = { location: range, galaxy: 1 };
  let customRange = false;
  let mode = "location";
  let focusedPlanet;
  let questCourse;
  let inspectedSystem;
  let inspectionZoom = INSPECTION_RANGE;
  let available = false;
  let open = initiallyOpen;
  let markers = [];
  let pointer;
  let pinch;
  let resizing;
  let resizeFrame;
  let galaxyOffset = { x: 0, y: 0 };
  let galaxyDrag;
  let ignoreGalaxyClick;
  enableHudDrag(panel, header);

  function currentZoom() {
    return mode === "location" && (inspectedSystem || questCourse) ? inspectionZoom : zoom[mode];
  }

  function updateControls() {
    const inspecting = mode === "location" && Boolean(inspectedSystem);
    title.textContent = inspecting ? `Карта · ${inspectedSystem.name}` : defaultTitle;
    panel.toggleAttribute("data-map-inspecting", inspecting);
    if (outpostButton) outpostButton.hidden = mode !== "location";
    if (galaxyConsole) galaxyConsole.hidden = mode !== "galaxy";
    if (questCoursePanel) {
      questCoursePanel.hidden = mode !== "location" || !questCourse;
      questCourseName.textContent = questCourse?.name ?? "";
      questTravelButton.hidden = !questCourse?.canTravel;
    }
    if (galaxyConsole) canvas.tabIndex = mode === "galaxy" ? 0 : -1;
    panel.toggleAttribute("data-galaxy-zoomed", mode === "galaxy" && zoom.galaxy < 1);
    canvas.setAttribute("aria-label", inspecting ? `Карта сектора ${inspectedSystem.name}. Клик по точке — проложить курс` :
      mode === "location" ? "Карта локации. Клик по метке — выбрать объект, клик по пустому месту — проложить курс" :
        "Карта галактики. Клик по сектору открывает карту локации. При увеличении карту можно двигать мышью или стрелками. Home — общий вид.");
    const [min, max] = LIMITS[mode];
    zoomIn.disabled = currentZoom() <= min;
    zoomOut.disabled = currentZoom() >= max;
    panel.toggleAttribute("data-inspecting", inspecting);
    for (const button of modes) button.setAttribute("aria-pressed", String(button.dataset.mapMode === mode));
  }

  function setGalaxyOffset(x, y) {
    const limit = Math.max(0, 1 / zoom.galaxy - 1) * .42;
    const next = { x: clamp(x, -limit, limit), y: clamp(y, -limit, limit) };
    if (next.x === galaxyOffset.x && next.y === galaxyOffset.y) return false;
    galaxyOffset = next;
    return true;
  }

  function galaxyAnchor(x, y) {
    const bounds = canvas.getBoundingClientRect();
    return { x: (x - bounds.left) / bounds.width - .5, y: (y - bounds.top) / bounds.height - .5 };
  }

  function setZoom(value, anchor = { x: 0, y: 0 }) {
    const next = clamp(value, ...LIMITS[mode]);
    if (mode === "galaxy") {
      const ratio = zoom.galaxy / next;
      zoom.galaxy = next;
      setGalaxyOffset(anchor.x - (anchor.x - galaxyOffset.x) * ratio, anchor.y - (anchor.y - galaxyOffset.y) * ratio);
    } else if (inspectedSystem || questCourse) inspectionZoom = next;
    else {
      customRange = true;
      zoom[mode] = next;
    }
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
      const overLabel = marker.captionWidth && Math.abs(x - marker.captionX) <= marker.captionWidth / 2 &&
        y >= marker.captionY - 11 && y <= marker.captionY + 4;
      if ((distance <= marker.radius || overLabel) && distance < best) {
        nearest = marker;
        best = distance;
      }
    }
    return nearest ?? area;
  }

  function updateTooltip() {
    if (galaxyDrag?.moved) return;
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
    galaxyDrag = undefined;
    canvas.removeAttribute("data-panning");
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
    setVisibility(available, open, animate);
    pointer = undefined;
    pinch = undefined;
    galaxyDrag = undefined;
    canvas.removeAttribute("data-panning");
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
      questCourse = undefined;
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
    if (resizeFrame || !available || !open) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = undefined;
      if (!available || !open) return;
      keepOnscreen();
      redraw();
    });
  }).observe(panel);
  window.addEventListener("resize", keepOnscreen);
  openButton.addEventListener("click", toggle);
  closeButton.addEventListener("click", toggle);
  zoomIn.addEventListener("click", () => setZoom(currentZoom() / ZOOM_STEP));
  zoomOut.addEventListener("click", () => setZoom(currentZoom() * ZOOM_STEP));
  questTravelButton?.addEventListener("click", () => {
    if (questCourse?.canTravel && mode === "location") startQuestTravel(questCourse.id);
  });
  for (const button of modes) button.addEventListener("click", () => {
    inspectedSystem = undefined;
    if (button.dataset.mapMode === mode) {
      updateControls();
      redraw();
    } else setMode(button.dataset.mapMode);
  });

  if (galaxyConsole) {
    canvas.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0 || mode !== "galaxy") return;
      ignoreGalaxyClick = false;
      if (zoom.galaxy >= 1) return;
      galaxyDrag = { id: event.pointerId, x: event.clientX, y: event.clientY, start: galaxyOffset, moved: false };
      canvas.setPointerCapture(event.pointerId);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      canvas.addEventListener(type, (event) => {
        if (event.pointerId !== galaxyDrag?.id) return;
        ignoreGalaxyClick = type === "pointerup" && galaxyDrag.moved;
        galaxyDrag = undefined;
        canvas.removeAttribute("data-panning");
      });
    }
    canvas.addEventListener("click", (event) => {
      if (mode !== "galaxy" || !ignoreGalaxyClick) return;
      ignoreGalaxyClick = false;
      event.stopImmediatePropagation();
    }, { capture: true });
    canvas.addEventListener("keydown", (event) => {
      if (mode !== "galaxy") return;
      if (event.key === "Home") {
        event.preventDefault();
        setZoom(1);
        return;
      }
      const delta = { ArrowLeft: [.12, 0], ArrowRight: [-.12, 0], ArrowUp: [0, .12], ArrowDown: [0, -.12] }[event.key];
      if (!delta || zoom.galaxy >= 1) return;
      event.preventDefault();
      if (setGalaxyOffset(galaxyOffset.x + delta[0], galaxyOffset.y + delta[1])) redraw();
    });
  }

  canvas.addEventListener("wheel", (event) => {
    if (!available || !open || event.ctrlKey) return;
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    const anchor = mode === "galaxy" ? galaxyAnchor(event.clientX, event.clientY) : undefined;
    setZoom(currentZoom() * Math.exp(event.deltaY * units * .002), anchor);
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
    if (mode === "galaxy") {
      const [first, second] = event.targetTouches;
      pinch.anchor = galaxyAnchor((first.clientX + second.clientX) / 2, (first.clientY + second.clientY) / 2);
    }
    galaxyDrag = undefined;
    canvas.removeAttribute("data-panning");
    pointer = undefined;
    tooltip.hidden = true;
  }, { passive: false });
  canvas.addEventListener("touchmove", (event) => {
    if (!pinch) return;
    event.preventDefault();
    if (event.targetTouches.length >= 2) {
      setZoom(pinch.zoom * pinch.distance / touchDistance(event.targetTouches), pinch.anchor);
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
    if (event.pointerId === galaxyDrag?.id) {
      const dx = event.clientX - galaxyDrag.x;
      const dy = event.clientY - galaxyDrag.y;
      if (galaxyDrag.moved || Math.hypot(dx, dy) >= DRAG_THRESHOLD) {
        galaxyDrag.moved = true;
        canvas.setAttribute("data-panning", "");
        pointer = undefined;
        tooltip.hidden = true;
        if (setGalaxyOffset(galaxyDrag.start.x + dx / canvas.clientWidth, galaxyDrag.start.y + dy / canvas.clientHeight)) redraw();
        return;
      }
    }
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
    get galaxyOffset() { return galaxyOffset; },
    get focusedPlanet() { return focusedPlanet; },
    get questTargetId() { return questCourse?.id; },
    get inspectedSystemId() { return inspectedSystem?.id; },
    fitSector(id) {
      if (customRange) return;
      zoom.location = beltRange(id) ?? range;
    },
    inspectSystem(id, name) {
      focusedPlanet = undefined;
      questCourse = undefined;
      inspectedSystem = { id, name };
      inspectionZoom = beltRange(id) ?? INSPECTION_RANGE;
      setMode("location");
      updateControls();
      refreshVisibility();
      modes.find((button) => button.dataset.mapMode === "galaxy")?.focus();
    },
    showPlanet(id, course) {
      if (!available) return;
      inspectedSystem = undefined;
      focusedPlanet = id;
      questCourse = course;
      if (course) inspectionZoom = INSPECTION_RANGE;
      setMode("location");
      updateControls();
      open = true;
      refreshVisibility();
      (course?.canTravel ? questTravelButton : closeButton).focus();
    },
    updateQuestTarget(target) {
      if (!questCourse) return;
      questCourse = target?.id === questCourse.id ? target : undefined;
      if (!questCourse) focusedPlanet = undefined;
      updateControls();
      if (!this.hidden) keepOnscreen();
    },
    setAvailable(value) {
      if (available === value) return;
      available = value;
      if (!available) {
        focusedPlanet = undefined;
        questCourse = undefined;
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
    setGalaxyView(view) {
      this.setMarkers(view.markers);
      if (!galaxyConsole) return;
      const currentName = markers.find(({ id }) => id === view.currentId)?.name ?? "—";
      if (galaxyCurrent.textContent !== currentName) galaxyCurrent.textContent = currentName;
      const jumps = view.route.length - 1;
      const routeText = jumps > 0 ? `${jumps} ${jumps === 1 ? "прыжок" : jumps < 5 ? "прыжка" : "прыжков"} · ${view.route.map(({ name }) => name).join(" → ")}` : "";
      galaxyRoute.hidden = !routeText;
      if (galaxyRoute.textContent !== routeText) galaxyRoute.textContent = routeText;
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

function drawJumpArrow(context, start, end) {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (length < 20) return;
  const dx = (end.x - start.x) / length;
  const dy = (end.y - start.y) / length;
  const x = start.x + dx * length * .64;
  const y = start.y + dy * length * .64;
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(x - dx * 6 - dy * 3, y - dy * 6 + dx * 3);
  context.lineTo(x - dx * 6 + dy * 3, y - dy * 6 - dx * 3);
  context.closePath();
  context.fill();
}

// Schematic coordinates only. Flight times and gate bearings use world coordinates.
const chart = new Map([
  [DEEP_RIFT_ID, { x: 0, y: 0, side: "above" }],
  ["hive", { x: .16, y: -.345, side: "above" }],
  ["mirage", { x: -.41, y: -.24, side: "above" }],
  ["caldera", { x: .185, y: .37, side: "above" }],
  ["foundry", { x: .325, y: .03, side: "above" }],
  ["abyss", { x: -.135, y: .01, side: "left" }],
  ["quiet-harbor", { x: .365, y: -.38, side: "below" }],
]);
for (const [home, angle] of [["lumena", -90], ["nival", 150], ["saffron", 30]]) {
  const { inner, outer } = FRONTIERS[home];
  function place(id, radius, degrees, side) {
    const a = degrees * Math.PI / 180;
    chart.set(id, { x: radius * Math.cos(a), y: radius * Math.sin(a), home, side });
  }
  place(home, .418, angle, home === "lumena" ? "above" : "below");
  place(HOME_BELTS[home], .29, angle, home === "lumena" ? "left" : home === "nival" ? "northWest" : "northEast");
  place(inner, .145, angle, home === "lumena" ? "upperRight" : home === "nival" ? "southEast" : "southWest");
  place(outer, .325, angle + 60, home === "saffron" ? "below" : "above");
}

export function drawGalaxyMap(context, size, systems, { range, offset, currentId, destinationId }) {
  const centerX = size * (.5 + offset.x);
  const centerY = size * (.5 + offset.y);
  const extent = size / range;
  context.fillStyle = "#060912";
  context.fillRect(0, 0, size, size);

  for (const [x, y, radius, color] of [
    [-.27, -.16, .44, "#30375c86"],
    [.16, .1, .37, "#223f5875"],
    [.4, .24, .24, "#48364f59"],
  ]) {
    const px = centerX + x * extent;
    const py = centerY + y * extent;
    const glow = context.createRadialGradient(px, py, 0, px, py, radius * extent);
    glow.addColorStop(0, color);
    glow.addColorStop(1, "#00000000");
    context.fillStyle = glow;
    context.fillRect(px - radius * extent, py - radius * extent, radius * extent * 2, radius * extent * 2);
  }
  for (const star of galaxyStars) {
    context.fillStyle = `rgba(178, 208, 255, ${star.alpha})`;
    context.fillRect(centerX + star.x * extent, centerY + star.y * extent, star.size, star.size);
  }
  drawGrid(context, size, extent / 7, centerX, centerY);

  const positions = new Map(systems.map(({ id, mapX, mapY }) => {
    const point = chart.get(id) ?? { x: mapX, y: mapY };
    return [id, { x: centerX + point.x * extent, y: centerY + point.y * extent }];
  }));
  const names = new Map(systems.map(({ id, label }) => [id, label]));
  const colors = new Map(systems.map(({ id, color }) => [id, color]));
  for (const [home, belt] of Object.entries(HOME_BELTS)) colors.set(belt, colors.get(home));
  context.save();
  context.strokeStyle = "#88bed921";
  context.lineWidth = 1;
  for (const radius of [.145, .29, .418]) {
    context.beginPath();
    context.arc(centerX, centerY, radius * extent, 0, Math.PI * 2);
    context.stroke();
  }
  context.restore();
  context.save();
  for (const [from, to] of SYSTEM_CONNECTIONS) {
    const start = positions.get(from);
    const end = positions.get(to);
    const branch = chart.get(from)?.home;
    const home = branch && branch === chart.get(to)?.home;
    context.strokeStyle = home ? `${colors.get(branch)}aa` : "#a7beda75";
    context.lineWidth = home ? 1.8 : 1.3;
    context.setLineDash(home ? [] : [4, 5]);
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
    context.fillStyle = "#ffe486";
    for (let index = 1; index < route.length; index++) {
      drawJumpArrow(context, positions.get(route[index - 1]), positions.get(route[index]));
    }
    context.restore();
  }
  context.font = `600 ${clamp(Math.round(size / 43), 10, 12)}px system-ui`;
  context.textAlign = "center";
  const captions = [];
  const points = [...positions.values()];
  function caption(x, y, width, preferred) {
    const dx = width / 2 + 16;
    const offsets = {
      upperRight: [dx - 5, -23], northWest: [-width * .38, -23], northEast: [width * .38, -23],
      southWest: [-width * .25, 23], southEast: [width * .25, 23],
      above: [0, -23], below: [0, 23], left: [-dx, 0], right: [dx, 0],
    };
    for (const side of new Set([preferred, "above", "below", "left", "right", "northWest", "northEast", "southWest", "southEast"])) {
      const [ox, oy] = offsets[side] ?? offsets.above;
      const cx = clamp(x + ox, width / 2 + 4, size - width / 2 - 4);
      const cy = clamp(y + oy, 13, size - 13);
      if (captions.some(box => Math.abs(cx - box.cx) < (width + box.width) / 2 + 3 && Math.abs(cy - box.cy) < (size < 360 ? 19 : 21))) continue;
      if (points.some(p => Math.hypot(Math.max(0, Math.abs(cx - p.x) - width / 2),
        Math.max(0, Math.abs(cy - p.y) - 9)) < (size < 360 ? 10 : 13))) continue;
      captions.push({ cx, cy, width });
      return { captionWidth: width, captionX: cx, captionY: cy + 4 };
    }
    return { captionWidth: 0 };
  }
  const markers = systems.map(({ id, label, fieldId, kind }) => {
    const { x, y } = positions.get(id);
    const current = id === currentId;
    const destination = !current && id === destinationId;
    const color = colors.get(id);
    const side = id === "lumena" && y < 36 ? "right" : chart.get(id)?.side;
    const visible = x >= 0 && x <= size && y >= 0 && y <= size;
    if (!visible) return { x, y, radius: 14, id, name: label, current, label };

    const { captionWidth, captionX, captionY } = caption(x, y, context.measureText(label).width + (size < 360 ? 6 : 14), side);
    const halo = context.createRadialGradient(x, y, 0, x, y, 29);
    halo.addColorStop(0, color + "66");
    halo.addColorStop(1, color + "00");
    context.fillStyle = halo;
    context.fillRect(x - 29, y - 29, 58, 58);
    context.strokeStyle = color;
    context.lineWidth = 1.5;
    context.beginPath();
    const radius = fieldId ? 7 : 8;
    if (kind === "hunt") {
      for (let i = 0; i < 6; i++) {
        const angle = i * Math.PI / 3;
        context.lineTo(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
      }
      context.closePath();
    } else if (kind === "pirate") {
      context.moveTo(x, y - radius);
      context.lineTo(x + radius, y + radius * .72);
      context.lineTo(x - radius, y + radius * .72);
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
    context.fillStyle = "#101b2c";
    context.fill();
    context.stroke();
    if (current || destination) {
      context.strokeStyle = current ? "#d8f7ff" : "#ffe486";
      context.lineWidth = 1.1;
      context.beginPath();
      context.arc(x, y, 12, 0, 2 * Math.PI);
      context.stroke();
    }
    context.fillStyle = color;
    context.beginPath();
    context.arc(x, y, fieldId ? 2 : 3.2, 0, 2 * Math.PI);
    context.fill();
    if (!captionWidth) return { x, y, radius: 14, id, name: label, current, label };
    context.beginPath();
    context.roundRect(captionX - captionWidth / 2, captionY - 13, captionWidth, 18, 4);
    context.fillStyle = "#0b1525ec";
    context.fill();
    context.strokeStyle = current || destination ? color : `${color}51`;
    context.lineWidth = 1;
    context.stroke();
    context.fillStyle = destination ? "#ffe486" : "#e2edf8";
    context.fillText(label, captionX, captionY);
    return { x, y, radius: 14, id, name: label, current, captionWidth, captionX, captionY, label };
  });
  return { markers, currentId, route: route.map((id) => ({ id, name: names.get(id) })) };
}

// A small diamond marks a patrol. The larger, crowned marker is the boss.
// Only the fixed site captions and the two compact contact icons use this cache.
const cryoniteIcons = new Map();
export function drawCryoniteMarker(ctx, x, y, boss, label, compact = false) {
  const key = [boss, label, compact].join("/");
  let icon = cryoniteIcons.get(key);
  if (!icon) {
    const canvas = document.createElement("canvas");
    const brush = canvas.getContext("2d");
    brush.font = "600 11px system-ui";
    const half = label ? Math.ceil(brush.measureText(label).width / 2) + 4 : compact ? 8 : 12;
    const top = compact ? 8 : 12;
    canvas.width = half * 4;
    canvas.height = (top + (label ? 32 : top)) * 2;
    brush.scale(2, 2);
    const caption = paintCryoniteMarker(brush, half, top, boss, label, compact);
    icon = { canvas, half, top, caption };
    cryoniteIcons.set(key, icon);
  }
  const { canvas, half, top, caption } = icon;
  ctx.drawImage(canvas, x - half, y - top, canvas.width / 2, canvas.height / 2);
  if (caption) return { captionX: x, captionY: y + caption.captionY - top, captionWidth: caption.captionWidth };
}

function paintCryoniteMarker(ctx, x, y, boss, label, compact) {
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = boss ? "#ddbeff" : "#87eeff";
  ctx.fillStyle = "#0b223a";
  if (boss) {
    ctx.beginPath();
    ctx.arc(0, 0, compact ? 6 : 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  let caption;
  if (label) {
    ctx.font = "600 11px system-ui";
    caption = { captionX: x, captionY: y + (boss ? 24 : 19), captionWidth: ctx.measureText(label).width };
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    const color = ctx.strokeStyle;
    ctx.strokeStyle = "#070e1e";
    ctx.strokeText(label, 0, boss ? 24 : 19);
    ctx.fillStyle = color;
    ctx.fillText(label, 0, boss ? 24 : 19);
  }
  if (compact) ctx.scale(.55, .55);
  ctx.beginPath();
  if (boss) {
    ctx.moveTo(-6, -3);
    for (const [dx, dy] of [[-3, 0], [0, -6], [3, 0], [6, -3], [4, 4], [-4, 4]]) ctx.lineTo(dx, dy);
  } else {
    ctx.moveTo(0, -6);
    ctx.lineTo(5, 0);
    ctx.lineTo(0, 6);
    ctx.lineTo(-5, 0);
  }
  ctx.closePath();
  ctx.fillStyle = boss ? "#e4c8ff" : "#89f1ff";
  ctx.fill();
  ctx.restore();
  return caption;
}
