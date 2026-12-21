import { createCompactHulls, createHullPool } from "../../src/fleet-hulls.js";
import { createMissileModels } from "../../src/missile-model.js";
import { createEngineEffects } from "../../src/engine-effect.js";
import { createFleetSlots } from "../../src/fleet-slots.js";
import { createShipWeaponModels, mountedCopy } from "../../src/ship-weapons.js";
import { WEAPON_BARREL_REACH } from "../../shared/ship-geometry.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createFlightHulls } from "../../src/flight-hulls.js";
import { SHIP_HULL_Y } from "../../shared/ship-geometry.js";
import { BoxGeometry, Group, Matrix4, Mesh, MeshLambertMaterial, MeshStandardMaterial, Quaternion, Scene, Vector3 } from "three";
import { createFleetBatches } from "../../src/fleet-batches.js";
import { createEngineTrails } from "../../src/engine-trails.js";

test("fleet batches keep world transforms and exclude the pilot, glass and hidden parts", () => {
  const scene = new Scene();
  const fleet = createFleetBatches(scene);
  const geometry = new BoxGeometry();
  const metal = new MeshStandardMaterial();
  const glass = new MeshStandardMaterial({ transparent: true });
  const ships = Array.from({ length: 11 }, (_, i) => {
    const group = new Group();
    group.position.set(i * 3.25, 4, i);
    group.rotation.y = i * .1;
    const hull = new Mesh(geometry, metal);
    hull.position.z = 1;
    const hidden = hull.clone();
    hidden.visible = false;
    group.add(hull, hidden, new Mesh(geometry, glass));
    scene.add(group);
    return { group, local: i === 0 };
  });
  scene.updateMatrixWorld();
  const visible = () => scene.children.filter(o => o.isInstancedMesh && o.visible);
  for (const length of [4, 11, 3, 6]) {
    const current = ships.slice(0, length);
    fleet.prepare(current);
    assert.equal(ships[0].group.children[0].visible, true);
    assert.equal(visible().length, length > 3 ? 1 : 0);
    if (length > 3) {
      const [batch] = visible();
      assert.equal(batch.count, length - 1);
      for (let i = 1; i < length; i++) {
        const matrix = new Matrix4();
        batch.getMatrixAt(i - 1, matrix);
        const [hull, hidden, glass] = ships[i].group.children;
        assert.deepEqual(matrix.elements, hull.matrixWorld.elements.map(Math.fround));
        assert.deepEqual([hull.visible, hidden.visible, glass.visible], [false, false, true]);
      }
    }
    fleet.restore();
    assert.equal(visible().length, 0);
    for (const { group } of current) assert.deepEqual(group.children.map(part => part.visible), [true, false, true]);
  }
});

test("engine trails share strokes without connecting ships, and expire on jumps and hull switches", t => {
  class Path {
    segments = [];
    moveTo(x, y) { this.segments.push([x, y]); }
    lineTo(x, y) { this.segments.at(-1).push(x, y); }
  }
  globalThis.Path2D = Path;
  t.after(() => { delete globalThis.Path2D; });
  const paths = [];
  const ctx = { save() {}, restore() {}, stroke(path) { paths.push(path); } };
  const draw = createEngineTrails();
  const observer = { x: 0, y: 0 };
  const ships = [-100, 100].map(x => ({ model: "capsule", x, y: 0, heading: 0, thrustUntil: 500 }));
  draw(ctx, ships, observer, 800, 400, 0);
  assert.equal(paths.length, 2);
  assert.equal(paths[0].segments.length, 2);
  paths.length = 0;
  for (const ship of ships) {
    ship.y -= 6;
    ship.heading = .25;
  }
  draw(ctx, ships, observer, 800, 400, 40);
  assert.equal(paths.length, 4);
  for (const { segments } of paths) {
    for (const [x, y, endX, endY] of segments) assert.ok(Math.hypot(x-endX, y-endY) < 20);
  }
  paths.length = 0;
  ships[0].x += 200;
  ships[1].model = "courier";
  draw(ctx, ships, observer, 800, 400, 80);
  assert.equal(paths.length, 2);
  assert.equal(paths[0].segments.length, 3);
  paths.length = 0;
  draw(ctx, ships, observer, 800, 400, 700);
  assert.equal(paths.length, 0);
});

test("fleet cache reuses moving parts and invalidates on weapon and thrust changes", () => {
  const scene = new Scene();
  const fleet = createFleetBatches(scene);
  const part = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  const ships = Array.from({ length: 3 }, () => {
    const group = new Group(), jets = new Group();
    jets.add(part.clone(), part.clone());
    group.add(jets, part.clone());
    scene.add(group);
    return { group, jets };
  });
  const { group, jets } = ships[0];
  let traversals = 0;
  const traverse = group.traverseVisible.bind(group);
  group.traverseVisible = visit => { traversals++; traverse(visit); };
  function draw(count) {
    scene.updateMatrixWorld();
    fleet.prepare(ships);
    assert.equal(scene.children.find(o => o.isInstancedMesh && o.visible).count, count);
    fleet.restore();
  }
  draw(9);
  group.position.x = 20;
  draw(9);
  assert.equal(traversals, 1);
  jets.visible = false;
  draw(7);
  group.add(part.clone());
  fleet.invalidate(group);
  draw(8);
  assert.equal(traversals, 3);
});

