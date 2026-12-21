import { createShieldBatch } from "./shields-gl.js";
import { EXPLOSION_MS } from "./explosion-effect.js";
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
  if (kind >= 3) {
    float n = float(i);
    float t = impact.z;
    float age = t * ${EXPLOSION_MS}.;
    float angle = params.x + n*2.39996;
    float drift = (13.+n*3.2)*sqrt(t);
    float size = 12.+t*(19.+float(i%4)*3.);
    shape = 5;
    tint = vec4(.24,.21,.25,.46*sin(3.14159*pow(t,.65)));
    if (kind == 4) {
      shape = 6;
      float phase = (age-n*15.)/(260.+n*21.);
      if (i == 0) {
        drift = 0.;
        size = 48.+age*.08;
        tint.a = pow(max(0.,1.-age/160.),1.4);
      } else {
        angle = params.x-n*2.21;
        drift = (9.+n*5.)*pow(max(phase,0.),.7);
        size = 8.+phase*(18.+float(i%3)*4.);
        tint.a = phase < 0. ? 0. : .77*pow(max(0.,1.-phase),1.6);
      }
    }
    uv = corners[gl_VertexID%6];
    vec2 pos = impact.xy + drift*vec2(cos(angle),sin(angle)) + uv*size;
    gl_Position = tint.a <= .001 ? vec4(2.,2.,0.,1.) : vec4(pos/view*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
    return;
  }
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
  if (shape >= 5) {
    float r = length(uv);
    color.a *= 1.-smoothstep(.1,1.,r);
    if (shape == 6) color.rgb = mix(vec3(1.,.96,.83),vec3(.95,.22,.03),smoothstep(0.,.65,r));
  } else if (shape == 0) {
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
  let left, top, right, bottom;
  function cover(x, y, pad) {
    left = Math.min(left, x - pad);
    top = Math.min(top, y - pad);
    right = Math.max(right, x + pad);
    bottom = Math.max(bottom, y + pad);
  }
  const combat = createCombatBatch(gl, compile, cover);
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
  const shields = createShieldBatch(gl, compile, cover);
  const smokeCells = new Set();
  const smoke = new Float32Array(256 * 6), fire = new Float32Array(256 * 6);
  let smokeUsed = 0, fireUsed = 0;
  function cloud(target, offset, x, y, age, kind, angle) {
    target[offset++] = x;
    target[offset++] = y;
    target[offset++] = age;
    target[offset++] = kind;
    target[offset++] = angle;
    return offset + 1;
  }
  function drawGroup(source, length, count, step) {
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, source, 0, length);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6 * Math.ceil(count / step), length / 6);
  }
  let used = 0, scale = 1;
  function add(x, y, age, kind, seed, radius) {
    if (used >= data.length) return false;
    cover(x, y, kind === 0 ? 50 : kind === 1 ? 155 : radius * 3.6 + 12);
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
    shields,
    reset(resolution = 1) {
      left = top = Infinity;
      right = bottom = -Infinity;
      scale = resolution;
      used = 0;
      smokeCells.clear();
      smokeUsed = fireUsed = 0;
      shields?.reset();
      combat?.reset();
    },
    blast(x, y, age, seed) {
      if (used >= data.length) return false;
      const key = Math.floor(x / 36) * 65536 + Math.floor(y / 36);
      const angle = seed % (2*Math.PI);
      if (!smokeCells.has(key)) {
        smokeCells.add(key);
        smokeUsed = cloud(smoke, smokeUsed, x, y, age, 3, angle);
      }
      if (age * EXPLOSION_MS < 480) fireUsed = cloud(fire, fireUsed, x, y, age, 4, angle);
      return add(x, y, age, 1, angle, 0);
    },
    ice: (x, y, age) => add(x, y, age, 0, 0, 0),
    explosion: (x, y, age, seed) => add(x, y, age, 1, seed % (2*Math.PI), 0),
    noctil: (x, y, age, seed, radius) => add(x, y, age, 2, seed % 1, radius),
    flush(ctx, width, height, step) {
      if (!used && !combat?.pending && !shields?.pending) return;
      const w = Math.max(1, Math.round(gl.canvas.width * scale));
      const h = Math.max(1, Math.round(gl.canvas.height * scale));
      // Keep projection unchanged. Only clear and composite the touched
      // rectangle, with a one-texel gutter for filtered copies.
      const x0 = Math.max(0, Math.floor(left * w / width) - 1);
      const y0 = Math.max(0, Math.floor(top * h / height) - 1);
      const dx = Math.min(w, Math.ceil(right * w / width) + 1) - x0;
      const dy = Math.min(h, Math.ceil(bottom * h / height) + 1) - y0;
      if (dx <= 0 || dy <= 0) return this.reset();
      gl.viewport(0, 0, w, h);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(x0, h - y0 - dy, dx, dy);
      gl.clear(gl.COLOR_BUFFER_BIT);
      combat?.draw(width, height);
      if (used) {
        gl.useProgram(program);
        gl.uniform2f(view, width, height);
        gl.uniform1i(stride, step);
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);

        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        if (smokeUsed) drawGroup(smoke, smokeUsed, 9, step);
        if (fireUsed) {
          gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          drawGroup(fire, fireUsed, 7, step);
          gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        }
        drawGroup(data, used, 27, step);
      }
      if (shields?.pending) shields.draw(width, height);
      gl.disable(gl.SCISSOR_TEST);
      ctx.drawImage(gl.canvas, x0, gl.canvas.height - h + y0, dx, dy,
        x0 * width / w, y0 * height / h, dx * width / w, dy * height / h);
      gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
      this.reset();
    },
  };
}
