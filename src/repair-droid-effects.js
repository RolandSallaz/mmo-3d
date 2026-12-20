import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, Group,
  InstancedMesh, LineSegments, Matrix4, Object3D, Mesh, MeshBasicMaterial, PointLight, Quaternion, Raycaster,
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
  const forward = new Vector3(0, 0, 1);
  const inverse = new Matrix4();
  const wristRotation = new Quaternion();
  const pose = new Object3D();
  let compact, previousCount = 0;
  function addCompact(source, entry, width, height) {
    // Reuse the textured central chassis, omitting the nine articulated parts.
    if (!compact || compact.count === compact.instanceMatrix.count) {
      const previous = compact;
      source.updateMatrixWorld(true);
      const chassis = source.getObjectByName("RepairDroidGeometry");
      const geometry = previous?.geometry ?? chassis.geometry.clone().applyMatrix4(chassis.matrixWorld);
      const capacity = previous ? previous.count * 2 : 32;
      compact = new InstancedMesh(geometry, chassis.material, capacity);
      compact.count = previous?.count ?? 0;
      compact.frustumCulled = false;
      compact.instanceMatrix.setUsage(DynamicDrawUsage);
      if (previous) {
        compact.instanceMatrix.array.set(previous.instanceMatrix.array);
        previous.removeFromParent();
        previous.dispose();
      }
      scene.add(compact);
    }
    const { x, y, flight } = entry.droid;
    pose.position.set((x - width / 2) * units, flight.altitude, (y - height / 2) * units / CAMERA_ELEVATION_SINE);
    pose.rotation.set(flight.pitch, shipYaw(flight.heading) + Math.PI, flight.bank, "YXZ");
    pose.scale.setScalar(1.48);
    pose.updateMatrix();
    compact.setMatrixAt(compact.count++, pose.matrix);
  }
  function finishFrame() {
    if (!compact) return false;
    compact.visible = compact.count > 0;
    if (compact.visible) compact.instanceMatrix.needsUpdate = true;
    const changed = compact.count !== previousCount;
    previousCount = compact.count;
    return changed || compact.visible;
  }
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
    // Static endpoint IDs. The GPU animates all ten sparks from one clock.
    const sparkGeometry = new BufferGeometry();
    sparkGeometry.setAttribute("position", new BufferAttribute(new Float32Array(SPARK_COUNT * 6), 3));
    const sparks = new LineSegments(sparkGeometry, new ShaderMaterial({
      transparent: true, blending: AdditiveBlending, depthWrite: false,
      uniforms: { clock: { value: 0 }, power: { value: 0 } },
      vertexShader: `
        uniform float clock;
        uniform float power;
        varying vec3 tint;
        void main() {
          float i = float(gl_VertexID / 2);
          float cycle = clock * (2.7 + i * .13) + i * .618;
          float angle = i * 2.4 + floor(cycle) * 3.8;
          float age = fract(cycle);
          float t = max(0., age - float(gl_VertexID % 2) * .15);
          vec3 offset = vec3(cos(angle), sin(angle), .53) * t * (.6 + mod(i, 4.) * .13);
          tint = vec3(1., .52, .14) * power * (1. - age) * (1. - age) *
            (gl_VertexID % 2 == 0 ? .88 : .1);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(offset, 1.);
        }`,
      fragmentShader: `
        varying vec3 tint;
        void main() {
          gl_FragColor = vec4(tint, 1.);
          #include <colorspace_fragment>
        }`,
    }));
    sparks.frustumCulled = false;
    effects.add(halo, core, arc, ignition, sparks);
    effects.visible = false;
    scene.add(body, effects);
    return { body, parts, material, emissive, jets, effects, halo, core, arc, ignition, sparks,
      hitPoint: new Vector3(), hitNormal: new Vector3(), nextRay: 0 };
  }

  function beginFrame() {
    if (compact) compact.count = 0;
    nearestContact = Infinity;
    light.intensity = 0;
  }

  function hide(droid) {
    if (!droid?.body.visible) return false;
    droid.body.visible = droid.effects.visible = false;
    return true;
  }

  function update(droid, entry, hull, width, height, time, offset) {
    const { body, parts, material, emissive, jets, effects, halo, core, arc, ignition, sparks } = droid;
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
    // Store the contact in hull space so it follows turns between probes.
    if (time >= droid.nextRay || droid.flight !== flight || droid.model !== hull.children[0]) {
      droid.flight = flight;
      droid.model = hull.children[0];
      droid.nextRay = time + (entry.sprite.local ? 32 : 80);
      ray.intersectObject(hull, true, hits);
      const hit = hits[0];
      hits.length = 0;
      droid.onHull = Boolean(hit && hit.distance >= .04);
      if (droid.onHull) {
        hull.worldToLocal(droid.hitPoint.copy(hit.point));
        normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
        if (normal.dot(ray.ray.direction) > 0) normal.negate();
        droid.hitNormal.copy(normal).transformDirection(inverse.copy(hull.matrixWorld).invert());
      }
    }
    if (!droid.onHull) return;
    normal.copy(droid.hitNormal).transformDirection(hull.matrixWorld);
    contact.copy(droid.hitPoint).applyMatrix4(hull.matrixWorld).addScaledVector(normal, .028);
    ray.ray.direction.subVectors(contact, tip).normalize();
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

    sparks.position.copy(contact);
    sparks.quaternion.setFromUnitVectors(forward, normal);
    sparks.scale.setScalar(1 + .38 * flash);
    sparks.material.uniforms.clock.value = clock;
    sparks.material.uniforms.power.value = power;
    effects.visible = true;

    const screenDistance = (x - width / 2) ** 2 + (y - height / 2) ** 2;
    if (screenDistance < nearestContact) {
      nearestContact = screenDistance;
      light.position.copy(contact).addScaledVector(normal, .25);
      light.intensity = power * (1.2 + 1.2 * flash);
    }
  }

  return { create, hide, beginFrame, addCompact, finishFrame, update };
}
