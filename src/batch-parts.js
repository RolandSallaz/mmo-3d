import { Mesh } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Apply only to rigid groups with one material per mesh. Keep nested models intact.
export function batchParts(group) {
  const batches = new Map();
  for (const mesh of group.children) {
    if (!mesh.isMesh) continue;
    if (!batches.has(mesh.material)) batches.set(mesh.material, []);
    batches.get(mesh.material).push(mesh);
  }
  for (const [material, meshes] of batches) {
    if (meshes.length < 2) continue;
    const geometry = mergeGeometries(meshes.map(mesh => {
      mesh.updateMatrix();
      return mesh.geometry.clone().applyMatrix4(mesh.matrix);
    }));
    if (!geometry) continue;
    group.remove(...meshes);
    group.add(new Mesh(geometry, material));
  }
}
