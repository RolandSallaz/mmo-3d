import {
  Box3, DirectionalLight, Group, HemisphereLight, OrthographicCamera, Scene, WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import modelUrl from "./spaceship.glb?url";
import pirateUrl from "./pirate-ship.glb?url";
import meteoriteUrl from "./small-meteorite.glb?url";
import trainingAlienUrl from "../assets/abyssal-alien.glb?url";
import stationUrl from "./lumena-freight-station.glb?url";

import { CAMERA_ELEVATION_SINE, SHIP_HULL_Y, SHIP_VIEW_SPAN, shipYaw, weaponMount } from "../shared/ship-geometry.js";

import { WEAPON_MOUNTS } from "../shared/equipment.js";
import { STARTER_HULL } from "../shared/inventory.js";
import { createCapsuleModel } from "./capsule-model.js";
import { createMissileModels } from "./missile-model.js";
import { createEngineEffects } from "./engine-effect.js";
import { createShipWeaponModels } from "./ship-weapons.js";

export async function createShipRenderer(spriteSize, { includeWorldModels = false, cameraHeight = 9.87 } = {}) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  if (!context) return null;

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [civilian, pirate, meteorite, station] = await Promise.all([
    loader.loadAsync(modelUrl),
    loader.loadAsync(pirateUrl),
    includeWorldModels ? loader.loadAsync(meteoriteUrl) : null,
    includeWorldModels ? loader.loadAsync(stationUrl) : null,
  ]);
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.setClearColor(0, 0);
  const scene = new Scene();
  const rocks = [];
  let trainingAlien;
  let requestedTrainingAlien = false;
  const stationModel = station?.scene;
  const stationTop = stationModel ? new Box3().setFromObject(stationModel).max.y : 0;
  if (stationModel) {
    stationModel.visible = false;
    stationModel.rotation.y = -.35;
    scene.add(stationModel);
  }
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
  canvas.addEventListener("webglcontextrestored", () => { dirty = true; });

  const draw = (entries, width, height, ratio, time, missiles = [], meteors = [], stationEntry, region, alien) => {
    if (context.isContextLost()) return null;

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
      if (group.visible !== Boolean(entry)) {
        group.visible = Boolean(entry);
        dirty = true;
      }
      if (!entry) continue;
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
      const source = isCapsule ? capsule : entry.sprite.model === "pirate" ? pirate.scene : civilian.scene;
      if (instance.source !== source) {
        hull.clear();
        const model = source.clone();
        model.position.y = SHIP_HULL_Y;
        hull.add(model);
        for (const [slotIndex, mount] of mounts.entries()) {
          const { x, y, z } = weaponMount(entry.sprite.model, slotIndex);
          mount.position.set(x, y, z);
          mount.visible = !isCapsule || slotIndex === 2;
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
    }

    if (updateMissiles(missiles, width, height)) dirty = true;
    if (stationModel) {
      if (stationModel.visible !== Boolean(stationEntry)) dirty = true;
      stationModel.visible = Boolean(stationEntry);
      if (stationEntry) {
        const scale = stationEntry.radius * units / 6.4;
        const elevation = -1.8 - stationTop * scale;
        // Shift along the camera axis to keep the lowered model aligned with its map position.
        const x = (stationEntry.x - width / 2) * units;
        const z = (stationEntry.y - height / 2) * units / CAMERA_ELEVATION_SINE + elevation * camera.position.z / camera.position.y;
        if (stationModel.position.x !== x || stationModel.position.z !== z || stationModel.scale.x !== scale) {
          stationModel.position.set(x, elevation, z);
          stationModel.scale.setScalar(scale);
          dirty = true;
        }
      }
    }
    if (meteorite) {
      while (rocks.length < meteors.length) {
        const rock = meteorite.scene.clone();
        rocks.push(rock);
        scene.add(rock);
      }
      for (const [index, rock] of rocks.entries()) {
        const meteor = meteors[index];
        if (rock.visible !== Boolean(meteor)) dirty = true;
        rock.visible = Boolean(meteor);
        if (!meteor) continue;
        const phase = Number(meteor.id) * 1.9;
        rock.position.set((meteor.x - width / 2) * units, 0, (meteor.y - height / 2) * units / CAMERA_ELEVATION_SINE);
        const scale = meteor.radius * units;
        if (meteor.stretch) rock.scale.set(scale * meteor.stretch[0], scale * meteor.stretch[1], scale * meteor.stretch[2]);
        else rock.scale.setScalar(scale);
        if (meteor.rotation) rock.rotation.set(...meteor.rotation);
        else rock.rotation.set(.28 + Math.sin(time / 4100 + phase) * .16, time / 4600 + phase, -.23);
        dirty = true;
      }
    }

    if (includeWorldModels && alien && !requestedTrainingAlien) {
      requestedTrainingAlien = true;
      loader.loadAsync(trainingAlienUrl).then(({ scene: creature }) => {
        trainingAlien = creature;
        trainingAlien.visible = false;
        scene.add(trainingAlien);
        dirty = true;
      }).catch(console.warn);
    }
    if (trainingAlien) {
      if (trainingAlien.visible !== Boolean(alien)) dirty = true;
      trainingAlien.visible = Boolean(alien);
      if (alien) {
        trainingAlien.position.set((alien.x - width / 2) * units, 0,
          (alien.y - height / 2) * units / CAMERA_ELEVATION_SINE);
        trainingAlien.rotation.y = alien.angle;
        trainingAlien.scale.setScalar(alien.radius * units / 2.3);
        dirty = true;
      }
    }

    if (dirty) {
      renderer.render(scene, camera);
      dirty = false;
    }
    return canvas;
  };
  draw.hasTrainingAlien = () => Boolean(trainingAlien);
  return draw;
}
