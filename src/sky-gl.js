import { createRemnantPass } from "./remnant-gl.js";
import { createNebula, screenVertex } from "./nebula-gl.js";

const skyFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D landmarks, clouds;
uniform vec2 landmarkScale;
uniform float strength;
uniform sampler2D gas, knots;
uniform vec4 disk;
uniform vec4 turns;
uniform float diskPulse;
vec2 rotateBack(vec2 p, vec2 axis) {
  return vec2(dot(p,axis), dot(p,vec2(-axis.y,axis.x)));
}
out vec4 color;
void main() {
  vec3 light = texture(landmarks, vec2(uv.x, 1.-uv.y) * landmarkScale).rgb;
  if (strength > 0.) light += strength * texture(clouds, uv).rgb;
  if (disk.z > 0.) {
    vec2 p = rotateBack((vec2(uv.x,1.-uv.y)-disk.xy)*disk.zw,vec2(.908966,-.416871));
    p.y /= .55;
    float r = length(p);
    if (r < 1.) {
      light += .76 * texture(gas,.5+.5*rotateBack(p,turns.xy)).rgb;
      light += .65 * texture(knots,.5+.5*rotateBack(p,turns.zw)).rgb;
      float d = r * 2.56;
      vec3 core = mix(vec3(1.,.98,.855),vec3(.75,.6,.44),min(1.,d/.14));
      core = mix(core,vec3(.29,.135,.173),clamp((d-.14)/.36,0.,1.));
      light += core * clamp(2.-2.*d,0.,1.) * diskPulse;
    }
  }
  color = vec4(light, 1.);
}`;

// Repeat the same seeds as the map. Rasterize only small quads around stars
// rather than sampling three large transparent textures at every pixel.
const starVertex = `#version 300 es
layout(location=0) in vec4 seed;
uniform vec2 view, origin;
uniform int columns, layer;
uniform float tile, density, opacity;
out vec2 delta;
flat out vec4 tint;
flat out float radius, glow, flare;
const vec3 colors[4] = vec3[4](vec3(208,224,255),vec3(160,193,255),vec3(255,226,191),vec3(237,240,255));
const vec2 corners[6] = vec2[6](vec2(-1,-1),vec2(1,-1),vec2(-1,1),vec2(-1,1),vec2(1,-1),vec2(1,1));
void main() {
  int cell = gl_VertexID / 6;
  vec2 center = origin + seed.xy + tile*vec2(cell%columns,cell/columns);
  radius = seed.z;
  glow = radius * (layer==0 ? 0. : layer==1 ? 3. : 6.);
  flare = layer==2 && gl_InstanceID%7==0 ? 1. : 0.;
  tint = vec4(colors[int(seed.w)]/255., fract(seed.w)*opacity);
  delta = corners[gl_VertexID%6] * (max(radius, glow) + .6/density);
  gl_Position = vec4((center+delta)/view*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`;

const starFragment = `#version 300 es
precision highp float;
in vec2 delta;
flat in vec4 tint;
flat in float radius, glow, flare;
uniform float density;
out vec4 color;
void main() {
  float d = length(delta);
  float coverage = clamp((radius-d)*density+.5,0.,1.);
  if (glow > 0.) {
    float t = d/glow;
    coverage += max(0.,max(.6-1.54*t,.27*(1.-t)));
    if (flare > 0.) {
      vec2 p = abs(delta);
      coverage += .31 * clamp((.35-min(p.x,p.y))*density+.5,0.,1.) *
          (1.-smoothstep(3.,4.2,d/radius));
    }
  }
  float a = min(1.,coverage*tint.a);
  color = vec4(tint.rgb*a,a);
}`;

export function createSkyPass(gl, compile, instances) {
  const sky = compile(screenVertex, skyFragment);
  const stars = compile(starVertex, starFragment);
  const remnant = createRemnantPass(gl, compile);
  if (!sky || !stars || !remnant) return;
  // Unit 1 stays reserved for the nebula's noise lattice.
  const nebula = createNebula(gl);
  const disk = gl.getUniformLocation(sky, "disk");
  const turns = gl.getUniformLocation(sky, "turns");
  const pulse = gl.getUniformLocation(sky, "diskPulse");
  let uploaded = false;
  const landmarkScale = gl.getUniformLocation(sky, "landmarkScale");
  const strength = gl.getUniformLocation(sky, "strength");
  gl.useProgram(sky);
  gl.uniform1i(gl.getUniformLocation(sky, "landmarks"), 0);
  gl.uniform1i(gl.getUniformLocation(sky, "clouds"), 2);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const uniforms = Object.fromEntries(["view","origin","columns","layer","tile","density","opacity"]
    .map(key => [key, gl.getUniformLocation(stars, key)]));
  const buffers = new WeakMap();
  let lastImage, lastVersion, textureWidth, textureHeight;
  return (background, w, h, x, y) => {
    const { image, version, field, layers, count, opacity } = background;
    if (image) {
      const clouds = field && nebula?.(...field);
      gl.bindVertexArray(null);
      gl.useProgram(sky);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      if (image !== lastImage || version !== lastVersion) {
        if (textureWidth !== image.width || textureHeight !== image.height) {
          textureWidth = image.width;
          textureHeight = image.height;
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        } else {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
        }
        lastImage = image;
        lastVersion = version;
      }
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, clouds || texture);
      gl.activeTexture(gl.TEXTURE0);
      const spiral = background.spiral;
      if (spiral?.disks) {
        if (!uploaded) {
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
          for (const [name, unit] of [["gas", 3], ["knots", 4]]) {
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, spiral.disks[name]);
            gl.uniform1i(gl.getUniformLocation(sky, name), unit);
          }
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          gl.activeTexture(gl.TEXTURE0);
          uploaded = true;
        }
        const t = background.time, a = t * .095, b = a + .14 * Math.sin(t * .42);
        gl.uniform4f(disk, spiral.x / w, spiral.y / h, w / spiral.radius, h / spiral.radius);
        gl.uniform4f(turns, Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b));
        gl.uniform1f(pulse, .93 + .07 * Math.sin(t * .9));
      } else gl.uniform4f(disk, 0, 0, 0, 0);
      gl.uniform2f(landmarkScale, background.uScale ?? 1, background.vScale ?? 1);
      gl.uniform1f(strength, clouds ? (field[5] === 3 ? .95 : .86) : 0);
      gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (background.remnant) remnant(field, background.time);
    }
    if (!layers) return;
    gl.useProgram(stars);
    gl.uniform2f(uniforms.view, w, h);
    gl.uniform1f(uniforms.density, gl.canvas.width / w);
    gl.uniform1f(uniforms.opacity, opacity);
    for (let i = 0; i < count; i++) {
      const { seeds, size, speed } = layers[i];
      if (!buffers.has(seeds)) buffers.set(seeds, instances(seeds));
      const left = ((w / 2 - x * speed) % size + size) % size - size;
      const top = ((h / 2 - y * speed) % size + size) % size - size;
      const columns = Math.ceil((w - left) / size);
      const rows = Math.ceil((h - top) / size);
      gl.uniform2f(uniforms.origin, left, top);
      gl.uniform1i(uniforms.columns, columns);
      gl.uniform1i(uniforms.layer, i);
      gl.uniform1f(uniforms.tile, size);
      gl.bindVertexArray(buffers.get(seeds));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, columns * rows * 6, seeds.length / 4);
    }
  };
}