test("slots survive changed view order, culling, recreation and slot reuse", () => {
  let count = 0;
  const { assign, slots } = createFleetSlots(() => ({ number: count++ }));
  const show = (...ids) => assign(ids.map(id => ({ sprite: { id } })));
  const owners = () => slots.map(s => s.entry?.sprite.id);
  show("a", "b", "c", "d");
  show("d", "b", "c");
  assert.deepEqual(owners(), [undefined, "b", "c", "d"]);
  show("d", "a", "b", "c");
  assert.deepEqual(owners(), ["a", "b", "c", "d"]);
  show("new", "c", "a", "b");
  assert.deepEqual(owners(), ["a", "b", "c", "new"]);
  show("d", "new", "a");
  assert.deepEqual(owners(), ["a", "d", undefined, "new"]);
  assert.equal(count, 4);
});

test("compact weapon templates keep muzzle reach and mounts reuse independent copies", () => {
  const catalog = createShipWeaponModels();
  const cache = new Map();
  for (const [id, distant] of Object.entries(catalog.compact)) {
    assert.equal(distant.geometry.index.count / 3, 36);
    distant.geometry.computeBoundingBox();
    const reach = WEAPON_BARREL_REACH[id.startsWith("missile") ? "missile" : id];
    assert.ok(Math.abs(distant.geometry.boundingBox.min.z + reach) < 1e-5);
    const copy = mountedCopy(cache, distant);
    mountedCopy(cache, catalog.weapons[id]);
    assert.equal(copy, mountedCopy(cache, distant));
    const other = mountedCopy(new Map(), distant);
    assert.equal(other.geometry, copy.geometry);
    copy.rotation.y = .75;
    assert.equal(other.rotation.y, 0);
  }
});

test("compact hulls bake transformed paint, non-indexed parts and missing normals once", () => {
  const source = new Group();
  const red = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ color: 0xff0000 }));
  const blue = new Mesh(new BoxGeometry().toNonIndexed(), new MeshStandardMaterial({ color: 0x0000ff }));
  red.geometry.deleteAttribute("normal");
  red.position.x = -2;
  blue.position.x = 2;
  source.add(red, blue);
  const bake = createCompactHulls();
  const hull = bake(source);
  assert.equal(bake(source), hull);
  assert.equal(hull.material.isMeshLambertMaterial, true);
  const { geometry } = hull;
  geometry.computeBoundingBox();
  assert.equal(geometry.boundingBox.min.x, -2.5);
  assert.equal(geometry.boundingBox.max.x, 2.5);
  assert.equal(geometry.index.count, 72);
  assert.equal(geometry.attributes.color.getX(0), 1);
  assert.equal(geometry.attributes.color.getZ(24), 1);
  assert.ok(geometry.attributes.normal.array.every(Number.isFinite));
  assert.equal(red.geometry.attributes.normal, undefined);
  assert.equal(source.children.length, 2);
});

test("warm copies retain fixed local transforms and follow moving parents when reused", () => {
  const pool = createHullPool();
  const source = new Group();
  source.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial()));
  let copies = 0;
  source.clone = () => { copies++; return Group.prototype.clone.call(source); };
  pool.reserve(source, 4);
  const ships = Array.from({ length: 4 }, () => pool.take(source));
  pool.reserve(source, 4);
  assert.equal(copies, 4);
  const group = new Group();
  group.add(ships[0]);
  const body = ships[0].children[0];
  assert.equal(body.matrixAutoUpdate, false);
  group.position.x = 20;
  group.updateMatrixWorld();
  assert.equal(body.matrixWorld.elements[12], 20);
  group.remove(ships[0]);
  pool.release(source, ships[0]);
  assert.equal(pool.take(source), ships[0]);
  pool.reserve(source, 100);
  assert.equal(copies, 32);
});

test("distant missiles preserve selection, switch batches and clear after the volley", () => {
  const scene = new Scene();
  const update = createMissileModels(scene, 1);
  const counts = () => scene.children.map(mesh => mesh.count);
  const rockets = [500, 25, 975].map((x, i) => ({ x, y: 200, heading: 1, focus: i === 2 }));
  update(rockets, 1000, 400);
  assert.deepEqual(counts(), [2, 2, 2, 1]);
  update(rockets, 1000, 400, .5);
  assert.deepEqual(counts(), [1, 1, 1, 2]);
  const pose = new Matrix4();
  scene.children[3].getMatrixAt(1, pose);
  assert.equal(pose.elements[12], -475);
  update([], 1000, 400);
  assert.deepEqual(counts(), [0, 0, 0, 0]);
  assert.equal(update([], 1000, 400), false);
});

