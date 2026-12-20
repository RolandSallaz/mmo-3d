// Coordinates are relative to the top left of the zoomed view, before pixel scaling.
export function circleVisible(x, y, radius, width, height) {
  const dx = x < 0 ? -x : x > width ? x - width : 0;
  if (dx > radius) return false;
  const dy = y < 0 ? -y : y > height ? y - height : 0;
  return dx * dx + dy * dy <= radius * radius;
}

// Separating axes of a padded viewport and a line segment. Neither endpoint
// needs to be inside the view for a beam or trail to cross the screen.
export function segmentVisible(x, y, endX, endY, padding, width, height) {
  if (Math.max(x, endX) < -padding || Math.min(x, endX) > width + padding ||
      Math.max(y, endY) < -padding || Math.min(y, endY) > height + padding) return false;
  const nx = endY - y, ny = x - endX;
  const distance = (x - width / 2) * nx + (y - height / 2) * ny;
  return Math.abs(distance) <= (width / 2 + padding) * Math.abs(nx) + (height / 2 + padding) * Math.abs(ny);
}

// Visible texture bounds in top-left coordinates. Keep a filtering margin
// and reuse the larger cached region while the camera moves inside it.
export function textureBounds(size, view, padding = 2) {
  if (!view) return { left: 0, top: 0, right: size, bottom: size };
  const { x, y, extent, width, height } = view;
  const scale = size / (2 * extent);
  return {
    left: Math.max(0, Math.floor((extent - x) * scale) - padding),
    top: Math.max(0, Math.floor((extent - y) * scale) - padding),
    right: Math.min(size, Math.ceil((extent + width - x) * scale) + padding),
    bottom: Math.min(size, Math.ceil((extent + height - y) * scale) + padding),
  };
}

// Grow immediately, but keep a slightly oversized projection during short
// excursions over a tile boundary. Expire unused space even in steady flight.
export function holdModelRegion(state, rect, width, height, ratio, time) {
  const sameView = state.width === width && state.height === height && state.ratio === ratio;
  const previous = state.rect;
  if (sameView && previous && rect && time >= state.since && time - state.since < 550 &&
      (rect.right - rect.left) * (rect.bottom - rect.top) * 2 >=
        (previous.right - previous.left) * (previous.bottom - previous.top) &&
      rect.left >= previous.left && rect.right <= previous.right &&
      rect.top >= previous.top && rect.bottom <= previous.bottom) {
    if (rect.left === previous.left && rect.right === previous.right &&
        rect.top === previous.top && rect.bottom === previous.bottom) state.since = time;
    return previous;
  }
  state.width = width;
  state.height = height;
  state.ratio = ratio;
  state.since = time;
  state.rect = rect;
  return rect;
}
