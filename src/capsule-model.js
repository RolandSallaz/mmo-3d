import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, CanvasTexture, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial, Shape, SRGBColorSpace, Vector2, Vector3 } from "three";

function hullTextures() {
  const width = 512;
  const height = 256;
  function surface(color) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, width, height);
    return ctx;
  }
  const ctx = surface("#692720");
  const roughness = surface("#979797");
  const relief = surface("#999999");
  const metalness = surface("#383838");
  let seed = 19;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (const [top, bottom, offset] of [[0, 73, 0], [73, 169, 32], [169, 230, 0], [230, 256, 32]]) {
    for (let x = offset - 64; x < 512; x += 64) {
      const tint = random();
      ctx.fillStyle = tint < .33 ? "#773d33" : tint < .66 ? "#894737" : "#804137";
      ctx.fillRect(x, top, 64, bottom - top);
      roughness.fillStyle = tint < .33 ? "#c1c1c1" : tint < .66 ? "#898989" : "#a7a7a7";
      roughness.fillRect(x, top, 64, bottom - top);
      const seam = ctx.createLinearGradient(x, 0, x + 9, 0);
      seam.addColorStop(0, "#33362ca0");
      seam.addColorStop(1, "#33362c00");
      ctx.fillStyle = seam;
      ctx.fillRect(x, top, 9, bottom - top);
      ctx.fillStyle = "#28313dc2";
      ctx.fillRect(x, top, 1.5, bottom - top);
      ctx.fillStyle = "#eeeae1a3";
      ctx.fillRect(x + 2, top + 2, 1, bottom - top - 2);
      relief.fillStyle = "#393939";
      relief.fillRect(x, top, 1.5, bottom - top);
      ctx.fillStyle = "#454b50";
      for (const y of [top + 5, bottom - 6]) {
        ctx.fillRect(x + 5, y, 2, 2);
        ctx.fillRect(x + 58, y, 2, 2);
        relief.fillRect(x + 5, y, 2, 2);
        relief.fillRect(x + 58, y, 2, 2);
      }
    }
    ctx.fillStyle = "#343b448c";
    ctx.fillRect(0, top, 512, 1.5);
    relief.fillStyle = "#444";
    relief.fillRect(0, top, width, 1.5);
  }
  for (const x of [0, width - 43]) {
    ctx.fillStyle = "#879098";
    ctx.fillRect(x, 0, 43, 197);
    metalness.fillStyle = "#bcbcbc";
    metalness.fillRect(x, 0, 43, 197);
    roughness.fillStyle = "#afafaf";
    roughness.fillRect(x, 0, 43, 197);
  }
  for (const y of [58, 193]) {
    ctx.fillStyle = "#45494d";
    ctx.fillRect(0, y, width, 12);
    ctx.fillStyle = "#b9b6ae";
    ctx.fillRect(0, y + 1, width, 1.5);
    relief.fillStyle = "#646464";
    relief.fillRect(0, y, width, 12);
    metalness.fillStyle = "#ababab";
    metalness.fillRect(0, y, width, 12);
  }
  for (let i = 0; i < 290; i++) {
    const x = random() * width;
    const y = [58, 70, 193, 205][i % 4] + (random() - .5) * 11;
    const size = 1 + random() * 5;
    ctx.fillStyle = "#301c1b";
    ctx.fillRect(x, y, size, 1 + size * .32);
    ctx.fillStyle = i % 3 ? "#8d9393" : "#c2b8a3";
    ctx.fillRect(x + 1, y, size - .5, .75 + size * .22);
    metalness.fillStyle = "#c1c1c1";
    metalness.fillRect(x + 1, y, size - .5, .75 + size * .22);
  }
  for (let i = 0; i < 9000; i++) {
    const x = random() * width;
    const y = random() * height;
    const light = random() < .48;
    ctx.fillStyle = light ? "#fff4da14" : "#2734441a";
    ctx.fillRect(x, y, 1 + random() * 1.8, 1 + random() * 4);
  }
  for (let i = 0; i < 100; i++) {
    const x = random() * width;
    const y = random() * height;
    const length = 4 + random() * 22;
    ctx.strokeStyle = i % 4 ? "#2e171869" : "#b9aaa077";
    ctx.lineWidth = i % 4 ? .65 : 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + length * .16, y + length);
    ctx.stroke();
  }
  const heat = ctx.createLinearGradient(0, 174, 0, height);
  heat.addColorStop(0, "#5a392900");
  heat.addColorStop(.52, "#704e3d6a");
  heat.addColorStop(1, "#25232bd9");
  ctx.fillStyle = heat;
  ctx.fillRect(0, 174, width, height - 174);
  for (const x of [65, 394]) {
    ctx.fillStyle = "#2c2426";
    ctx.fillRect(x, 110, 45, 16);
    ctx.fillStyle = "#d2c4ac";
    ctx.font = "bold 10px monospace";
    ctx.fillText("КЕДР К-1", x + 1, 122);
  }
  // Access covers share their seams and fasteners with the relief map.
  for (const x of [126, 318]) {
    for (const surface of [ctx, relief]) {
      surface.strokeStyle = surface === ctx ? "#362d2a" : "#545454";
      surface.lineWidth = 1.5;
      surface.beginPath();
      surface.roundRect(x, 91, 53, 49, 5);
      surface.stroke();
      for (const dx of [5, 46]) {
        for (const dy of [5, 42]) surface.fillRect(x + dx, 91 + dy, 2, 2);
      }
    }
    ctx.fillStyle = "#cbbd99";
    ctx.fillRect(x + 8, 98, 15, 2);
    ctx.fillStyle = "#302927";
    for (let i = 0; i < 4; i++) ctx.fillRect(x + 10, 113 + 4 * i, 31, 2);
  }
  const map = new CanvasTexture(ctx.canvas);
  map.colorSpace = SRGBColorSpace;
  return {
    map,
    roughnessMap: new CanvasTexture(roughness.canvas),
    bumpMap: new CanvasTexture(relief.canvas),
    metalnessMap: new CanvasTexture(metalness.canvas),
  };
}

