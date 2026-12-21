import {
  AdditiveBlending, DynamicDrawUsage, InstancedInterleavedBuffer, InstancedBufferGeometry, InterleavedBufferAttribute,
  Mesh, PlaneGeometry, ShaderMaterial, Vector4,
} from "three";

// Render into the ship buffer after opaque hulls and before translucent jets.
// Far-plane depth lets the hulls occlude wakes without another canvas copy.
export function createEngineWakes(scene) {
  const capacity = 4096;
  const geometry = new InstancedBufferGeometry();
  const quad = new PlaneGeometry(2, 2);
  geometry.setIndex(quad.index);
  geometry.setAttribute("position", quad.attributes.position);
  const data = new Float32Array(capacity * 8);
  const stream = new InstancedInterleavedBuffer(data, 8).setUsage(DynamicDrawUsage);
  geometry.setAttribute("ends", new InterleavedBufferAttribute(stream, 4, 0));
  geometry.setAttribute("shade", new InterleavedBufferAttribute(stream, 4, 4));
  geometry.instanceCount = 0;
  const viewport = new Vector4();
  const mesh = new Mesh(geometry, new ShaderMaterial({
    uniforms: { viewport: { value: viewport } },
    transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
    vertexShader: `
      attribute vec4 ends;
      attribute vec4 shade;
      uniform vec4 viewport;
      varying vec2 uvLine;
      flat varying float span;
      flat varying vec4 tint;
      void main() {
        vec2 delta = ends.zw - ends.xy;
        span = length(delta);
        vec2 axis = delta / max(.0001, span);
        float radius = 4.5 * shade.a + 1.;
        uvLine = vec2((position.x + 1.) * .5 * span, 0.) + position.xy * radius;
        vec2 point = ends.xy + axis * uvLine.x + vec2(axis.y, -axis.x) * uvLine.y;
        vec2 ndc = (point - viewport.xy) / viewport.zw * vec2(2., -2.) + vec2(-1., 1.);
        gl_Position = vec4(ndc, .99999, 1.);
        tint = shade;
      }`,
    fragmentShader: `
      varying vec2 uvLine;
      flat varying float span;
      flat varying vec4 tint;
      void main() {
        float d = length(uvLine - vec2(clamp(uvLine.x, 0., span), 0.));
        float power = tint.a;
        float aa = clamp(fwidth(d), .5, 2.) * .5;
        vec2 radius = vec2(4.5, 1.5) * power;
        vec2 coverage = 1. - smoothstep(radius - aa, radius + aa, vec2(d));
        float opacity = dot(coverage, vec2(.13, .58 * power)) * power;
        gl_FragColor = vec4(tint.rgb, opacity);
      }`,
  }));
  mesh.visible = mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  scene.add(mesh);
  const palette = new Map();
  let count = 0;
  const batch = {
    prewarm: compile => compile(mesh),
    reset() {
      count = 0;
      batch.left = batch.top = Infinity;
      batch.right = batch.bottom = -Infinity;
      return batch;
    },
    add(x, y, endX, endY, hex, power) {
      if (x === endX && y === endY) return true;
      if (count >= capacity) return false;
      let color = palette.get(hex);
      if (!color) {
        const rgb = parseInt(hex.slice(1), 16);
        color = [(rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255];
        palette.set(hex, color);
      }
      const offset = count++ * 8;
      data[offset] = x;
      data[offset+1] = y;
      data[offset+2] = endX;
      data[offset+3] = endY;
      data[offset+4] = color[0];
      data[offset+5] = color[1];
      data[offset+6] = color[2];
      data[offset+7] = power;
      batch.left = Math.min(batch.left, x - 6, endX - 6);
      batch.top = Math.min(batch.top, y - 6, endY - 6);
      batch.right = Math.max(batch.right, x + 6, endX + 6);
      batch.bottom = Math.max(batch.bottom, y + 6, endY + 6);
      return true;
    },
    commit(left, top, width, height) {
      const previous = geometry.instanceCount;
      geometry.instanceCount = count;
      mesh.visible = count > 0;
      if (!count) return previous > 0;
      viewport.set(left, top, width, height);
      stream.clearUpdateRanges();
      stream.addUpdateRange(0, count * 8);
      stream.needsUpdate = true;
      count = 0;
      return true;
    },
  };
  return batch.reset();
}
