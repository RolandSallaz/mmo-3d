import { DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer,
  InterleavedBufferAttribute, Mesh, Quaternion } from "three";
import { SHIP_HULL_Y } from "../shared/ship-geometry.js";

// Compact hulls already have paint and local transforms baked into one mesh.
// Keep Lambert lighting, but send a rigid pose instead of rebuilding a clone
// and walking its scene graph. Turrets and repair targets remain independent.
const poseShader = `
attribute vec3 fleetPosition;
attribute vec4 fleetRotation;
vec3 rotateFleet(vec3 v) {
  vec3 q = fleetRotation.xyz;
  return v + 2. * cross(q, cross(q, v) + fleetRotation.w * v);
}
`;

export function createFlightHulls(scene) {
  const batches = new Map();
  const rotation = new Quaternion();
  let material;
  function prepare(source) {
    let batch = batches.get(source);
    if (batch) return batch;
    if (!material) {
      material = source.material.clone();
      material.onBeforeCompile = shader => {
        shader.vertexShader = poseShader + shader.vertexShader
          .replace("#include <beginnormal_vertex>", "vec3 objectNormal = rotateFleet(normal);")
          .replace("#include <begin_vertex>",
            `vec3 transformed = fleetPosition + rotateFleet(position + vec3(0., ${Number(SHIP_HULL_Y).toFixed(8)}, 0.));`);
      };
    }
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(source.geometry.index);
    for (const [name, attribute] of Object.entries(source.geometry.attributes)) geometry.setAttribute(name, attribute);
    const poses = new InstancedInterleavedBuffer(new Float32Array(128 * 7), 7).setUsage(DynamicDrawUsage);
    geometry.setAttribute("fleetPosition", new InterleavedBufferAttribute(poses, 3, 0));
    geometry.setAttribute("fleetRotation", new InterleavedBufferAttribute(poses, 4, 3));
    geometry.instanceCount = 0;
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = mesh.visible = mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    batch = { mesh, poses, count: 0 };
    batches.set(source, batch);
    return batch;
  }
  return {
    prepare,
    reserve(source) {
      const batch = prepare(source);
      return batch.count < batch.poses.count ? batch.count++ : -1;
    },
    set(source, index, group, attitude) {
      const { array } = batches.get(source).poses;
      const at = index * 7;
      group.position.toArray(array, at);
      array[at + 1] += attitude.position.y;
      rotation.multiplyQuaternions(group.quaternion, attitude.quaternion).toArray(array, at + 3);
    },
    commit() {
      for (const batch of batches.values()) {
        const { mesh, poses, count } = batch;
        mesh.visible = count > 0;
        mesh.geometry.instanceCount = count;
        if (!count) continue;
        poses.clearUpdateRanges();
        poses.addUpdateRange(0, count * 7);
        poses.needsUpdate = true;
        batch.count = 0;
      }
    },
  };
}
