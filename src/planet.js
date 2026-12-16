import { textureBounds } from "./camera.js";
import { bindNoiseTexture } from "./noise-texture.js";
import surfaceUrl from "./planet-surface.webp";

export const ATMOSPHERE_SCALE = 1.12;

export const RING_SCALE = 2.18;
export const ringAxes = {
  "planet:nival:1": [-0.48, 0.88, 0.32],
  "planet:saffron:1": [0.34, 0.94, 0.46],
};

const vertexSource = `
  attribute vec2 position;
  uniform float extent;
  varying vec2 point;

  void main() {
    point = position * extent;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const fragmentSource = `
  precision highp float;
  varying vec2 point;
  uniform sampler2D surface;
  uniform sampler2D lattice;
  uniform float rotation;
  uniform vec2 sunDirection;

  uniform vec3 tint;
  uniform float weather;
  uniform float variation;
  uniform vec3 ringAxis;

  float ringDensity(float r) {
    float inner = smoothstep(1.19, 1.47, r) * (1.0 - smoothstep(1.78, 1.81, r));
    float outer = smoothstep(1.85, 1.87, r) * (1.0 - smoothstep(2.04, 2.09, r));
    float stripes = 0.83 + 0.08 * sin(83.0*r) + 0.05 * sin(217.0*r) + 0.04 * sin(412.0*r);
    return stripes * (inner * (0.42 + 0.54 * smoothstep(1.41, 1.48, r)) + outer * 0.63)
      + 0.34 * (1.0 - smoothstep(0.003, 0.012, abs(r - 2.13)));
  }

  // Sample on the sphere so the cloud field wraps without a longitude seam.
  vec3 sphere(float angle, float lat) {
    return vec3(cos(angle) * cos(lat), sin(lat), sin(angle) * cos(lat));
  }

  float terrain(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = i.xy + f.xy + i.z * vec2(37.0, 17.0);
    vec2 layers = texture2D(lattice, (uv + 0.5) / 256.0).rg;
    return mix(layers.x, layers.y, f.z);
  }

  #ifdef DESERT
  float rockRelief(vec3 p) {
    float ridge = 1.0 - abs(terrain(p * 18.0) * 2.0 - 1.0);
    return terrain(p * 8.0) * 0.6 + ridge * ridge * 0.25 + terrain(p * 42.0) * 0.15;
  }

  vec3 desertSurface(float longitude, float latitude, vec3 lightAlongSurface) {
    float heading = longitude - rotation * 6.2831853;
    vec3 p = vec3(cos(heading) * cos(latitude), sin(latitude), sin(heading) * cos(latitude));
    vec3 warp = vec3(terrain(p * 3.1 + 4.0), terrain(p * 3.1 + 17.0), terrain(p * 3.1 - 12.0));
    vec3 q = p + (warp - 0.5) * 0.24;
    float basins = terrain(q * 3.5) * 0.68 + terrain(q * 8.7 + 9.0) * 0.32;
    float relief = rockRelief(q);
    float mineral = terrain(q * 25.0 + 5.0);
    float grit = terrain(q * 112.0) - 0.5;
    float sandCover = smoothstep(0.30, 0.69, basins - (relief - 0.5) * 0.22);
    vec3 rock = mix(vec3(0.29, 0.19, 0.15), vec3(0.57, 0.35, 0.24), mineral);
    vec3 sand = mix(vec3(0.60, 0.38, 0.23), vec3(0.85, 0.69, 0.49), terrain(q * 13.0));
    float erosion = rockRelief(q + lightAlongSurface * 0.019) - relief;
    vec3 dunePoint = q * vec3(31.0, 70.0, 36.0) + warp * 4.0;
    float ripples = 1.0 - abs(terrain(dunePoint) * 2.0 - 1.0);
    return mix(rock * (1.0 + erosion * 1.35), sand * (0.94 + 0.1 * ripples), sandCover) *
      (1.0 + 0.14 * grit);
  }
  #endif

  void main() {
    float distanceFromCenter = length(point);
    #ifdef DESERT
    vec3 haze = vec3(1., .64, .37);
    #else
    vec3 haze = variation == 0.0 ? vec3(.38, .68, 1.) : normalize(tint) * 1.36;
    #endif
    vec3 sunlight = normalize(vec3(sunDirection, 0.42));
    bool ringed = ringAxis.z > 0.0;
    vec3 axis = normalize(ringed ? ringAxis : vec3(-0.23 + 0.48 * sin(variation), 0.94, 0.25));
    vec4 ring = vec4(0.0);
    if (ringed) {
      // Intersect the camera ray with the planet's equatorial plane.
      vec3 hit = vec3(point, -dot(point, axis.xy) / axis.z);
      float r = length(hit);
      if (r >= 1.19 && r <= 2.15 && (distanceFromCenter > 1.0 || hit.z > 0.0)) {
        float along = dot(hit, sunlight);
        float shadow = along < 0.0 ? smoothstep(0.94, 1.05, length(hit - along * sunlight)) : 1.0;
        vec3 dust = tint.b > tint.r ? vec3(0.71, 0.85, 1.0) : vec3(1.0, 0.79, 0.54);
        ring = vec4(mix(dust, vec3(1.0), 0.26 + 0.17*sin(47.0*r)) * (0.21 + 0.79*shadow), ringDensity(r));
      }
    }
    if (distanceFromCenter > 1.0) {
      if (distanceFromCenter >= ${ATMOSPHERE_SCALE}) {
        gl_FragColor = ring;
        return;
      }
      float height = distanceFromCenter - 1.0;
      float daylight = max(0., dot(normalize(point), sunDirection));
      float scatter = .10 + .52 * daylight;
      float alpha = scatter * (.68 * exp(-95. * height) + .32 * exp(-26. * height));
      alpha *= 1. - smoothstep(.074, .12, height);
      float glow = alpha * (1.0 - ring.a);
      gl_FragColor = vec4((haze * glow + ring.rgb * ring.a) / max(glow + ring.a, 0.0001), glow + ring.a);
      return;
    }

    vec3 normal = vec3(point, sqrt(max(0.0, 1.0 - dot(point, point))));

    float latitude = asin(clamp(dot(normal, axis), -1.0, 1.0));
    vec3 east = normalize(cross(axis, vec3(0.0, 0.0, 1.0)));
    vec3 forward = cross(east, axis);
    float longitude = atan(dot(normal, east), dot(normal, forward));

    float light = dot(normal, sunlight);
    #ifdef DESERT
    float spunLongitude = longitude - rotation * 6.2831853;
    vec3 localEast = vec3(-sin(spunLongitude), 0.0, cos(spunLongitude));
    vec3 localNorth = vec3(-cos(spunLongitude) * sin(latitude), cos(latitude), -sin(spunLongitude) * sin(latitude));
    vec3 surfaceEast = east * cos(longitude) - forward * sin(longitude);
    vec3 surfaceNorth = axis * cos(latitude) -
      (east * sin(longitude) + forward * cos(longitude)) * sin(latitude);
    vec3 lightAlongSurface = localEast * dot(sunlight, surfaceEast) + localNorth * dot(sunlight, surfaceNorth);
    vec3 albedo = desertSurface(longitude, latitude, lightAlongSurface);
    #else
    vec2 uv = vec2(longitude / 6.2831853 + 0.5 - rotation, 0.5 - latitude / 3.1415927);
    vec3 albedo;
    if (variation == 0.0) {
      albedo = texture2D(surface, uv).rgb;
    } else {
      vec3 p = sphere(longitude - rotation * 6.2831853, latitude) + variation;
      float warp = terrain(p * 3.2) + 0.28 * terrain(p * 9.5);
      float bands = sin(latitude * (19.0 + variation) + warp * 8.0);
      float ridges = terrain(p * 15.0 + warp * 2.0);
      float mineral = terrain(p * 44.0 + ridges);
      float height = warp * 0.48 + ridges * 0.36 + mineral * 0.16;
      float pattern = smoothstep(0.35, 0.79, height + bands * 0.08);
      albedo = tint * (0.36 + 0.78 * pattern + 0.18 * (mineral - 0.5));
      float polar = smoothstep(0.82, 1.44, abs(latitude) + 0.38 * (warp - 0.5));
      albedo = mix(albedo, vec3(0.85, 0.94, 1.), polar * step(tint.r, tint.b) * 0.78);
    }
    #endif
    vec3 wind = sphere(longitude - weather * 6.2831853, latitude);
    wind.y *= 2.3;
    wind += variation;
    float eddy = terrain(wind * 3.5);
    float veil = 0.52 * eddy + 0.32 * terrain(wind * 8.0 + eddy * 2.7)
               + 0.16 * terrain(wind * 24.0 + eddy * 5.0);
    float clouds = smoothstep(0.52, 0.76, veil);
    #ifdef DESERT
    albedo = mix(albedo, haze, clouds * 0.23);
    #else
    albedo = mix(albedo, mix(haze, vec3(1.), 0.78), clouds * 0.65);
    #endif
    vec3 color = albedo * (0.29 + 0.92 * smoothstep(-0.35, 0.9, light));
    float atmosphere = pow(1.0 - normal.z, 3.5) * (0.12 + 0.6 * max(light, 0.0));
    float incidence = dot(axis, sunlight);
    if (ringed && light > 0.0 && abs(incidence) > 0.01) {
      float t = -dot(normal, axis) / incidence;
      if (t > 0.0) color *= 1.0 - 0.52 * ringDensity(length(normal + t * sunlight));
    }
    color += haze * atmosphere;
    color = mix(color, ring.rgb, ring.a);
    gl_FragColor = vec4(color, 1.0 - .38 * smoothstep(0.992, 1.0, distanceFromCenter));
  }
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

