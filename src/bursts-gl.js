import { createCombatBatch } from "./combat-gl.js";

// One instance per impact. Each six-vertex group is a separate particle,
// animated from the age of its parent. No per-particle uploads or timers.
const vertex = `#version 300 es
layout(location=0) in vec4 impact;
layout(location=1) in vec2 params;
uniform vec2 view;
uniform int stride;
out vec2 uv;
flat out vec4 tint;
flat out int shape;
const vec2 corners[6] = vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),vec2(-1,-1),vec2(1,1),vec2(-1,1));
void main() {
  int i = gl_VertexID / 6 * stride;
  int kind = int(impact.w);
  if (i >= (kind == 0 ? 18 : kind == 1 ? 23 : 27)) {
    gl_Position = vec4(2.,2.,0.,1.);
    return;
  }
  float n = float(i), t = impact.z;
  float expand = 1. - pow(1.-t,3.);
  float angle, reach, turn;
  vec2 extent;
  if (kind == 0) {
    angle = n * (stride == 1 ? 2.4 : .349066);
    reach = (18.+float(i%5)*6.) * expand;
    turn = angle + t * (i%2==1 ? 3. : -3.);
    extent = vec2(3.+float(i%4),1.7);
    tint = vec4(.82,1.,1.,1.-t);
    shape = 0;
  } else if (kind == 1) {
    angle = params.x + n*2.39996;
    reach = float(42+i*23%102) * (1.-exp(-t*2.5));
    float a = pow(1.-t,1.3+float(i%4)*.2);
    if (i < 8) {
      turn = angle + t*(n+4.);
      extent = vec2(3.8,2.);
      tint = vec4(i%3==1 ? vec3(.38,.43,.5) : vec3(.79,.54,.4),a);
      shape = 1;
    } else {
      turn = angle;
      extent = vec2(float(5+i%9)*(1.-t)*.5,i%4==0 ? .9 : .6);
      reach -= extent.x;
      tint = vec4(i%4==0 ? vec3(1.,.94,.7) : vec3(1.,.44,.15),a);
      shape = 2;
    }
  } else {
    float seed = fract((n+1.)*.618034 + params.x);
    bool shell = (i/stride)%3 == 0;
    angle = n*.23271 + seed*.26;
    reach = params.y * (.15+(1.25+seed*2.2)*(shell ? t*.55+expand*.45 : expand));
    turn = angle + (shell ? (seed-.5)*12.*t : 0.);
    extent = (1.5+3.*fract(seed*7.)) * (shell ? vec2(1.,.8) : vec2(1.65-t*.65,.6));
    tint = vec4(shell ? vec3(.13,.24,.31) : vec3(.26,.62,.65),pow(1.-t,shell ? 1.15 : 1.65));
    shape = shell ? 3 : 4;
  }
  uv = corners[gl_VertexID%6];
  vec2 pos = impact.xy + reach*vec2(cos(angle),sin(angle));
  pos += mat2(cos(turn),sin(turn),-sin(turn),cos(turn)) * (uv*extent);
  gl_Position = vec4(pos/view*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 uv;
flat in vec4 tint;
flat in int shape;
out vec4 color;
void main() {
  color = tint;
  if (shape == 0) {
    if (abs(uv.y) > min(1.-uv.x, 1.+uv.x*2.2)) discard;
    if (uv.y>0.) color.rgb = vec3(.29,.60,1.);
  } else if (shape != 2) {
    float r = shape == 4 ? length(uv) : abs(uv.x)*.65+abs(uv.y);
    if (r > 1.) discard;
    if (shape >= 3 && r > .72) color.rgb = vec3(.55,.82,.86);
  }
}`;

export function createBurstBatch(gl, compile) {
  const program = compile(vertex, fragment);
  if (!program) return;
  const combat = createCombatBatch(gl, compile);
  const view = gl.getUniformLocation(program, "view");
  const stride = gl.getUniformLocation(program, "stride");
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = gl.createBuffer();
  const data = new Float32Array(256 * 6);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  for (let i = 0; i < 2; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, i ? 2 : 4, gl.FLOAT, false, 24, i * 16);
    gl.vertexAttribDivisor(i, 1);
  }
  let used = 0;
  function add(x, y, age, kind, seed, radius) {
    if (used >= data.length) return false;
    data[used++] = x;
    data[used++] = y;
    data[used++] = age;
    data[used++] = kind;
    data[used++] = seed;
    data[used++] = radius;
    return true;
  }
  return {
    combat,
    reset() { used = 0; combat?.reset(); },
    ice: (x, y, age) => add(x, y, age, 0, 0, 0),
    explosion: (x, y, age, seed) => add(x, y, age, 1, seed % (2*Math.PI), 0),
    noctil: (x, y, age, seed, radius) => add(x, y, age, 2, seed % 1, radius),
    flush(ctx, width, height, step) {
      if (!used && !combat?.pending) return;
      gl.clear(gl.COLOR_BUFFER_BIT);
      combat?.draw(width, height);
      if (used) {
        gl.useProgram(program);
        gl.uniform2f(view, width, height);
        gl.uniform1i(stride, step);
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, used);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6 * Math.ceil(27/step), used/6);
      }
      ctx.drawImage(gl.canvas, 0, 0, width, height);
      used = 0;
    },
  };
}
