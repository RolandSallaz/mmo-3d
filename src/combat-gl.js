// Compact quads in the existing particle surface. Even a screen-wide diagonal
// laser shades only a narrow strip. Flashes and hits have their own small quads.
const vertex = `#version 300 es
layout(location=0) in vec4 line;
layout(location=1) in vec4 rgba;
layout(location=2) in vec2 style;
uniform vec2 view;
out vec2 uv;
flat out vec4 tint;
flat out float span;
flat out vec2 params;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec2 delta = line.zw - line.xy;
  span = length(delta);
  vec2 axis = span > .001 ? delta / span : vec2(1., 0.);
  float radius = abs(style.x) + 1.;
  uv = vec2((corner.x + 1.) * .5 * span, 0.) + corner * radius;
  vec2 pos = line.xy + axis * uv.x + vec2(-axis.y, axis.x) * uv.y;
  gl_Position = vec4(pos / view * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  tint = rgba;
  params = style;
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 uv;
flat in vec4 tint;
flat in float span;
flat in vec2 params;
out vec4 color;
void main() {
  float d = length(uv - vec2(clamp(uv.x, 0., span), 0.));
  float radius = abs(params.x);
  float aa = clamp(fwidth(d), .6, 2.);
  vec3 rgb = tint.rgb;
  float intensity;
  if (params.y < 0.) {
    intensity = 1. - smoothstep(radius - aa * .5, radius + aa * .5, d);
  } else if (params.x < 0.) {
    float ring = 1. - smoothstep(.35, .35 + aa, abs(d - radius));
    float angle = atan(uv.y, uv.x + .0001) - params.y;
    float spoke = abs(sin(2.5 * angle)) * d * .4;
    intensity = max(ring, step(.45 * radius, d) * step(d, radius) *
      (1. - smoothstep(.2, .2 + aa, spoke)));
  } else {
    float heat = max(0., 1. - d / radius);
    float core = 1. - smoothstep(.25, .25 + aa, d * params.y);
    rgb = mix(rgb, vec3(1.,.98,.92), core);
    intensity = max(core, heat * heat);
  }
  color = vec4(rgb, tint.a * intensity);
}`;

const colors = new Map();
function rgb(hex) {
  let color = colors.get(hex);
  if (!color) {
    const n = parseInt(hex.slice(1), 16);
    color = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    colors.set(hex, color);
  }
  return color;
}

export function createCombatBatch(gl, compile, cover) {
  const program = compile(vertex, fragment);
  if (!program) return;
  const view = gl.getUniformLocation(program, "view");
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  // Ten segments per missile, with room for simultaneous weapons and repairs.
  const data = new Float32Array((640 * 10 + 2048) * 10);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  for (let i = 0; i < 3; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, i === 2 ? 2 : 4, gl.FLOAT, false, 40, i * 16);
    gl.vertexAttribDivisor(i, 1);
  }
  let used = 0;
  function add(x, y, endX, endY, color, opacity, radius, style) {
    // Include AA and the corners of diagonal quads.
    const pad = (Math.abs(radius) + 1) * 1.42;
    cover(x, y, pad);
    cover(endX, endY, pad);
    data[used++] = x;
    data[used++] = y;
    data[used++] = endX;
    data[used++] = endY;
    data[used++] = color[0];
    data[used++] = color[1];
    data[used++] = color[2];
    data[used++] = opacity;
    data[used++] = radius;
    data[used++] = style;
  }
  return {
    get pending() { return used > 0; },
    reset() { used = 0; },
    trail(x, y, endX, endY, power) {
      if (used >= data.length) return false;
      add(x, y, endX, endY, rgb("#b3d3b4"), .45 * power, 1.5 - .75 * power, -1);
      return true;
    },
    laser(x, y, endX, endY, hex, opacity, flash, hitRadius, phase) {
      if (used + 30 > data.length) return false;
      const color = rgb(hex);
      add(x, y, endX, endY, color, opacity, 6, 1);
      if (flash > 0) add(x, y, x, y, color, flash, 16, .26);
      if (hitRadius) add(endX, endY, endX, endY, color, opacity, -hitRadius, phase % 6.2832);
      return true;
    },
    repair(x, y, endX, endY, power, time) {
      if (used + 30 > data.length) return false;
      add(x, y, endX, endY, rgb("#48ccff"), power, 2.2, 1.6);
      add(endX, endY, endX, endY, rgb("#8eeaff"), power, 5, .8);
      add(endX, endY, endX, endY, rgb("#ffb754"), power, -(.8 + time % 150 / 30), time % 291 * .02);
      return true;
    },
    draw(width, height) {
      if (!used) return;
      gl.useProgram(program);
      gl.uniform2f(view, width, height);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, used);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, used / 10);
      used = 0;
    },
  };
}