test("engine LOD invalidates the fleet batch even between cosmetic pose updates", () => {
  const engines = createEngineEffects();
  const scene = new Scene();
  const fleet = createFleetBatches(scene);
  const ships = Array.from({ length: 3 }, () => {
    const jets = engines.create(), group = new Group();
    group.add(jets);
    scene.add(group);
    return { jets, group };
  });
  const triangles = [];
  for (const compact of [false, true, false]) {
    for (const { jets } of ships) engines.update(jets, { model: "patrol" }, 120, false, compact);
    scene.updateMatrixWorld();
    fleet.prepare(ships);
    const active = scene.children.filter(mesh => mesh.isInstancedMesh && mesh.visible);
    assert.equal(active.length, 1);
    assert.equal(active[0].count, 6);
    triangles.push(active[0].geometry.index.count / 3);
    fleet.restore();
  }
  assert.deepEqual(triangles, [120, 30, 120]);
});

test("idle slot reservations are bounded, incremental and do not participate before use", () => {
  let created = 0;
  const fleet = createFleetSlots(() => ({ index: created++ }));
  assert.equal(fleet.reserve(5, s => { s.primed = true; }), true);
  assert.equal(created, 4);
  assert.equal(fleet.slots.length, 0);
  const pilot = { sprite: { id: "me" } };
  const first = fleet.assign([pilot])[0];
  assert.equal(first.primed, true);
  assert.equal(fleet.reserve(5), false);
  assert.equal(created, 5);
  fleet.assign([pilot, { sprite: { id: "friend" } }]);
  assert.equal(fleet.slots[0], first);
  assert.equal(created, 5);
  for (let i = 0; i < 30; i++) fleet.reserve(999);
  assert.equal(created, 80);
});

test("distant wakes sample less often but retain precision on the selected ship", () => {
  const ship = { id: "remote", x: 600, y: 0, model: "capsule", heading: 0, thrustUntil: 500 };
  const observer = { x: 0, y: 0 };
  const draw = createEngineTrails();
  let segments = 0;
  const batch = { add() { segments++; return true; } };
  for (const [time, target, expected] of [[0, null, 1], [25, null, 1], [40, ship.id, 2]]) {
    segments = 0;
    ship.x += 3;
    draw(null, [ship], observer, 1800, 600, time, batch, target);
    assert.equal(segments, expected);
  }
});

test("compact flight batches retain banking, heading and hull height across reuse", () => {
  const scene = new Scene();
  const fleet = createFlightHulls(scene);
  const hull = new Mesh(new BoxGeometry(), new MeshLambertMaterial());
  const group = new Group(), attitude = new Group();
  group.position.set(14, 0, -7);
  group.rotation.y = .63;
  attitude.position.y = .04;
  attitude.rotation.set(.07, 0, -.1);
  group.add(attitude);
  group.updateMatrixWorld(true);
  const slot = fleet.reserve(hull);
  fleet.set(hull, slot, group, attitude);
  fleet.commit();
  const { mesh, poses } = fleet.prepare(hull);
  assert.equal(mesh.geometry.instanceCount, 1);
  const sample = new Vector3(.3, SHIP_HULL_Y + .4, .5);
  const expected = sample.clone().applyMatrix4(attitude.matrixWorld);
  const projected = sample.applyQuaternion(new Quaternion().fromArray(poses.array, 3))
    .add(new Vector3().fromArray(poses.array));
  assert.ok(projected.distanceTo(expected) < .00001);
  fleet.commit();
  assert.equal(mesh.visible, false);
  for (let i = 0; i < poses.count; i++) assert.equal(fleet.reserve(hull), i);
  assert.equal(fleet.reserve(hull), -1);
  fleet.commit();
  assert.equal(fleet.reserve(hull), 0);
  assert.equal(scene.children.length, 1);
});

test("engine materials and fixed nozzles survive thrust and equipment changes", () => {
  const engines = createEngineEffects(), jets = engines.create();
  const pilot = { model: "courier", thrustUntil: 1000 };
  engines.update(jets, pilot, 100);
  const first = jets.children[0], second = jets.children[1];
  const origin = first.matrix.clone(), material = first.material;
  engines.update(jets, pilot, 200);
  assert.deepEqual(first.matrix, origin);
  assert.equal(first.material, material);
  assert.equal(material.uniforms.time.value, .2);
  engines.update(jets, pilot, 1100);
  assert.equal(jets.visible, false);
  pilot.model = "capsule";
  pilot.thrustUntil = 2000;
  engines.update(jets, pilot, 1200);
  assert.equal(jets.visible, true);
  assert.equal(second.visible, false);
  assert.equal(first.position.x, 0);
  assert.notDeepEqual(first.matrix, origin);
});
