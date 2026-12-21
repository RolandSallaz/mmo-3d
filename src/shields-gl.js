import { FRAME_COLUMNS, FRAME_COUNT } from "./shield-atlas.js";

const vertex = `#version 300 es
layout(location=0) in vec4 shell;
uniform vec2 view;
out vec2 uv;
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 grid = vec2(${FRAME_COLUMNS}, ${Math.ceil(FRAME_COUNT / FRAME_COLUMNS)});
  uv = (vec2(mod(shell.w,grid.x),floor(shell.w/grid.x))+p)/grid;
  vec2 center = shell.xy + (p-.5)*shell.z;
  gl_Position = vec4(center/view*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D atlas;
in vec2 uv;
out vec4 color;
void main() { color = texture(atlas,uv); }`;

export function createShieldBatch(gl, compile, cover) {
  const program = compile(vertex, fragment);
  if (!program) return;
  const view = gl.getUniformLocation(program, "view");
  const groups = new Map();
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const capacity = 256 * 4;
  gl.bufferData(gl.ARRAY_BUFFER, capacity * 4, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(0, 1);
  return {
    pending: false,
    reset() {
      for (const group of groups.values()) group.used = 0;
      this.pending = false;
    },
    add(atlas, x, y, extent, frame) {
      let group = groups.get(atlas);
      if (!group) {
        if (Math.max(atlas.width, atlas.height) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) return false;
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        group = { texture, data: new Float32Array(capacity), used: 0 };
        groups.set(atlas, group);
      }
      if (group.used >= capacity) return false;
      cover(x, y, extent / 2);
      group.data[group.used++] = x;
      group.data[group.used++] = y;
      group.data[group.used++] = extent;
      group.data[group.used++] = frame;
      this.pending = true;
      return true;
    },
    draw(width, height) {
      gl.useProgram(program);
      gl.uniform2f(view, width, height);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const { texture, data, used } of groups.values()) {
        if (!used) continue;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, used);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, used / 4);
      }
    },
  };
}
