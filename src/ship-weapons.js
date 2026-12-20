import { freezeLocal } from "./fleet-hulls.js";
import { batchParts } from "./batch-parts.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BoxGeometry, Color, Float32BufferAttribute, CylinderGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial, Vector2 } from "three";
import { WEAPON_MODELS } from "../shared/equipment.js";
import { MISSILE_TUBES, WEAPON_BARREL_HEIGHT, WEAPON_BARREL_REACH } from "../shared/ship-geometry.js";

// One shared material and a single mesh per distant weapon. Keep the
// muzzle at the same point as the detailed asset for beam alignment.
function compactWeapon(model, reach, material) {
  const width = model.salvo ? .54 : .32;
  const bore = model.salvo ? .48 : .16;
  const parts = [];
  function box(w, h, length, y, z, tint) {
    const geometry = new BoxGeometry(w, h, length).translate(0, y, z);
    const colors = new Float32BufferAttribute(geometry.attributes.position.count * 3, 3);
    const color = new Color(tint);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, color.r, color.g, color.b);
    geometry.setAttribute("color", colors);
    parts.push(geometry);
  }
  box(width, .39, .4, .22, 0, 0x465267);
  box(bore, model.salvo ? .34 : .16, reach - .1, WEAPON_BARREL_HEIGHT, -(reach - .1) / 2, 0xa2b5c8);
  box(bore, .18, .1, WEAPON_BARREL_HEIGHT, -reach + .05, model.color);
  return new Mesh(mergeGeometries(parts), material);
}

// The catalog is finite. A mount owns its transforms, while cached copies
// share geometry and materials with the templates.
export function mountedCopy(cache, template) {
  if (!cache.has(template)) {
    const copy = template.clone();
    for (const child of copy.children) child.traverse(freezeLocal);
    cache.set(template, copy);
  }
  return cache.get(template);
}

export function createShipWeaponModels() {
  const metal = new MeshStandardMaterial({ color: 0xb1c3d0, metalness: 0.52, roughness: 0.34 });
  const casing = new MeshStandardMaterial({ color: 0x344456, metalness: 0.34, roughness: 0.48 });
  const inset = new MeshStandardMaterial({ color: 0x101a26, roughness: 0.7 });

  const box = (group, material, [width, height, length], [x, y, z]) => {
    const mesh = new Mesh(new BoxGeometry(width, height, length), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  const cylinder = (group, material, radius, start, end, x = 0, y = WEAPON_BARREL_HEIGHT) => {
    const mesh = new Mesh(new CylinderGeometry(radius, radius, end - start, 10), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, -(start + end) / 2);
    group.add(mesh);
  };

  const socket = new Group();
  box(socket, casing, [0.5, 0.14, 0.48], [0, 0.02, 0]);
  box(socket, inset, [0.29, 0.07, 0.39], [0, 0.105, 0]);
  for (const side of [-1, 1]) {
    box(socket, metal, [0.075, 0.07, 0.43], [side * 0.2, 0.115, 0]);
  }

  const bellySocket = new Group();
  box(bellySocket, casing, [0.28, 0.21, 0.37], [0, 0.48, 0.15]);
  box(bellySocket, metal, [0.42, 0.085, 0.43], [0, 0.55, 0.15]);
  for (const x of [-0.14, 0.14]) {
    box(bellySocket, inset, [0.06, 0.13, 0.27], [x, 0.445, 0.10]);
  }

  const weapons = {}, compact = {};
  const distantMetal = new MeshStandardMaterial({ vertexColors: true, metalness: .3, roughness: .5 });
  for (const [id, model] of Object.entries(WEAPON_MODELS)) {
    const turret = new Group();
    const glow = new MeshStandardMaterial({ color: model.color, emissive: model.color, emissiveIntensity: 0.85 });
    const reach = WEAPON_BARREL_REACH[model.salvo ? "missile" : id];
    compact[id] = compactWeapon(model, reach, distantMetal);
    if (id === "starterLaser") {
      const profile = [
        [0, -0.16], [0.095, -0.16], [0.12, -0.11], [0.12, 0.10], [0.09, 0.15],
        [0.069, 0.18], [0.069, 0.43], [0.088, 0.47], [0.088, reach - 0.03],
        [0.074, reach], [0.049, reach], [0.049, reach - 0.07], [0, reach - 0.07],
      ];
      const barrel = new Mesh(new LatheGeometry(profile.map(([r, z]) => new Vector2(r, z)), 16), metal);
      barrel.rotation.x = -Math.PI / 2;
      barrel.position.y = WEAPON_BARREL_HEIGHT;
      turret.add(barrel);
      box(turret, casing, [0.19, 0.10, 0.28], [0, 0.22, 0.02]);
      for (const x of [-0.113, 0.113]) {
        box(turret, inset, [0.035, 0.11, 0.24], [x, 0.34, 0.025]);
        box(turret, glow, [0.012, 0.022, 0.075], [x * 1.16, 0.355, 0.025]);
      }
      for (const z of [0.23, 0.29, 0.35]) cylinder(turret, casing, 0.08, z, z + 0.025);
      cylinder(turret, glow, 0.036, reach - 0.069, reach - 0.06);
      weapons[id] = turret;
      continue;
    }
    box(turret, metal, [0.35, 0.19, 0.43], [0, 0.2, 0.025]);
    if (model.salvo) {
      box(turret, casing, [0.56, 0.39, 0.63], [0, 0.34, -0.32]);
      for (const [x, y] of MISSILE_TUBES[model.salvo]) {
        cylinder(turret, metal, 0.075, 0.53, reach, x, y);
        cylinder(turret, inset, 0.056, reach - 0.018, reach + 0.003, x, y);
        cylinder(turret, glow, 0.022, reach - 0.02, reach + 0.005, x, y);
      }
      weapons[id] = turret;
      continue;
    }
    if (id === "pulse") {
      box(turret, casing, [0.31, 0.2, 0.36], [0, 0.34, 0.02]);
      box(turret, glow, [0.15, 0.028, 0.23], [0, 0.451, 0.005]);
      cylinder(turret, metal, 0.087, 0.14, reach - 0.13);
    } else {
      box(turret, casing, [0.38, 0.24, 0.41], [0, 0.34, 0]);
      for (const side of [-1, 1]) {
        box(turret, metal, [0.086, 0.12, 0.52], [side * 0.17, 0.34, -0.31]);
        box(turret, glow, [0.044, 0.03, 0.39], [side * 0.17, 0.412, -0.32]);
      }
      cylinder(turret, metal, 0.098, 0.15, reach - 0.13);
    }
    cylinder(turret, casing, 0.125, reach - 0.15, reach - 0.014);
    cylinder(turret, glow, 0.077, reach - 0.08, reach);
    weapons[id] = turret;
  }
  for (const group of [socket, bellySocket, ...Object.values(weapons)]) batchParts(group);
  return { socket, bellySocket, weapons, compact };
}
