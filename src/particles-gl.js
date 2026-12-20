import { createSkyPass } from "./sky-gl.js";
import { createBurstBatch } from "./bursts-gl.js";

// The instance data never changes. Only camera, velocity, time and palette
// cross the JS/GL boundary each frame. Quads cover the visible trail + halo.
const vertex = `#version 300 es
layout(location=0) in vec4 seed;
uniform vec2 view, camera, velocity;
uniform float time, density;
uniform vec3 accent, spiral, jump;
uniform bool galaxy, pirate;
out vec2 local;
flat out vec4 body;
flat out vec3 light;
flat out vec2 tail;
flat out float radius, size, rock;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  float z = seed.z;
  float phase = seed.w;
  vec2 center;
  tail = vec2(0.);
  rock = 0.;
  radius = 0.;
  light = vec3(0.);
  if (jump.z >= 0.) {
    float d = fract(seed.x + jump.z*1.35);
    float distance = length(view)*(.025+.66*d*d*d);
    vec2 dir = vec2(cos(phase),sin(phase));
    vec2 p = jump.xy + distance*mix(.64,1.,corner.x)*dir;
    float width = .45 + z*d*2.;
    p += (corner.y-.5)*max(width,1./density)*vec2(-dir.y,dir.x);
    body = vec4(.588,.867,1.,min(1.,width*density));
    local = vec2(0.);
    size = 2./density;
    gl_Position = vec4(p/view*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
    return;
  }
  if (galaxy) {
    float r = seed.x;
    float theta = seed.y + time * (.055 + .28 * (1.-r)*(1.-r));
    vec2 p = 312. * r * vec2(cos(theta), sin(theta)*.55);
    float k = spiral.z / 384.;
    center = spiral.xy + mat2(.90897,-.41687,.41687,.90897) * p * k;
    size = 1.7 * k;
    float a = (.59 + .38*sin(float(gl_InstanceID)+time*1.3)) * (1.-r*r*r);
    body = vec4(gl_InstanceID % 4 == 0 ? vec3(1.,.737,.973) : vec3(.871,.918,1.), a);
  } else {
    bool dust = gl_InstanceID % 3 != 0;
    float depth = dust ? .35 + z*.58 : .09;
    vec2 drift = dust ? time * vec2(z*10.-4.,3.) : vec2(0.);
    center = mod(seed.xy * view - camera * depth + drift, view+40.) - 20.;
    size = .6 + z;
    float a = .5 + .44 * sin(phase + time * (.45 + z));
    body = dust ? vec4(accent,.11 + .26*z) : vec4(1.,1.,1.,a);
    if (!dust) {
      radius = 2. + z*4.;
      light = gl_InstanceID % 2 == 1 ? accent : vec3(.796,.918,1.);
    }
    float speed = length(velocity);
    if (speed > 45.) tail = velocity * (min(24.,speed*.038)*depth/speed);
    if (dust && gl_InstanceID % 23 == 1) rock = pirate ? 9. : 3.;
  }
  float reach = max(max(radius,rock*1.3), size) + 1./density;
  local = mix(min(tail,vec2(0.))-reach, max(tail,vec2(0.))+reach, corner);
  gl_Position = vec4((center + local) / view * vec2(2.,-2.) + vec2(-1.,1.), 0., 1.);
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 local;
flat in vec4 body;
flat in vec3 light;
flat in vec2 tail;
flat in float radius, size, rock;
uniform float density, trailAlpha;
out vec4 color;
void main() {
  float d = length(local);
  float coverage = clamp((size*.55 - d)*density+.5,0.,1.);
  vec3 rgb = body.rgb * body.a * coverage;
  if (radius > 0.) {
    float f = max(0., 1.-d/radius);
    rgb += light * body.a * .8 * f*f*f;
  }
  if (rock > 0.) {
    vec2 p = local / vec2(rock,1.);
    rgb += vec3(.55,.56,.65) * body.a * (1.-smoothstep(.7,1.2,length(p)));
  }
  float span = dot(tail,tail);
  if (span > 0.) {
    float t = clamp(dot(local,tail)/span,0.,1.);
    float edge = length(local-t*tail);
    rgb += body.rgb * trailAlpha * (1.-t) * clamp((size*.5-edge)*density+.5,0.,1.);
  }
  color = vec4(rgb,1.);
}`;

