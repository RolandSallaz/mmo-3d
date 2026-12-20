import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Matrix3, Mesh, MeshLambertMaterial, Vector3,
} from "three";
import { SHIP_HULL_Y } from "../shared/ship-geometry.js";

// Flight hulls are rigid. Cache local transforms only: Three still propagates
// the parent's movement, banking and turret yaw through the world matrices.
export function freezeLocal(part) {
  if (part.matrixAutoUpdate) part.updateMatrix();
  part.matrixAutoUpdate = false;
}

function hullCopy(source) {
  const model = source.clone();
  model.position.y = SHIP_HULL_Y;
  model.updateMatrix();
  model.traverse(freezeLocal);
  return model;
}

export function createHullPool() {
  const pools = new WeakMap();
  function pool(source) {
    let value = pools.get(source);
    if (!value) {
      value = { spare: [], active: 0 };
      pools.set(source, value);
    }
    return value;
  }
  return {
    reserve(source, count) {
      const { spare, active } = pool(source);
      while (active + spare.length < Math.min(32, count)) spare.push(hullCopy(source));
    },
    take(source) {
      const entry = pool(source);
      entry.active++;
      return entry.spare.pop() ?? hullCopy(source);
    },
    release(source, model) {
      const entry = pool(source);
      entry.active--;
      if (entry.spare.length < 32) entry.spare.push(model);
    },
  };
}

// Bake the distant LOD once per template, never per ship. Read only the tiny
// diffuse maps, retaining the paint and lamp colors without texture sampling
// in the flight shader. Close-up hulls keep their original glass and PBR maps.
export function createCompactHulls() {
  const cache = new WeakMap();
  const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  const paint = new Color();
  let sampler;
  function tint(surface) {
    const color = surface.color.clone();
    if (surface.map?.image) {
      if (!sampler) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        sampler = canvas.getContext("2d", { willReadFrequently: true });
        sampler.imageSmoothingQuality = "high";
      }
      sampler.drawImage(surface.map.image, 0, 0, 1, 1);
      const [r, g, b] = sampler.getImageData(0, 0, 1, 1).data;
      color.multiply(paint.setHex((r << 16) | (g << 8) | b));
    }
    if (surface.emissive) color.add(paint.copy(surface.emissive).multiplyScalar(surface.emissiveIntensity));
    return color;
  }
  return source => {
    if (cache.has(source)) return cache.get(source);
    source.updateMatrixWorld(true);
    const parts = [];
    let vertices = 0, indices = 0;
    source.traverseVisible(part => {
      if (!part.isMesh) return;
      const { index, attributes } = part.geometry;
      vertices += attributes.position.count;
      indices += index?.count ?? attributes.position.count;
      parts.push(part);
    });
    const positions = new Float32Array(vertices * 3);
    const normals = new Float32Array(vertices * 3);
    const colors = new Float32Array(vertices * 3);
    const faces = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
    const normalMatrix = new Matrix3();
    const point = new Vector3();
    let offset = 0, cursor = 0;
    for (const part of parts) {
      // The scout and its variants ship without normals. Generate them on
      // a temporary geometry so the original flat-shaded model stays intact.
      const surface = part.geometry.attributes.normal ? part.geometry : part.geometry.clone();
      if (!surface.attributes.normal) surface.computeVertexNormals();
      const { index, attributes: { position, normal, color } } = surface;
      normalMatrix.getNormalMatrix(part.matrixWorld);
      const base = tint(part.material);
      for (let i = 0; i < position.count; i++) {
        const at = (offset + i) * 3;
        point.fromBufferAttribute(position, i).applyMatrix4(part.matrixWorld).toArray(positions, at);
        point.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix).toArray(normals, at);
        if (color) paint.fromBufferAttribute(color, i).multiply(base).toArray(colors, at);
        else base.toArray(colors, at);
      }
      const count = index?.count ?? position.count;
      for (let i = 0; i < count; i++) faces[cursor++] = offset + (index ? index.getX(i) : i);
      offset += position.count;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new BufferAttribute(normals, 3));
    geometry.setAttribute("color", new BufferAttribute(colors, 3));
    geometry.setIndex(new BufferAttribute(faces, 1));
    geometry.computeBoundingSphere();
    const hull = new Mesh(geometry, material);
    cache.set(source, hull);
    return hull;
  };
}
