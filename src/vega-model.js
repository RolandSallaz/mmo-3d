import { ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape } from "three";
import { batchParts } from "./batch-parts.js";

// Coordinates follow the civilian mounts and the two standard engine outlets.
export function createVegaModel() {
  const frame = new Group();
  const metal = (color, metalness = .4, emissive = 0) =>
    new MeshStandardMaterial({ color, metalness, roughness: .46, emissive });
  const shell = metal(0xdce6e8);
  const frameMetal = metal(0x374458, .6);
  const teal = metal(0x0aaa99);
  const glass = metal(0x11314b, .65, 0x052642);
  const strip = metal(0x8affef, .1, 0x2adfcd);

  function plate(material, y, depth, points, bevel = .025) {
    const shape = new Shape();
    points.forEach(([x, z], i) => i ? shape.lineTo(x, -z) : shape.moveTo(x, -z));
    shape.closePath();
    const mesh = new Mesh(new ExtrudeGeometry(shape, {
      depth, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1,
    }), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    frame.add(mesh);
  }
  function fuselage(material, y, depth, outline, bevel) {
    plate(material, y, depth, [...outline, ...outline.toReversed().map(([x, z]) => [-x, z])], bevel);
  }
  fuselage(frameMetal, -.44, .7, [[.15,-2.14],[.53,-.76],[.46,1.3]], .09);
  fuselage(shell, .23, .18, [[.12,-2.2],[.4,-.79],[.34,1.25]], .06);
  fuselage(glass, .45, .2, [[.08,-1.47],[.28,-.58],[.21,-.19]], .055);
  fuselage(teal, .45, .05, [[.18,-.07],[.28,.6],[.21,1.27]]);
  for (const side of [-1, 1]) {
    const wing = (material, y, depth, points, bevel) =>
      plate(material, y, depth, points.map(([x,z]) => [x * side,z]), bevel);
    wing(frameMetal, -.16, .29, [[.32,-1.12],[1.99,.44],[2.08,1.35],[.4,.87]], .06);
    wing(shell, .13, .08, [[.87,-.47],[1.95,.49],[1.5,.55],[.95,.21]]);
    wing(teal, .16, .07, [[1.05,.39],[1.43,.67],[1.56,1.15],[1.05,1]]);
    wing(frameMetal, -.24, .54, [[.5,-.35],[.91,-.1],[.94,1.68],[.46,1.68]], .06);
    wing(strip, -.09, .3, [[.53,1.72],[.85,1.72],[.85,1.78],[.53,1.78]], .012);
    wing(shell, .34, .12, [[.53,-.44],[.87,-.11],[.88,1.43],[.52,1.43]]);
    wing(teal, .49, .04, [[.57,-.15],[.81,.06],[.81,.71],[.57,.54]]);
    for (const z of [.85,1.02,1.19]) {
      wing(frameMetal, .49, .02, [[.59,z],[.8,z],[.8,z+.055],[.59,z+.055]], .01);
    }
    wing(strip, .23, .02, [[1.86,.68],[1.95,.68],[1.99,1.17],[1.9,1.17]], .01);
  }
  batchParts(frame);
  return frame;
}
