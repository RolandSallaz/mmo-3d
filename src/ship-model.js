import {
  Box3, DirectionalLight, DynamicDrawUsage, Group, HemisphereLight, InstancedMesh, Object3D, OrthographicCamera,
  Scene, WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import courierUrl from "./courier-02.glb?url";
import modelUrl from "./spaceship.glb?url";
import pirateUrl from "./pirate-ship.glb?url";
import securityUrl from "./security-ship.glb?url";
import meteoriteUrl from "./small-meteorite.glb?url";
import fieldAsteroidsUrl from "./field-asteroids.glb?url";
import trainingAlienUrl from "../assets/abyssal-alien.glb?url";
import stationUrl from "./lumena-freight-station.glb?url";
import repairDroidUrl from "../assets/repair-droid.glb?url";

import {
  CAMERA_ELEVATION_SINE, PATROL_HULL, SHIP_HULL_Y, SHIP_VIEW_SPAN, shipYaw, weaponMount,
} from "../shared/ship-geometry.js";

import { WEAPON_MOUNTS } from "../shared/equipment.js";
import { COURIER_HULL, STARTER_HULL } from "../shared/inventory.js";
import { PIRATE_STATION_ID } from "../shared/world.js";
import { createCapsuleModel } from "./capsule-model.js";
import { createMissileModels } from "./missile-model.js";
import { createEngineEffects } from "./engine-effect.js";
import { createShipWeaponModels } from "./ship-weapons.js";
import { createPirateStationModel } from "./pirate-station-model.js";
import { createRepairDroidEffects } from "./repair-droid-effects.js";

function createAsteroidBatches(scene, asteroidScene, units) {
  asteroidScene.updateMatrixWorld(true);
  const pose = new Object3D();
  const batches = [];
  const variants = [1, 2, 3].flatMap((index) => {
    const near = asteroidScene.getObjectByName(`Near_${index}`);
    const far = asteroidScene.getObjectByName(`Far_${index}`);
    return near?.isMesh && far?.isMesh ? [{ near: makeBatch(near), far: makeBatch(far) }] : [];
  });
  if (!variants.length) {
    let fallback;
    asteroidScene.traverse((object) => {
      if (!fallback && object.isMesh) fallback = object;
    });
    if (!fallback) return () => false;
    const batch = makeBatch(fallback);
    variants.push({ near: batch, far: batch });
  }

  function makeBatch(source) {
    const batch = {
      geometry: source.geometry.clone().applyMatrix4(source.matrixWorld),
      material: source.material,
      mesh: undefined,
      nextCount: 0,
      changed: false,
    };
    batches.push(batch);
    return batch;
  }

  function reserve(batch, count) {
    const previous = batch.mesh;
    if (previous && count <= previous.instanceMatrix.count) return;
    const capacity = previous ? previous.instanceMatrix.count * 2 : 8;
    const mesh = new InstancedMesh(batch.geometry, batch.material, capacity);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    // The world renderer already clips this list to the viewport.
    mesh.frustumCulled = false;
    if (previous) {
      mesh.instanceMatrix.array.set(previous.instanceMatrix.array);
      scene.remove(previous);
      previous.dispose();
    }
    scene.add(mesh);
    batch.mesh = mesh;
    batch.changed = true;
  }

  return (meteors, width, height, ratio, time) => {
    for (const batch of batches) {
      batch.nextCount = 0;
      batch.changed = false;
    }
    for (const meteor of meteors) {
      const id = Math.abs(Number(meteor.id)) || 0;
      const variant = variants[id % variants.length];
      const batch = meteor.radius * ratio >= 38 ? variant.near : variant.far;
      const slot = batch.nextCount++;
      reserve(batch, batch.nextCount);
      pose.position.set((meteor.x - width / 2) * units, 0, (meteor.y - height / 2) * units / CAMERA_ELEVATION_SINE);
      const scale = meteor.radius * units;
      const stretch = meteor.stretch;
      pose.scale.set(scale * (stretch?.[0] ?? 1), scale * (stretch?.[1] ?? 1), scale * (stretch?.[2] ?? 1));
      if (meteor.rotation) pose.rotation.set(...meteor.rotation);
      else {
        const phase = id * 1.9;
        pose.rotation.set(.28 + Math.sin(time / 4100 + phase) * .16, time / 4600 + phase, -.23);
      }
      pose.updateMatrix();
      const matrix = batch.mesh.instanceMatrix.array;
      const elements = pose.matrix.elements;
      const offset = slot * 16;
      for (let index = 0; index < 16; index++) {
        const value = Math.fround(elements[index]);
        if (matrix[offset + index] === value) continue;
        matrix[offset + index] = value;
        batch.changed = true;
      }
    }
    let dirty = false;
    for (const { mesh, nextCount, changed } of batches) {
      if (!mesh) continue;
      if (changed) mesh.instanceMatrix.needsUpdate = true;
      if (changed || mesh.count !== nextCount) dirty = true;
      mesh.count = nextCount;
    }
    return dirty;
  };
}

function prepareTentacles(creature) {
  const meshes = [];
  creature.traverse((object) => {
    const sourceName = object.userData.name ?? object.name;
    if (!/^(Membrane |08 Bioluminescent veins|09 Subsurface capillaries|10 Reflex at fin rims)/.test(sourceName)) return;
    object.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const position = mesh.geometry.attributes.position;
      const rest = new Float32Array(position.array);
      const amplitudes = new Float32Array(position.count);
      const phases = new Float32Array(position.count);
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i);
        const z = position.getZ(i);
        const radius = Math.hypot(x, z);
        const bend = Math.max(0, radius - 1.1);
        amplitudes[i] = .28 * bend ** 2;
        phases[i] = 2 * Math.atan2(z, x) - 3.2 * bend;
      }
      position.setUsage(DynamicDrawUsage);
      mesh.geometry.computeBoundingSphere();
      mesh.geometry.boundingSphere.radius += .9;
      meshes.push({ position, rest, amplitudes, phases });
    });
  });
  return (time) => {
    const waveClock = time / 430;
    for (const { position, rest, amplitudes, phases } of meshes) {
      for (let i = 0; i < position.count; i++) {
        const amplitude = amplitudes[i];
        if (!amplitude) continue;
        const phase = waveClock + phases[i];
        const sweep = amplitude * Math.cos(phase) / 2.3;
        const offset = i * 3;
        const x = rest[offset];
        const y = rest[offset + 1];
        const z = rest[offset + 2];
        position.setXYZ(i, x - z * sweep,
          y + amplitude * Math.sin(phase),
          z + x * sweep);
      }
      position.needsUpdate = true;
    }
  };
}

