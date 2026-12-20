import test from "node:test";
import assert from "node:assert/strict";
import { BoxGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Scene } from "three";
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
