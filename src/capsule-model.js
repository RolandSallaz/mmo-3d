import { BoxGeometry, CanvasTexture, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial, Shape, SphereGeometry, SRGBColorSpace, Vector2 } from "three";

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
      ctx.fillStyle = tint < .33 ? "#471b1c" : tint < .66 ? "#963b31" : "#752c27";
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
    ctx.fillStyle = light ? "#fff4da24" : "#2734442e";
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
    ctx.fillText("CP-01", x + 6, 122);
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
  const glass = new MeshStandardMaterial({ color: 0x2e363a, emissive: 0x172128, emissiveIntensity: 0.18, metalness: 0.44, roughness: 0.27 });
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
  function ellipsoid(material, x, y, z, rx, ry, rz) {
    const mesh = new Mesh(new SphereGeometry(1, 20, 12), material);
    mesh.position.set(x, y, z);
    mesh.scale.set(rx, ry, rz);
    capsule.add(mesh);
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
  }
  function block(material, x, y, z, width, height, length) {
    const mesh = new Mesh(new BoxGeometry(width, height, length), material);
    mesh.position.set(x, y, z);
    capsule.add(mesh);
  }

  shell([[0,-1.16],[.53,-1.16],[.67,-.89],[.73,-.59],[.705,.11],[.60,.54],[.47,.90],[.23,1.31],[0,1.40]], paintedHull);
  shell([[.57,-1.17],[.625,-1.12],[.69,-.94],[.701,-.85]], graphite);
  shell([[.708,-.79],[.721,-.73],[.736,-.58],[.724,-.51]], armor);
  axial(new CylinderGeometry(.37,.38,.18,24), graphite, 1.17);
  shell([[.37,-1.24],[.355,-1.31],[.277,-1.31],[.237,-1.24]], nozzle);
  axial(new CylinderGeometry(.247,.247,.025,24), bore, 1.235);
  plate([[-.29,-.99],[.29,-.99],[.46,-.48],[.38,-.15],[-.38,-.15],[-.46,-.48]], graphite, .64, .22);
  ellipsoid(glass, 0, .655, -.56, .34, .145, .43);
  block(armor, 0, .77, -.42, .66, .035, .045);
  block(steel, 0, .772, -.37, .064, .055, .34);
  plate([[-.20,-1.32],[.20,-1.32],[.32,-1.03],[-.32,-1.03]], steel, .37, .15);
  for (const side of [-1, 1]) {
    const mirrored = (points) => points.map(([x, z]) => [x * side, z]);
    plate(mirrored([[.43,-.31],[.76,.04],[.91,.77],[.75,1.03],[.42,.79]]), graphite, .28, .39);
    plate(mirrored([[.47,-.29],[.66,-.12],[.80,.49],[.72,.76],[.53,.64]]), enamel, .33, .095);
    plate(mirrored([[.64,.7],[.85,.78],[.77,1.03],[.58,.94]]), armor, .27, .12, .022);
    plate(mirrored([[.52,-.72],[.61,-.39],[.59,-.11],[.45,-.34]]), armor, .38, .12, .022);
    plate(mirrored([[.56,-.04],[.62,.07],[.66,.35],[.59,.28]]), graphite, .434, .023, .013);
    for (const z of [.09,.16,.23]) block(steel, .616 * side, .46, z, .092, .019, .023);
    block(marker, .786 * side, .33, .54, .041, .035, .13);
    plate(mirrored([[.28,.77],[.45,.78],[.46,1.24],[.32,1.24]]), steel, .32, .26, .022);
  }
  return capsule;
}
