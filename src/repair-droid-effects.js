import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, Group,
  LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, PointLight, Quaternion, Raycaster,
  ShaderMaterial, SphereGeometry, Vector3,
} from "three";
import { CAMERA_ELEVATION_SINE, SHIP_HULL_Y, shipYaw } from "../shared/ship-geometry.js";

const TORCH_TIP = new Vector3(0, -.094, .08);
const TORCH_AXIS = TORCH_TIP.clone().normalize();
const UP = new Vector3(0, 1, 0);
const SPARK_COUNT = 10;

export function createRepairDroidEffects(scene, units, engineEffects) {
  const beamGeometry = new CylinderGeometry(.77, 1, 1, 8, 1, true);
  const glowGeometry = new SphereGeometry(1, 12, 8);
  const ray = new Raycaster();
  const hits = [];
  const target = new Vector3();
  const tip = new Vector3();
  const contact = new Vector3();
  const normal = new Vector3();
  const tangent = new Vector3();
  const bitangent = new Vector3();
  const wristRotation = new Quaternion();
  const sparkColor = new Color();
  // Share the light across drones so adding a player doesn't change the scene's shader light count.
  const light = new PointLight(0x80e8ff, 0, 1.9);
  scene.add(light);
  let nearestContact;

  function glow(color) {
    return new Mesh(glowGeometry, new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { color: { value: new Color(color) }, power: { value: 0 } },
      vertexShader: `
        varying float facing;
        void main() {
          facing = normalize(normalMatrix * normal).z;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader: `
        uniform vec3 color;
        uniform float power;
        varying float facing;
        void main() {
          gl_FragColor = vec4(color, power * pow(max(0., facing), 4.));
          #include <colorspace_fragment>
        }
      `,
    }));
  }

  function beam(color) {
    return new Mesh(beamGeometry, new MeshBasicMaterial({
      color, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
    }));
  }

  function create(source) {
    const body = source.clone();
    body.scale.setScalar(1.48);
    const parts = Object.fromEntries([
      "WeldShoulder", "WeldElbow", "WeldWrist", "GripShoulder", "GripElbow",
      "GripFingerCenter", "GripFingerInner", "GripFingerOuter",
    ].map((name) => [name, body.getObjectByName(name)]));
    // Every mesh in the GLB shares this atlas, including its painted indicator lights.
    const material = body.getObjectByName("RepairDroidGeometry").material.clone();
    const emissive = material.emissiveIntensity;
    body.traverse((part) => {
      if (part.isMesh) part.material = material;
    });
    const jets = engineEffects.create();
    body.add(jets);

    const effects = new Group();
    const halo = beam(0x35bfff);
    const core = beam(0xd5faff);
    const arc = glow(0x8cecff);
    const ignition = glow(0xc4f8ff);
    const sparkGeometry = new BufferGeometry();
    const positions = new Float32Array(SPARK_COUNT * 6);
    const colors = new Float32Array(SPARK_COUNT * 6);
    sparkGeometry.setAttribute("position", new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage));
    sparkGeometry.setAttribute("color", new BufferAttribute(colors, 3).setUsage(DynamicDrawUsage));
    const sparks = new LineSegments(sparkGeometry, new LineBasicMaterial({
      vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    sparks.frustumCulled = false;
    effects.add(halo, core, arc, ignition, sparks);
    effects.visible = false;
    scene.add(body, effects);
    return { body, parts, material, emissive, jets, effects, halo, core, arc, ignition, sparks, positions, colors };
  }

  function beginFrame() {
    nearestContact = Infinity;
    light.intensity = 0;
  }

  function hide(droid) {
    if (!droid?.body.visible) return false;
    droid.body.visible = droid.effects.visible = false;
    return true;
  }

  function update(droid, entry, hull, width, height, time, offset) {
    const { body, parts, material, emissive, jets, effects, halo, core, arc, ignition, sparks, positions, colors } = droid;
    const { x, y, flight } = entry.droid;
    const { heading, altitude, pitch, bank, thrust, toolDeploy, beamPower, seamZ, lastHeal } = flight;
    const work = toolDeploy * toolDeploy * (3 - 2 * toolDeploy);
    const clock = (time - flight.startedAt) / 1000;
    const hover = Math.sin(clock * 8) * (1 - work);
    const flash = Math.exp(-(time - lastHeal) / 140);
    body.visible = true;
    body.position.set((x - width / 2) * units, altitude + .045 * hover, (y - height / 2) * units / CAMERA_ELEVATION_SINE);
    if (offset) body.position.add(offset);
    body.rotation.set(pitch + .022 * hover, shipYaw(heading) + Math.PI, bank - .026 * hover, "YXZ");
    parts.WeldShoulder.rotation.x = .50 - .78 * work;
    parts.WeldElbow.rotation.x = .62 - .91 * work;
    parts.WeldWrist.rotation.x = -.36;
    parts.GripShoulder.rotation.x = .59 - .66 * work;
    parts.GripElbow.rotation.x = .67 - .85 * work;
    parts.GripFingerCenter.rotation.x = .23 - .31 * work;
    parts.GripFingerInner.rotation.z = -.27 + .38 * work;
    parts.GripFingerOuter.rotation.z = .27 - .38 * work;
    material.emissiveIntensity = emissive * (.85 + .15 * Math.sin(clock * 6) + beamPower * (.6 + flash));
    engineEffects.updateDroid(jets, thrust, bank, time);

    effects.visible = false;
    if (work < .02) return;
    hull.updateWorldMatrix(true, true);
    // Sweep a short seam in the hull's frame so banking and heading changes carry the contact with them.
    target.set(0, SHIP_HULL_Y, seamZ + Math.sin(clock * 4) * .28).applyMatrix4(hull.matrixWorld);
    const wrist = parts.WeldWrist;
    tip.copy(target);
    wrist.parent.worldToLocal(tip).sub(wrist.position).normalize();
    wristRotation.setFromUnitVectors(TORCH_AXIS, tip);
    wrist.quaternion.slerp(wristRotation, work);
    if (beamPower < .025) return;
    wrist.localToWorld(tip.copy(TORCH_TIP));
    ray.set(tip, target.sub(tip).normalize());
    ray.far = 3.6;
    ray.intersectObject(hull, true, hits);
    const hit = hits[0];
    hits.length = 0;
    if (!hit || hit.distance < .04) return;
    normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
    if (normal.dot(ray.ray.direction) > 0) normal.negate();
    contact.copy(hit.point).addScaledVector(normal, .028);

    const flicker = .87 + .09 * Math.sin(clock * 65) + .04 * Math.sin(clock * 111);
    const power = beamPower * flicker;
    for (const mesh of [halo, core]) {
      const radius = mesh === halo ? .066 : .023;
      mesh.position.copy(tip).lerp(contact, .5);
      mesh.quaternion.setFromUnitVectors(UP, ray.ray.direction);
      mesh.scale.set(radius, tip.distanceTo(contact), radius);
      mesh.material.opacity = power * (mesh === halo ? .24 : .84);
    }
    arc.position.copy(contact);
    arc.scale.setScalar(.27 + .22 * flash);
    arc.material.uniforms.power.value = power * (.78 + .54 * flash);
    ignition.position.copy(tip);
    ignition.scale.setScalar(.115 + .04 * flash);
    ignition.material.uniforms.power.value = power;

    // Emit short 3D streaks on the outer side of the panel, with warm tips and dim tails.
    tangent.crossVectors(normal, ray.ray.direction).normalize();
    if (tangent.lengthSq() < .01) tangent.crossVectors(normal, UP).normalize();
    if (tangent.lengthSq() < .01) tangent.set(1, 0, 0);
    bitangent.crossVectors(normal, tangent);
    for (let i = 0; i < SPARK_COUNT; i++) {
      const cycle = clock * (2.7 + i * .04) + i / SPARK_COUNT;
      const age = cycle - Math.floor(cycle);
      const angle = i * 2.4 + Math.floor(cycle) * 3.8;
      const side = Math.cos(angle);
      const vertical = Math.sin(angle);
      const reach = (.65 + (i % 4) * .13) * (1 + .38 * flash);
      for (let end = 0; end < 2; end++) {
        const t = Math.max(0, age - end * .15);
        const lift = reach * t * .53;
        const spread = reach * t;
        const offset = i * 6 + end * 3;
        positions[offset] = contact.x + normal.x * lift + (tangent.x * side + bitangent.x * vertical) * spread;
        positions[offset + 1] = contact.y + normal.y * lift + (tangent.y * side + bitangent.y * vertical) * spread;
        positions[offset + 2] = contact.z + normal.z * lift + (tangent.z * side + bitangent.z * vertical) * spread;
        const brightness = power * (1 - age) ** 2 * (end ? .1 : .88);
        sparkColor.setRGB(brightness, brightness * .52, brightness * .14).toArray(colors, offset);
      }
    }
    sparks.geometry.attributes.position.needsUpdate = true;
    sparks.geometry.attributes.color.needsUpdate = true;
    effects.visible = true;

    const screenDistance = (x - width / 2) ** 2 + (y - height / 2) ** 2;
    if (screenDistance < nearestContact) {
      nearestContact = screenDistance;
      light.position.copy(contact).addScaledVector(normal, .25);
      light.intensity = power * (1.2 + 1.2 * flash);
    }
  }

  return { create, hide, beginFrame, update };
}