export async function createPlanetRenderer({ desert = false } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 384;
  const gl = canvas.getContext("webgl", { premultipliedAlpha: false, depth: false, antialias: false });
  if (!gl) return null;

  const program = gl.createProgram();
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, desert ? "#define DESERT\n" + fragmentSource : fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("Planet shader:", gl.getProgramInfoLog(program), gl.getShaderInfoLog(fragment));
    return null;
  }
  gl.useProgram(program);
  bindNoiseTexture(gl, program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  if (!desert) {
    const image = new Image();
    image.src = surfaceUrl;
    await image.decode();
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  const extent = gl.getUniformLocation(program, "extent");
  const ringAxis = gl.getUniformLocation(program, "ringAxis");
  const noRings = [0, 0, 0];
  const rotation = gl.getUniformLocation(program, "rotation");
  const sunDirection = gl.getUniformLocation(program, "sunDirection");
  const tint = gl.getUniformLocation(program, "tint");
  const variation = gl.getUniformLocation(program, "variation");
  const weather = gl.getUniformLocation(program, "weather");
  const frames = new Map();
  // All remote planets share this GL context, but retain independent snapshots.
  return (time, lightX, lightY, lowDetail = false, pixels = 384, planet = null, view) => {
    if (gl.isContextLost()) return null;
    // Size the texture to the apparent diameter, including portal previews.
    const maxSize = planet?.rings ? (lowDetail ? 384 : 768) : (lowDetail ? 256 : 640);
    const size = Math.min(maxSize, Math.max(96, Math.ceil(pixels / 64) * 64));
    if (!frames.has(planet)) {
      const image = document.createElement("canvas");
      frames.set(planet, { paint: image.getContext("2d"), last: -Infinity });
    }
    const frame = frames.get(planet);
    const cached = frame.paint.canvas;
    if (cached.width !== size || cached.height !== size) {
      cached.width = cached.height = size;
      frame.last = -Infinity;
    }
    // The surface moves slowly. Keep orbital translation at display rate.
    const interval = lowDetail ? 125 : size <= 320 ? 83 : 55;
    if (time - frame.last < interval - 1) {
      const needed = textureBounds(size, view);
      const crop = frame.crop;
      if (needed.left >= crop.left && needed.top >= crop.top &&
          needed.right <= crop.right && needed.bottom <= crop.bottom) return cached;
    }
    if (canvas.width !== size) {
      canvas.width = canvas.height = size;
      gl.viewport(0, 0, size, size);
    }
    // A negative period reverses the direction of both surface and wind.
    const period = planet?.period ?? (desert ? -117000 : 90000);
    const turns = time / period;
    gl.uniform1f(extent, planet?.rings ? RING_SCALE : ATMOSPHERE_SCALE);
    gl.uniform3fv(ringAxis, planet?.rings ?? noRings);
    gl.uniform1f(rotation, turns % 1);
    gl.uniform1f(weather, (turns * 1.38) % 1);
    gl.uniform1f(variation, planet ? 1 + (planet.seed >>> 0) % 137 / 10 : 0);
    if (planet) gl.uniform3fv(tint, planet.tint);
    gl.uniform2f(sunDirection, lightX, lightY);
    // Skip fragment shading outside the camera. GL's scissor starts at the bottom.
    const crop = frame.crop = textureBounds(size, view, Math.ceil(size * .08));
    const clipped = crop.left || crop.top || crop.right < size || crop.bottom < size;
    if (clipped) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(crop.left, size - crop.bottom, crop.right - crop.left, crop.bottom - crop.top);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (clipped) gl.disable(gl.SCISSOR_TEST);
    frame.paint.globalCompositeOperation = "copy";
    frame.paint.drawImage(canvas, 0, 0);
    frame.last = time;
    return cached;
  };
}