function createMatriarchModel(source) {
  const model = source.clone();
  const materials = new Map();
  function redMaterial(original) {
    if (materials.has(original)) return materials.get(original);
    const material = original.clone();
    material.onBeforeCompile = (shader) => {
      // Recolor the sampled pigment and emission while keeping the GLB's details and membrane alpha.
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `
          #include <common>
          vec3 matriarchRed(vec3 pigment) {
            float value = max(pigment.r, max(pigment.g, pigment.b));
            float heat = smoothstep(0.32, 1.0, value);
            return value * mix(vec3(1.30, 0.055, 0.031), vec3(1.15, 0.31, 0.15), heat);
          }
        `)
        .replace("#include <map_fragment>", `
          #include <map_fragment>
          diffuseColor.rgb = matriarchRed(diffuseColor.rgb);
        `)
        .replace("#include <emissivemap_fragment>", `
          #include <emissivemap_fragment>
          totalEmissiveRadiance = matriarchRed(totalEmissiveRadiance);
        `);
    };
    materials.set(original, material);
    return material;
  }
  model.traverse((part) => {
    if (!part.isMesh) return;
    part.material = Array.isArray(part.material) ? part.material.map(redMaterial) : redMaterial(part.material);
  });
  return model;
}

export async function createShipRenderer(spriteSize, {
  includeWorldModels = false, cameraHeight = 9.87, onReady, onContextLost, onContextRestored,
} = {}) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  if (!context) return null;

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.setClearColor(0, 0);
  const scene = new Scene();
  const alienModels = [];
  let matriarchModel;
  let animateTentacles;
  let requestedTrainingAlien = false;
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 1500);
  camera.position.set(0, cameraHeight * 60, 8 * 60);
  camera.lookAt(0, 0, 0);
  scene.add(new HemisphereLight(0xd7e5ff, 0x34415d, 1.8));

  for (const [color, intensity, x, y, z] of [
    [0xe4efff, 2.4, -3, 7, 1],
    [0xffd6b4, 1.0, 4, 3, -3],
    [0x8abfff, 0.65, 0, 3, 5],
  ]) {
    const light = new DirectionalLight(color, intensity);
    light.position.set(x, y, z);
    scene.add(light);
  }

  const units = SHIP_VIEW_SPAN / spriteSize;
  const weaponModels = createShipWeaponModels();
  const capsule = createCapsuleModel();
  const engineEffects = createEngineEffects();
  let droidEffects;
  const updateMissiles = createMissileModels(scene, units);
  const instances = [];
  let previousWidth = 0;
  let previousHeight = 0;
  let previousLeft = 0;
  let previousTop = 0;
  let previousRight = 0;
  let previousBottom = 0;
  let previousPixelsX = 0;
  let previousPixelsY = 0;
  let dirty = true;
  canvas.addEventListener("webglcontextlost", () => onContextLost?.());
  canvas.addEventListener("webglcontextrestored", () => {
    dirty = true;
    onContextRestored?.();
    onReady?.();
  });

  function loadOnDemand(url, prepare = (model) => model, fallbackUrl) {
    let request;
    let asset;
    function load() {
      request ??= loader.loadAsync(url)
        .catch((error) => {
          if (!fallbackUrl) throw error;
          return loader.loadAsync(fallbackUrl);
        })
        .then(({ scene: model }) => {
          asset = prepare(model);
          dirty = true;
          onReady?.();
          return asset;
        });
      return request;
    }
    function read() {
      if (!request) void load().catch(console.warn);
      return asset;
    }
    return { load, read };
  }

  const civilian = loadOnDemand(modelUrl);
  const pirate = loadOnDemand(pirateUrl);
  const security = loadOnDemand(securityUrl);
  const courier = loadOnDemand(courierUrl);
  const repairDroid = loadOnDemand(repairDroidUrl, (model) => {
    droidEffects = createRepairDroidEffects(scene, units, engineEffects);
    return model;
  });
  const asteroids = loadOnDemand(fieldAsteroidsUrl, (model) => createAsteroidBatches(scene, model, units), meteoriteUrl);
  function addStation(model, yaw) {
    model.rotation.y = yaw;
    model.visible = false;
    scene.add(model);
    return { model, top: new Box3().setFromObject(model).max.y };
  }
  const station = loadOnDemand(stationUrl, (model) => addStation(model, -.35));
  let stationData;
  let pirateStationData;
  let updateAsteroids;
  if (!includeWorldModels) await Promise.all([civilian.load(), courier.load()]);

  function shipSource({ model }) {
    if (model === STARTER_HULL) return capsule;
    if (model === PATROL_HULL) return security.read();
    if (model === "pirate") return pirate.read();
    return (model === COURIER_HULL ? courier : civilian).read();
  }

  function updateAlienModel(model, alien, width, height) {
    if (model.visible !== Boolean(alien)) dirty = true;
    model.visible = Boolean(alien);
    if (!alien) return;
    model.position.set((alien.x - width / 2) * units, 0,
      (alien.y - height / 2) * units / CAMERA_ELEVATION_SINE);
    model.rotation.y = alien.angle;
    const emergence = 1 - .56 * (1 - (alien.hatch ?? 1)) ** 3;
    model.scale.setScalar(alien.radius * units / 2.3 * emergence);
    dirty = true;
  }

  const draw = (entries, width, height, ratio, time, missiles = [], meteors = [], stations = [], region, aliens = []) => {
    if (context.isContextLost()) return null;
    const droidSource = entries.some(({ droid }) => droid) && repairDroid.read();
    droidEffects?.beginFrame();
    if (includeWorldModels && meteors.length) updateAsteroids ??= asteroids.read();
    const freight = stations.find(({ id }) => id === "freight-station");
    const pirateBase = stations.find(({ id }) => id === PIRATE_STATION_ID);
    if (includeWorldModels && freight) stationData ??= station.read();
    if (includeWorldModels && pirateBase) pirateStationData ??= addStation(createPirateStationModel().group, -.35);

    const left = region?.left ?? 0;
    const top = region?.top ?? 0;
    const right = region?.right ?? width;
    const bottom = region?.bottom ?? height;
    const pixelsX = Math.max(1, Math.round((right - left) * ratio));
    const pixelsY = Math.max(1, Math.round((bottom - top) * ratio));
    if (pixelsX !== previousPixelsX || pixelsY !== previousPixelsY) {
      previousPixelsX = pixelsX;
      previousPixelsY = pixelsY;
      renderer.setSize(pixelsX, pixelsY, false);
      dirty = true;
    }
    if (width !== previousWidth || height !== previousHeight ||
        left !== previousLeft || top !== previousTop || right !== previousRight || bottom !== previousBottom) {
      previousWidth = width;
      previousHeight = height;
      previousLeft = left;
      previousTop = top;
      previousRight = right;
      previousBottom = bottom;
      // Keep the same world-to-screen transform while trimming the empty part of the target.
      camera.left = (left - width / 2) * units;
      camera.right = (right - width / 2) * units;
      camera.top = (height / 2 - top) * units;
      camera.bottom = (height / 2 - bottom) * units;
      camera.updateProjectionMatrix();
      dirty = true;
    }

    while (instances.length < entries.length) {
      const group = new Group();
      const attitude = new Group();
      const hull = new Group();
      const mounts = WEAPON_MOUNTS.map(() => new Group());
      const jets = engineEffects.create();
      attitude.add(hull, jets, ...mounts);
      group.add(attitude);
      scene.add(group);
      instances.push({ group, attitude, hull, jets, mounts, idleBlend: 0, poseTime: undefined, mounted: WEAPON_MOUNTS.map(() => ""), source: null });
      dirty = true;
    }

    for (const [index, instance] of instances.entries()) {
      const { group, attitude, hull, jets, mounts, mounted } = instance;
      const entry = entries[index];
      const source = entry && shipSource(entry.sprite);
      if (group.visible !== Boolean(source)) {
        group.visible = Boolean(source);
        dirty = true;
      }
      const showDroid = source && droidSource && entry.droid;
      if (!showDroid && droidEffects?.hide(instance.droid)) dirty = true;
      if (!source) continue;
      if (engineEffects.update(jets, entry.sprite, time)) dirty = true;
      if (time !== undefined) {
        const idle = jets.visible ? 0 : 1;
        const elapsed = Math.max(0, time - (instance.poseTime ?? time - 16));
        instance.poseTime = time;
        const previous = instance.idleBlend;
        const step = elapsed * 0.005;
        instance.idleBlend += Math.max(-step, Math.min(step, idle - previous));
        const phase = time / 700 + index * 1.83;
        attitude.rotation.z = Math.sin(phase) * 0.063 * instance.idleBlend;
        attitude.rotation.x = Math.sin(phase * 0.76 + 0.6) * 0.031 * instance.idleBlend;
        attitude.position.y = Math.sin(phase * 1.2) * 0.065 * instance.idleBlend;
        if (previous || instance.idleBlend) dirty = true;
      }
      const isCapsule = entry.sprite.model === STARTER_HULL;
      if (instance.source !== source) {
        hull.clear();
        const model = source.clone();
        model.position.y = SHIP_HULL_Y;
        hull.add(model);
        for (const [slotIndex, mount] of mounts.entries()) {
          const { x, y, z } = weaponMount(entry.sprite.model, slotIndex);
          mount.position.set(x, y, z);
          mount.visible = isCapsule ? slotIndex === 2 :
            slotIndex !== 2 || (entry.sprite.model !== COURIER_HULL && entry.sprite.model !== PATROL_HULL);
          const socket = mount.getObjectByName("socket");
          if (socket) mount.remove(socket);
          const replacement = (isCapsule ? weaponModels.bellySocket : weaponModels.socket).clone();
          replacement.name = "socket";
          mount.add(replacement);
        }
        instance.source = source;
        dirty = true;
      }
      const equipped = WEAPON_MOUNTS.map(({ field }) => entry.sprite[field]);
      for (const [slotIndex, model] of equipped.entries()) {
        const next = Object.hasOwn(weaponModels.weapons, model) ? model : "";
        const mount = mounts[slotIndex];
        let weapon = mount.getObjectByName("weapon");
        if (mounted[slotIndex] !== next) {
          if (weapon) mount.remove(weapon);
          weapon = next ? weaponModels.weapons[next].clone() : undefined;
          if (weapon) {
            weapon.name = "weapon";
            mount.add(weapon);
          }
          mounted[slotIndex] = next;
          dirty = true;
        }
        const yaw = entry.aim?.[slotIndex]?.yaw ?? 0;
        if (weapon && weapon.rotation.y !== yaw) {
          weapon.rotation.y = yaw;
          dirty = true;
        }
      }
      const x = (entry.x - width / 2) * units;
      const z = (entry.y - height / 2) * units / CAMERA_ELEVATION_SINE;
      const yaw = shipYaw(entry.sprite.heading);
      if (group.position.x !== x || group.position.z !== z || group.rotation.y !== yaw) {
        group.position.set(x, 0, z);
        group.rotation.y = yaw;
        dirty = true;
      }
      if (showDroid) {
        instance.droid ??= droidEffects.create(droidSource);
        droidEffects.update(instance.droid, entry, hull, width, height, time);
        dirty = true;
      }
    }

    if (updateMissiles(missiles, width, height)) dirty = true;
    for (const [data, entry] of [[stationData, freight], [pirateStationData, pirateBase]]) {
      if (!data) continue;
      const { model: stationModel, top: stationTop } = data;
      if (stationModel.visible !== Boolean(entry)) dirty = true;
      stationModel.visible = Boolean(entry);
      if (entry) {
        const scale = entry.radius * units / 6.4;
        const elevation = -1.8 - stationTop * scale;
        // Shift along the camera axis to keep the lowered model aligned with its map position.
        const x = (entry.x - width / 2) * units;
        const z = (entry.y - height / 2) * units / CAMERA_ELEVATION_SINE + elevation * camera.position.z / camera.position.y;
        if (stationModel.position.x !== x || stationModel.position.z !== z || stationModel.scale.x !== scale) {
          stationModel.position.set(x, elevation, z);
          stationModel.scale.setScalar(scale);
          dirty = true;
        }
      }
    }
    if (updateAsteroids?.(meteors, width, height, ratio, time)) dirty = true;

    if (includeWorldModels && aliens.length && !requestedTrainingAlien) {
      requestedTrainingAlien = true;
      loader.loadAsync(trainingAlienUrl).then(({ scene: creature }) => {
        animateTentacles = prepareTentacles(creature);
        creature.visible = false;
        alienModels.push(creature);
        scene.add(creature);
        dirty = true;
        onReady?.();
      }).catch(console.warn);
    }
    if (alienModels.length) {
      const matriarch = aliens.find((alien) => alien.matriarch);
      const brood = matriarch ? aliens.filter((alien) => !alien.matriarch) : aliens;
      if (matriarch && !matriarchModel) {
        matriarchModel = createMatriarchModel(alienModels[0]);
        scene.add(matriarchModel);
      }
      if (matriarchModel) updateAlienModel(matriarchModel, matriarch, width, height);
      while (alienModels.length < brood.length) {
        const clone = alienModels[0].clone();
        alienModels.push(clone);
        scene.add(clone);
      }
      if (aliens.length) animateTentacles(time);
      for (const [index, model] of alienModels.entries()) {
        updateAlienModel(model, brood[index], width, height);
      }
    }

    if (dirty) {
      renderer.render(scene, camera);
      dirty = false;
    }
    return canvas;
  };
  return draw;
}
