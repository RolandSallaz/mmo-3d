import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function inspect(path) {
  const data = readFileSync(new URL("../../" + path, import.meta.url));
  assert.equal(data.readUInt32LE(8), data.length);
  const gltf = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)));
  const triangles = gltf.meshes.flatMap(m => m.primitives)
    .reduce((n, p) => n + gltf.accessors[p.indices ?? p.attributes.POSITION].count / 3, 0);
  return { triangles, size: data.length, names: gltf.nodes.map(n => n.name) };
}

for (const name of ["pirate-ship", "security-ship", "courier-02", "abyssal-alien"]) {
  test(name + " flight meshes reduce geometry and payload at every level", () => {
    const alien = name === "abyssal-alien";
    let previous = inspect((alien ? "assets/" : "src/") + name + ".glb");
    for (const level of [1, 2]) {
      const current = inspect(`src/lod/${name}-${level}.glb`);
      assert.ok(current.triangles > 0 && current.triangles < previous.triangles);
      assert.ok(current.size < previous.size);
      if (alien) assert.deepEqual(current.names, previous.names);
      previous = current;
    }
  });
}