export function createCapsuleModel() {
  const capsule = new Group();
  const paintedHull = new MeshStandardMaterial({ ...hullTextures(), bumpScale: 0.035, metalness: 0.94, roughness: 1 });
  const graphite = new MeshStandardMaterial({ color: 0x30353c, metalness: 0.54, roughness: 0.55 });
  const enamel = new MeshStandardMaterial({ color: 0x912f27, metalness: 0.29, roughness: 0.46 });
  const armor = new MeshStandardMaterial({ color: 0x879198, metalness: 0.56, roughness: 0.49 });
  const steel = new MeshStandardMaterial({ color: 0x66717c, metalness: 0.65, roughness: 0.5 });
  const marker = new MeshStandardMaterial({ color: 0x39bba6, emissive: 0x1bd3c5, emissiveIntensity: .62 });
  const glass = new MeshStandardMaterial({
    color: 0x66828b, metalness: 0, roughness: .13,
    transparent: true, opacity: .23, depthWrite: false,
  });
  const nozzle = new MeshStandardMaterial({ color: 0x818d99, metalness: 0.66, roughness: 0.44 });
  const bore = new MeshStandardMaterial({ color: 0x101721, metalness: 0.2, roughness: 0.73 });

  function axial(geometry, material, z = 0) {
    const mesh = new Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.z = z;
    capsule.add(mesh);
  }
  function shell(points, material) {
    axial(new LatheGeometry(points.map(([radius, axis]) => new Vector2(radius, axis)), 28), material);
  }
  function plate(points, material, y, thickness, bevel = .035) {
    const outline = new Shape();
    points.forEach(([x, z], i) => i ? outline.lineTo(x, z) : outline.moveTo(x, z));
    outline.closePath();
    const mesh = new Mesh(new ExtrudeGeometry(outline, {
      depth: thickness, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1,
    }), material);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.y = y;
    capsule.add(mesh);
    return mesh;
  }
  function block(material, x, y, z, width, height, length) {
    const mesh = new Mesh(new BoxGeometry(width, height, length), material);
    mesh.position.set(x, y, z);
    capsule.add(mesh);
  }

  // The glass replaces hull faces. Both surfaces use the same boundary vertices.
  // Stations along the canopy: hull radius, distance toward the nose, glass half-width.
  const canopy = [
    [.709,.00,.03],[.708,.022,.14],[.706,.075,.245],[.694,.155,.305],
    [.675,.23,.327],[.65,.34,.33],[.615,.48,.309],[.567,.63,.258],
    [.513,.78,.182],[.470,.90,.11],[.432,.966,.054],[.409,1.005,.012],
  ];
  const profile = [[0,-1.16],[.53,-1.16],[.67,-.89],[.73,-.59],
    ...canopy,[.35,1.105],[.23,1.31],[0,1.40]];
  const segments = 28;
  const hull = new LatheGeometry(profile.map(([r, axis]) => new Vector2(r, axis)), segments);
  const positions = hull.attributes.position;
  const windshieldVertices = new Set();
  for (let i = 0; i < positions.count; i++) {
    const [,axis,halfWidth] = profile[i % profile.length];
    const sector = Math.floor(i / profile.length);
    const offset = sector > segments / 2 ? sector - segments : sector;
    if (halfWidth && Math.abs(offset) <= 3) {
      positions.setXYZ(i, halfWidth * offset / 3, axis, .646 - .29 * axis);
      windshieldVertices.add(i);
    }
  }
  hull.computeVertexNormals();
  const indices = hull.index.array;
  const bodyFaces = [], glassFaces = [], noseFaces = [];
  for (let i = 0; i < indices.length; i += 3) {
    const face = [indices[i], indices[i + 1], indices[i + 2]];
    const onWindshield = face.every(v => windshieldVertices.has(v));
    if (onWindshield) glassFaces.push(...face);
    else if (face.every(v => positions.getY(v) >= .8999)) noseFaces.push(...face);
    else bodyFaces.push(...face);
  }
  const pane = hull.clone();
  pane.setIndex(glassFaces);
  pane.computeVertexNormals();
  const nose = hull.clone();
  nose.setIndex(noseFaces);
  axial(nose, enamel);
  hull.setIndex(bodyFaces);
  axial(hull, paintedHull);
  axial(pane, glass);

  // A closed, opaque cockpit well gives each sightline through the glazing a backing.
  const lining = [];
  function quad(a, b, c, d) {
    lining.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  let previous;
  for (const [, axis, width] of canopy) {
    const rim = .646 - .29 * axis;
    const section = [
      [-width, rim, -axis], [-width * .82, rim - .18, -axis],
      [width * .82, rim - .18, -axis], [width, rim, -axis],
    ];
    if (previous) {
      for (let j = 0; j < 3; j++) quad(section[j], previous[j], previous[j+1], section[j+1]);
    } else {
      quad(...section);
    }
    previous = section;
  }
  quad(...previous.slice().reverse());
  const well = new BufferGeometry();
  well.setAttribute("position", new Float32BufferAttribute(lining, 3));
  well.computeVertexNormals();
  well.setAttribute("uv", new Float32BufferAttribute(new Float32Array(lining.length / 3 * 2), 2));
  const liner = new MeshStandardMaterial({ color: 0x242b2d, roughness: .87, side: DoubleSide });
  capsule.add(new Mesh(well, liner));
  const seat = new MeshStandardMaterial({ color: 0x685044, roughness: .94 });
  block(seat, 0, .465, -.29, .22, .078, .21);
  block(seat, 0, .522, -.19, .18, .095, .074);
  block(graphite, 0, .395, -.65, .31, .073, .088);
  block(marker, -.047, .435, -.65, .079, .006, .038);
  block(steel, .066, .435, -.65, .061, .006, .021);
  shell([[.57,-1.17],[.625,-1.12],[.69,-.94],[.701,-.85]], graphite);
  shell([[.708,-.79],[.721,-.73],[.736,-.58],[.724,-.51]], armor);
  axial(new CylinderGeometry(.37,.38,.18,24), graphite, 1.17);
  shell([[.37,-1.24],[.355,-1.31],[.277,-1.31],[.237,-1.24]], nozzle);
  axial(new CylinderGeometry(.247,.247,.025,24), bore, 1.235);
  function strut(material, a, b, radius) {
    const start = new Vector3(...a);
    const delta = new Vector3(...b).sub(start);
    const mesh = new Mesh(new CylinderGeometry(radius, radius, delta.length(), 8), material);
    mesh.position.copy(start).addScaledVector(delta, .5);
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), delta.normalize());
    capsule.add(mesh);
  }
  for (let i = 0; i < 14; i++) {
    const angle = 2 * Math.PI * i / 14;
    const radial = (r, z) => [r * Math.cos(angle), r * Math.sin(angle), z];
    strut(steel, radial(.372, 1.235), radial(.345, 1.302), .014);
  }
  plate([[-.09,-1.28],[.09,-1.28],[.21,-1.04],[.16,-.98],[-.16,-.98],[-.21,-1.04]], enamel, .354, .105, .018);
  for (const side of [-1, 1]) {
    const mirrored = (points) => points.map(([x, z]) => [x * side, z]);
    plate(mirrored([[.43,-.31],[.76,.04],[.91,.77],[.75,1.03],[.42,.79]]), graphite, .28, .39);
    plate(mirrored([[.47,-.29],[.66,-.12],[.80,.49],[.72,.76],[.53,.64]]), enamel, .33, .095);
    plate(mirrored([[.64,.7],[.85,.78],[.77,1.03],[.58,.94]]), armor, .27, .12, .022);
    plate(mirrored([[.52,-.72],[.61,-.39],[.59,-.11],[.45,-.34]]), armor, .38, .12, .022);
    plate(mirrored([[.56,-.04],[.62,.07],[.66,.35],[.59,.28]]), graphite, .434, .023, .013);
    for (const z of [.09,.16,.23]) block(steel, .616 * side, .46, z, .092, .019, .023);
    // Armoured external pipes connect the service pod to the aft manifold.
    for (const offset of [0, .075]) {
      const a = [(.49 + offset) * side, .39, .73];
      const b = [(.46 + offset) * side, .4, .94];
      const c = [(.36 + offset) * side, .29, 1.16];
      strut(steel, a, b, .022);
      strut(steel, b, c, .022);
      strut(graphite, a, [a[0], a[1], .78], .033);
    }
    block(marker, .786 * side, .33, .54, .041, .035, .13);
    plate(mirrored([[.28,.77],[.45,.78],[.46,1.24],[.32,1.24]]), steel, .32, .26, .022);
  }
  // Static fittings share draws across repeated ships.
  const batches = new Map();
  for (const mesh of capsule.children) {
    mesh.updateMatrix();
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    geometry.applyMatrix4(mesh.matrix);
    if (!batches.has(mesh.material)) batches.set(mesh.material, []);
    batches.get(mesh.material).push(geometry);
    if (geometry !== mesh.geometry) mesh.geometry.dispose();
  }
  capsule.clear();
  for (const [material, geometries] of batches) {
    capsule.add(new Mesh(mergeGeometries(geometries), material));
    for (const geometry of geometries) geometry.dispose();
  }
  return capsule;
}
