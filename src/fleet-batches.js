import { DynamicDrawUsage, InstancedMesh } from "three";

// The camera already culled the ships. Group rigid parts and additive jets by
// shared geometry and material, after Three has updated their world matrices.
export function createFleetBatches(scene) {
  const byGeometry = new Map();
  const active = [];
  const groups = new WeakMap();
  let collecting;
  const spare = [];
  function invalidate(group) {
    const old = groups.get(group);
    if (!old) return;
    groups.delete(group);
    old.left = old.right = old.plume = undefined;
    for (const record of old.parts) record.part = undefined;
    if (spare.length < 64) spare.push(old);
  }
  function collect(part) {
    if (!part.isMesh || part.children.length || part.isSkinnedMesh || part.isInstancedMesh ||
        part.morphTargetInfluences || Array.isArray(part.material)) return;
    const { material } = part;
    const opaque = !material.transparent && (material.isMeshStandardMaterial || material.isMeshLambertMaterial);
    if (!opaque && !material.userData.fleetJet) return;
    if (part.matrixWorld.determinant() <= 0) return;
    let materials = byGeometry.get(part.geometry);
    if (!materials) {
      materials = new Map();
      byGeometry.set(part.geometry, materials);
    }
    let batch = materials.get(part.material);
    if (!batch) {
      batch = { parts: [], mesh: null };
      materials.set(part.material, batch);
    }
    const index = collecting.used++;
    const record = collecting.parts[index] ??= {};
    record.batch = batch;
    record.part = part;
  }

  function prepare(instances) {
    let visible = 0;
    for (const instance of instances) {
      if (!instance.local && instance.group.visible) visible++;
    }
    if (visible < 3) return;
    for (const instance of instances) {
      if (instance.local || !instance.group.visible) continue;
      const { group, jets } = instance;
      // The hierarchy is rigid between loadout changes. Jet materials and
      // visibility can also change independently when thrust toggles.
      const left = jets?.visible && jets.children[0].material;
      const right = jets?.visible && jets.children[1].visible && jets.children[1].material;
      let cached = groups.get(group);
      const plume = left && jets.children[0].geometry;
      if (!cached || cached.left !== left || cached.right !== right || cached.plume !== plume) {
        invalidate(group);
        cached = spare.pop() ?? { parts: [] };
        cached.used = 0;
        cached.left = left;
        cached.right = right;
        cached.plume = plume;
        collecting = cached;
        group.traverseVisible(collect);
        cached.parts.length = cached.used;
        groups.set(group, cached);
        collecting = undefined;
      }
      for (const { batch, part } of cached.parts) {
        if (!batch.parts.length) active.push(batch);
        batch.parts.push(part);
      }
    }
    for (const batch of active) {
      const parts = batch.parts;
      if (parts.length < 2) continue;
      if (!batch.mesh || batch.mesh.instanceMatrix.count < parts.length) {
        if (batch.mesh) {
          scene.remove(batch.mesh);
          batch.mesh.dispose();
        }
        const capacity = 2 ** Math.ceil(Math.log2(Math.max(8, parts.length)));
        const mesh = new InstancedMesh(parts[0].geometry, parts[0].material, capacity);
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.frustumCulled = false;
        scene.add(mesh);
        batch.mesh = mesh;
      }
      const mesh = batch.mesh;
      mesh.count = parts.length;
      mesh.visible = true;
      for (let i = 0; i < parts.length; i++) {
        mesh.setMatrixAt(i, parts[i].matrixWorld);
        parts[i].visible = false;
      }
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, parts.length * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  // Keep the original hierarchy available for raycasts, equipment changes
  // and the next frame, including when a render throws.
  function restore() {
    for (const batch of active) {
      if (batch.mesh) batch.mesh.visible = false;
      for (const part of batch.parts) part.visible = true;
      batch.parts.length = 0;
    }
    active.length = 0;
  }
  return { prepare, restore, invalidate };
}
