import {
  BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export function createPirateStationModel() {
  const group = new Group();
  const hull = new MeshStandardMaterial({ color: 0x41444a, metalness: .64, roughness: .65 });
  const frame = new MeshStandardMaterial({ color: 0x242831, metalness: .62, roughness: .66 });
  const plating = new MeshStandardMaterial({ color: 0x963f31, metalness: .44, roughness: .77 });
  const deck = new MeshStandardMaterial({ color: 0x6f6860, metalness: .38, roughness: .77 });
  const amber = new MeshStandardMaterial({ color: 0xffaa48, emissive: 0xff6a13, emissiveIntensity: 1.8 });
  const red = new MeshStandardMaterial({ color: 0xff5949, emissive: 0xff1609, emissiveIntensity: 1.45 });
  const batches = new Map();
  function part(geometry, material, x, y, z, yaw = 0) {
    const shape = geometry.index ? geometry.toNonIndexed() : geometry;
    if (shape !== geometry) geometry.dispose();
    shape.rotateY(yaw);
    shape.translate(x, y, z);
    if (!batches.has(material)) batches.set(material, []);
    batches.get(material).push(shape);
  }
  function box(material, width, height, depth, x, y, z, yaw = 0) {
    part(new BoxGeometry(width, height, depth), material, x, y, z, yaw);
  }
  function drum(material, top, bottom, height, x, y, z, sides = 10) {
    part(new CylinderGeometry(top, bottom, height, sides), material, x, y, z);
  }

  // Armored spine around the open approach on the positive X side.
  for (let section = 0; section < 10; section++) {
    const angle = .64 + section * .555;
    const x = Math.cos(angle);
    const z = Math.sin(angle);
    const yaw = -angle;
    const tall = section === 2 || section === 6 || section === 8;
    box(frame, 2.0, .56, 2.88, x * 4.38, -.55, z * 4.38, yaw);
    box(hull, 1.7, tall ? 1.38 : 1.06, 2.58, x * 4.55, .26, z * 4.55, yaw);
    box(section % 3 ? plating : deck, 1.28, .18, 1.54, x * 4.65, tall ? 1.02 : .86, z * 4.65, yaw);
    box(frame, .23, .42, 2.2, x * 5.43, .38, z * 5.43, yaw);
    box(amber, .055, .12, .63, x * 3.67, .33, z * 3.67, yaw);
    if (section % 3 === 0) {
      drum(frame, .24, .39, .79, x * 4.8, 1.23, z * 4.8, 8);
      drum(red, .085, .12, .12, x * 4.8, 1.7, z * 4.8, 8);
    }
  }

  box(frame, 3.32, 1.1, 4.14, -1.5, -.48, 0);
  box(hull, 3.82, .47, 3.16, .37, -.3, 0);
  box(deck, 3.48, .11, 2.74, .51, 0, 0);
  for (const side of [-1, 1]) {
    box(hull, 3.88, .54, .32, .36, .14, side * 1.57);
    box(amber, 2.85, .045, .065, .56, .085, side * 1.27);
    box(plating, 1.56, .38, .46, 3.65, -.13, side * 1.86);
    box(red, .27, .06, .19, 4.28, .09, side * 1.86);
    for (let i = 0; i < 5; i++) box(frame, .032, .016, .16, -.44 + i * .55, .067, side * 1.01);
    drum(hull, .44, .44, 1.25, -3.1, .9, side * 2.1);
    drum(plating, .31, .44, .23, -3.1, 1.64, side * 2.1);
  }
  drum(frame, 1.54, 1.82, .93, -3.38, .48, 0, 8);
  drum(plating, 1.09, 1.42, .5, -3.38, 1.19, 0, 8);
  drum(hull, .66, 1.08, .44, -3.38, 1.59, 0, 8);
  for (const [material, parts] of batches) {
    group.add(new Mesh(mergeGeometries(parts), material));
    for (const shape of parts) shape.dispose();
  }

  const scanner = new Group();
  scanner.position.set(-3.38, 1.81, 0);
  const mast = new Mesh(new CylinderGeometry(.09, .18, .74, 8), frame);
  mast.position.y = .37;
  scanner.add(mast);
  const dish = new Mesh(new SphereGeometry(.67, 20, 10, 0, 2 * Math.PI, 0, Math.PI / 2), deck);
  dish.scale.y = .39;
  dish.rotation.z = 2.2;
  dish.position.set(.16, .83, 0);
  scanner.add(dish);
  const beacon = new Mesh(new SphereGeometry(.085, 10, 8), amber);
  beacon.position.set(-.12, 1.1, 0);
  scanner.add(beacon);
  group.add(scanner);
  return { group, scanner };
}
