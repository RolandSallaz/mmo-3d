import {
  AdditiveBlending, Color, Group, LatheGeometry, Mesh, ShaderMaterial, Vector2,
} from "three";
import { engineModel } from "../shared/equipment.js";
import { PATROL_HULL, PATROL_NOZZLE, PIRATE_NOZZLE, SHIP_HULL_Y } from "../shared/ship-geometry.js";

export function createEngineEffects() {
  const geometry = new LatheGeometry([
    [0.045, 0], [0.165, 0.13], [0.152, 0.32], [0.12, 0.57], [0.055, 0.83], [0, 1],
  ].map(([radius, length]) => new Vector2(radius, length)), 12);
  const plume = new LatheGeometry([
    [0.05, 0], [0.16, 0.18], [0.105, 0.65], [0, 1],
  ].map(([radius, length]) => new Vector2(radius, length)), 5);
  const materials = new Map();
  const clock = { value: 0 };

  function materialFor(model) {
    if (materials.has(model)) return materials.get(model);
    const [outer, inner] = model === "pirate" ? ["#ff902c", "#ffedac"] :
      model === PATROL_HULL ? ["#5dbcff", "#d9f4ff"] : engineModel(model).exhaust;
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { outer: { value: new Color(outer) }, inner: { value: new Color(inner) }, time: clock },
      vertexShader: `
        uniform float time;
        varying vec2 flame;
        varying float rim;
        void main() {
          flame = uv;
          vec3 objectNormal = normal;
          vec3 transformed = position;
          // Static ship nozzle scales encode left/right. Droid thrusters
          // use their physical (smaller) scale and a separate thrust curve.
          #ifdef USE_INSTANCING
            float axial = length(instanceMatrix[1].xyz);
          #else
            float axial = length(modelMatrix[1].xyz);
          #endif
          if (axial > 1.5) {
            float side = step(2.5, axial);
            float pulse = 1.3 + .27*sin(time*(1000./34.) + side*2.3)
                              + .12*sin(time*(1000./13.) + side);
            transformed.y *= pulse/axial;
            objectNormal.y *= axial/pulse;
          }
          #include <defaultnormal_vertex>
          #include <project_vertex>
          rim = abs(normalize(transformedNormal).z);
        }
      `,
      fragmentShader: `
        uniform vec3 outer;
        uniform vec3 inner;
        uniform float time;
        varying vec2 flame;
        varying float rim;
        void main() {
          float bands = sin(flame.y * 35.0 - time * 40.0 + flame.x * 13.0);
          float heat = (1. - smoothstep(0.0, 0.58, flame.y)) * (0.65 + 0.35 * rim);
          float alpha = (1. - pow(flame.y, 1.35)) * (0.48 + 0.45 * rim) * (0.88 + 0.12 * bands);
          gl_FragColor = vec4(mix(outer, inner, heat), alpha);
          #include <colorspace_fragment>
        }
      `,
    });
    // Additive plumes do not require depth sorting and can share a draw.
    material.userData.fleetJet = true;
    materials.set(model, material);
    return material;
  }

  function create() {
    const group = new Group();
    for (let i = 0; i < 2; i++) {
      const mesh = new Mesh(geometry, materialFor(""));
      mesh.rotation.x = Math.PI / 2;
      group.add(mesh);
    }
    group.visible = false;
    return group;
  }

  function update(jets, sprite, time, animate = true, compact = false) {
    const pirate = sprite.model === "pirate";
    const patrol = sprite.model === PATROL_HULL;
    const capsule = sprite.model === "capsule";
    const visible = time !== undefined && (pirate || patrol || time < (sprite.thrustUntil ?? 0));
    const changed = jets.visible !== visible;
    jets.visible = visible;
    const shape = compact ? plume : geometry;
    if (!visible) return changed;
    if (animate || changed) clock.value = time / 1000;
    const state = jets.userData;
    if (state.hull === sprite.model && state.primary === sprite.engineModel &&
        state.secondary === sprite.secondaryEngineModel && jets.children[0].geometry === shape &&
        state.configured) return animate || changed;
    state.configured = true;
    state.hull = sprite.model;
    state.primary = sprite.engineModel;
    state.secondary = sprite.secondaryEngineModel;
    const nozzle = patrol ? PATROL_NOZZLE : pirate ? PIRATE_NOZZLE : undefined;
    const nozzles = capsule ? [0] : nozzle ? [-nozzle.x, nozzle.x] : [-0.69, 0.69];
    jets.children.forEach((jet, index) => {
      jet.geometry = shape;
      jet.visible = index < nozzles.length;
      if (!jet.visible) return;
      jet.position.set(nozzles[index],
        nozzle?.y ?? (SHIP_HULL_Y + (capsule ? 0 : .06)),
        nozzle?.z ?? (capsule ? 1.3 : 1.75));
      jet.scale.x = jet.scale.z = capsule ? 1.36 : 1;
      jet.scale.y = 2 + index;
      jet.updateMatrix();
      jet.matrixAutoUpdate = false;
      const engine = index === 1 && sprite.model === "courier" ? sprite.secondaryEngineModel : sprite.engineModel;
      jet.material = materialFor(nozzle ? sprite.model : engine ?? "");
    });
    return true;
  }

  function updateDroid(jets, thrust, bank, time) {
    clock.value = time / 1000;
    jets.visible = true;
    jets.children.forEach((jet, index) => {
      const side = index === 0 ? -1 : 1;
      const power = Math.max(0, Math.min(1, thrust + side * bank * 1.4));
      jet.position.set(side * .34, -.045, -.33);
      jet.rotation.x = -Math.PI / 2;
      jet.rotation.z = side * .05;
      const width = .48 + .10 * power;
      jet.scale.set(width, .23 + power * (.62 + .1 * Math.sin(time / 23 + index)), width);
    });
  }

  return { create, update, updateDroid };
}
