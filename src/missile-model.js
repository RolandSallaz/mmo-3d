import {
  BoxGeometry, ConeGeometry, CylinderGeometry, DynamicDrawUsage, InstancedMesh, MeshBasicMaterial, MeshStandardMaterial, Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CAMERA_ELEVATION_SINE, shipYaw } from "../shared/ship-geometry.js";

export function createMissileModels(scene, units) {
  const shell = new CylinderGeometry(0.105, 0.105, 0.64, 10).rotateX(Math.PI / 2);
  const nose = new ConeGeometry(0.106, 0.28, 10).rotateX(-Math.PI / 2).translate(0, 0, -0.46);
  const fins = [0, 1, 2, 3].map((index) => new BoxGeometry(0.04, 0.16, 0.19)
    .translate(0, 0.14, 0.22).rotateZ(index * Math.PI / 2));
  const band = new CylinderGeometry(0.109, 0.109, 0.08, 10).rotateX(Math.PI / 2).translate(0, 0, -0.16);
  const exhaust = new ConeGeometry(0.083, 0.28, 10).rotateX(Math.PI / 2).translate(0, 0, 0.46);

  const parts = [
    [mergeGeometries([shell, ...fins]), { color: 0xc6d7da, metalness: 0.45, roughness: 0.36 }],
    [mergeGeometries([nose, band]), { color: 0x426a46, metalness: 0.3, roughness: 0.42 }],
    [exhaust, { color: 0x9fffc2, emissive: 0xa5ffbb, emissiveIntensity: 1.6 }],
  ].map(([geometry, properties]) => {
    const mesh = new InstancedMesh(geometry, new MeshStandardMaterial(properties), 640);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  });
  // A bright dart is legible at just a few pixels. Its center,
  // orientation and length match the detailed projectile.
  const dart = new ConeGeometry(.13, 1.2, 5).rotateX(-Math.PI / 2);
  const distant = new InstancedMesh(dart, new MeshBasicMaterial({ color: 0xc0e3d5 }), 640);
  distant.instanceMatrix.setUsage(DynamicDrawUsage);
  distant.frustumCulled = false;
  distant.count = 0;
  scene.add(distant);
  const transform = new Object3D();
  let previousCount = 0;

  function commit(mesh, count) {
    mesh.count = count;
    mesh.visible = count > 0;
    if (count) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  return (missiles, width, height, ratio = 1) => {
    const count = Math.min(missiles.length, 640);
    if (!count && !previousCount) return false;
    previousCount = count;
    let near = 0, far = 0;
    for (let i = 0; i < count; i++) {
      const { x, y, heading, focus } = missiles[i];
      const dx = x - width / 2, dy = y - height / 2;
      transform.position.set(dx * units, 0.06, dy * units / CAMERA_ELEVATION_SINE);
      transform.rotation.y = shipYaw(heading);
      transform.updateMatrix();
      if (!focus && (ratio < .7 || dx * dx + dy * dy > 380 * 380)) {
        distant.setMatrixAt(far++, transform.matrix);
      } else {
        for (const mesh of parts) mesh.setMatrixAt(near, transform.matrix);
        near++;
      }
    }
    for (const mesh of parts) commit(mesh, near);
    commit(distant, far);
    return true;
  };
}