function hardwareContext() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: true, depth: false, antialias: false, failIfMajorPerformanceCaveat: true });
  if (!gl) return;
  // A software driver would read back a full-screen GL surface every frame.
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  if (info && /swiftshader|llvmpipe|softpipe/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return;
  }
  return gl;
}

export function createParticleRenderer(points, spiralPoints, gl = hardwareContext()) {
  if (!gl) return;
  const canvas = gl.canvas;
  let program, uniforms, field, spiral, bursts, sky;
  function instances(data) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 1);
    return vao;
  }
  function compile(vertex, fragment) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn("Particles", gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return;
    }
    return program;
  }
  function init() {
    uniforms = null;
    bursts = sky = null;
    program = compile(vertex, fragment);
    if (!program) return;
    gl.useProgram(program);
    uniforms = Object.fromEntries(["view","camera","velocity","time","density","accent","pirate","spiral","galaxy","trailAlpha","jump"]
      .map(name => [name, gl.getUniformLocation(program, name)]));
    field = instances(points.flatMap(({ u, v, depth, phase }) => [u, v, depth, phase]));
    spiral = instances(spiralPoints.flatMap(({ r, angle }) => [r, angle, 0, 0]));
    gl.enable(gl.BLEND);
    bursts = createBurstBatch(gl, compile);
    sky = createSkyPass(gl, compile, instances);
  }
  function resize(ctx) {
    const width = ctx.canvas.width, height = ctx.canvas.height;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
  }
  function beginField(ctx, w, h, x, y, jump = -1, background, cameraX, cameraY) {
    resize(ctx);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (background) sky(background, w, h, cameraX, cameraY);
    gl.useProgram(program);
    gl.uniform2f(uniforms.view, w, h);
    gl.uniform1f(uniforms.density, canvas.width / w);
    gl.uniform3f(uniforms.jump, x, y, jump);
    gl.bindVertexArray(field);
  }
  init();
  canvas.addEventListener("webglcontextlost", event => event.preventDefault());
  canvas.addEventListener("webglcontextrestored", init);
  return {
    get ready() { return Boolean(uniforms) && !gl.isContextLost(); },
    get hasSky() { return this.ready && Boolean(sky); },
    drawStars(ctx, w, h, x, y, background) {
      resize(ctx);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.blendFunc(gl.ONE, gl.ONE);
      sky(background, w, h, x, y);
      ctx.drawImage(canvas, 0, 0, w, h);
    },
    beginBursts(ctx, scale) {
      if (!this.ready || !bursts) return;
      resize(ctx);
      bursts.reset(scale);
      return bursts;
    },
    drawTunnel(ctx, x, y, w, h, progress) {
      if (!this.ready) return false;
      beginField(ctx, w, h, x, y, progress);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, points.length);
      ctx.drawImage(canvas, 0, 0, w, h);
      return true;
    },
    draw(ctx, w, h, x, y, vx, vy, t, accent, pirate, count, galaxy, background) {
      beginField(ctx, w, h, 0, 0, -1, background, x, y);
      gl.uniform2f(uniforms.camera, x, y);
      gl.uniform2f(uniforms.velocity, vx, vy);
      gl.uniform1f(uniforms.time, t);
      gl.uniform3fv(uniforms.accent, accent);
      gl.uniform1i(uniforms.pirate, pirate);
      gl.uniform1f(uniforms.trailAlpha, Math.max(0, Math.min(.38, (Math.hypot(vx, vy)-45)/690)));
      gl.uniform1i(uniforms.galaxy, false);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      if (galaxy) {
        gl.uniform1i(uniforms.galaxy, true);
        gl.uniform3f(uniforms.spiral, galaxy.x, galaxy.y, galaxy.radius);
        gl.bindVertexArray(spiral);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, galaxy.count);
      }
      ctx.drawImage(canvas, 0, 0, w, h);
    },
  };
}
