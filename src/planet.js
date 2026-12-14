import surfaceUrl from "./planet-surface.webp";

const PLANET_FRAME_MS = 1000 / 24;
export const ATMOSPHERE_SCALE = 1.12;

const vertexSource = `
  attribute vec2 position;
  varying vec2 point;

  void main() {
    point = position * ${ATMOSPHERE_SCALE};
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const fragmentSource = `
  precision highp float;
  varying vec2 point;
  uniform sampler2D surface;
  uniform float rotation;
  uniform vec2 sunDirection;

  #ifdef DESERT
  float terrain(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n = dot(i, vec3(1.0, 43.0, 113.0));
    vec4 a = fract(sin(n + vec4(0.0, 1.0, 43.0, 44.0)) * 43758.5453);
    vec4 b = fract(sin(n + vec4(113.0, 114.0, 156.0, 157.0)) * 43758.5453);
    vec4 layers = mix(a, b, f.z);
    return mix(mix(layers.x, layers.y, f.x), mix(layers.z, layers.w, f.x), f.y);
  }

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
    vec3 haze = vec3(.38, .68, 1.);
    #endif
    if (distanceFromCenter > 1.0) {
      float height = distanceFromCenter - 1.0;
      float daylight = max(0., dot(normalize(point), sunDirection));
      float scatter = .10 + .52 * daylight;
      float alpha = scatter * (.68 * exp(-95. * height) + .32 * exp(-26. * height));
      gl_FragColor = vec4(haze, alpha * (1. - smoothstep(.074, .12, height)));
      return;
    }

    vec3 normal = vec3(point, sqrt(max(0.0, 1.0 - dot(point, point))));
    vec3 axis = vec3(-0.23, 0.94, 0.25);
    float latitude = asin(clamp(dot(normal, axis), -1.0, 1.0));
    vec3 east = normalize(cross(axis, vec3(0.0, 0.0, 1.0)));
    vec3 forward = cross(east, axis);
    float longitude = atan(dot(normal, east), dot(normal, forward));
    vec3 sunlight = normalize(vec3(sunDirection, 0.42));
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
    vec3 albedo = texture2D(surface, uv).rgb;
    #endif
    vec3 color = albedo * (0.29 + 0.92 * smoothstep(-0.35, 0.9, light));
    float atmosphere = pow(1.0 - normal.z, 3.5) * (0.12 + 0.6 * max(light, 0.0));
    color += haze * atmosphere;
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
  const gl = canvas.getContext("webgl", { premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) return null;

  const program = gl.createProgram();
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, desert ? "#define DESERT\n" + fragmentSource : fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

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

  const rotation = gl.getUniformLocation(program, "rotation");
  const sunDirection = gl.getUniformLocation(program, "sunDirection");
  const cached = document.createElement("canvas");
  cached.width = canvas.width;
  cached.height = canvas.height;
  const paint = cached.getContext("2d");
  let lastFrame = -Infinity;
  return (time, lightX, lightY, lowDetail = false, pixels = 384) => {
    if (gl.isContextLost()) return null;
    const size = lowDetail || pixels <= 384 ? 384 : pixels <= 640 ? 640 : 896;
    if (canvas.width !== size) {
      canvas.width = canvas.height = cached.width = cached.height = size;
      gl.viewport(0, 0, size, size);
      lastFrame = -Infinity;
    }
    if (time - lastFrame >= PLANET_FRAME_MS * (lowDetail ? 2 : 1) - 1) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(rotation, (time % 90_000) / 90_000);
      gl.uniform2f(sunDirection, lightX, lightY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      paint.clearRect(0, 0, cached.width, cached.height);
      paint.drawImage(canvas, 0, 0);
      lastFrame = time;
    }
    return cached;
  };
}
