import { createFauna } from "./fauna.js";
import { CRYONITE, FROST_HEART } from "../shared/cryonite.js";
import frostHeartUrl from "../assets/frost-heart.glb?url";
import cryoniteUrl from "../assets/cryonite.glb?url";
import { createVegaModel } from "./vega-model.js";
import { createCompactHulls, createHullPool, freezeLocal } from "./fleet-hulls.js";
import { createFlightHulls } from "./flight-hulls.js";
import { createFleetSlots } from "./fleet-slots.js";
import { createFleetBatches } from "./fleet-batches.js";
import { batchParts } from "./batch-parts.js";
import {
  AnimationMixer, Color, Box3, BoxGeometry, Mesh, MeshStandardMaterial, DirectionalLight, DynamicDrawUsage, Group, HemisphereLight, InstancedMesh, Object3D, OrthographicCamera,
  Scene, WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import courierUrl from "./courier-02.glb?url";
import modelUrl from "./spaceship.glb?url";
import scoutUrl from "./scout.glb?url";
import pirateUrl from "./pirate-ship.glb?url";
import securityUrl from "./security-ship.glb?url";
import meteoriteUrl from "./small-meteorite.glb?url";
import fieldAsteroidsUrl from "./field-asteroids.glb?url";
import trainingAlienUrl from "../assets/abyssal-alien.glb?url";
import stationUrl from "./lumena-freight-station.glb?url";
import repairDroidUrl from "../assets/repair-droid.glb?url";

import {
  CAMERA_ELEVATION_SINE, PATROL_HULL, SHIP_VIEW_SPAN, shipYaw, weaponMount,
} from "../shared/ship-geometry.js";

import { prewarmShield } from "./shield-effect.js";
import { SHIELD_MODELS, WEAPON_MOUNTS } from "../shared/equipment.js";
import { COURIER_HULL, STARTER_HULL } from "../shared/inventory.js";
import { PIRATE_STATION_ID } from "../shared/world.js";
import { createCapsuleModel } from "./capsule-model.js";
import { createMissileModels } from "./missile-model.js";
import { createEngineWakes } from "./engine-wakes.js";
import { createEngineEffects } from "./engine-effect.js";
import { createShipWeaponModels, mountedCopy } from "./ship-weapons.js";
import { createPirateStationModel } from "./pirate-station-model.js";
import { createRepairDroidEffects } from "./repair-droid-effects.js";

const flightUrls = import.meta.glob("./lod/*.glb", { query: "?url", import: "default", eager: true });

// Orthographic projection: zoom and render resolution determine the pixel footprint.
function detailLevel(pixels) {
  return pixels < 55 ? 2 : pixels < 140 ? 1 : 0;
}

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

  return (meteors, width, height, ratio, time, nearRadius = 38) => {
    for (const batch of batches) {
      batch.nextCount = 0;
      batch.changed = false;
    }
    for (const meteor of meteors) {
      const id = Math.abs(Number(meteor.id)) || 0;
      const variant = variants[id % variants.length];
      const batch = meteor.radius * ratio >= nearRadius ? variant.near : variant.far;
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
  let lastTime = -Infinity;
  return (time, interval = 0) => {
    if (time - lastTime < interval - 1) return;
    lastTime = time;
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
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 1500);
  camera.position.set(0, cameraHeight * 60, 8 * 60);
  camera.lookAt(0, 0, 0);
  scene.add(new HemisphereLight(0xd7e5ff, 0x34415d, 1.8));

  const sunlight = new DirectionalLight(0xe4efff, 2.4);
  let litBy;
  sunlight.position.set(-3, 7, 1);
  scene.add(sunlight);
  for (const [color, intensity, x, y, z] of [
    [0xffd6b4, 1.0, 4, 3, -3],
    [0x8abfff, 0.65, 0, 3, 5],
  ]) {
    const light = new DirectionalLight(color, intensity);
    light.position.set(x, y, z);
    scene.add(light);
  }

  const units = SHIP_VIEW_SPAN / spriteSize;
  // Pull the pilot and its drone together along the orthographic view axis.
  // This clears even large asteroids without moving their projected positions.
  const pilotOffset = camera.position.clone().normalize().multiplyScalar(256 * units);
  const weaponModels = createShipWeaponModels();
  const capsule = createCapsuleModel();
  const engineEffects = createEngineEffects();
  let wakes;
  // Reserve the shared welding light before compiling flight materials.
  // Adding it during the first repair would invalidate every lit program.
  const droidEffects = includeWorldModels ? createRepairDroidEffects(scene, units, engineEffects) : undefined;
  const updateMissiles = createMissileModels(scene, units);
  const compactHull = createCompactHulls();
  const flightHulls = includeWorldModels && createFlightHulls(scene);
  const hullPool = createHullPool();
  const { slots: instances, assign, reserve } = createFleetSlots(() => {
    const group = new Group();
    const attitude = new Group();
    const hull = new Group();
    freezeLocal(hull);
    const mounts = WEAPON_MOUNTS.map(() => new Group());
    const jets = engineEffects.create();
    freezeLocal(jets);
    freezeLocal(attitude);
    attitude.add(hull, jets, ...mounts);
    group.add(attitude);
    group.visible = false;
    return { group, attitude, hull, jets, mounts, idleBlend: 0, poseTime: undefined,
      mountCache: mounts.map(() => new Map()), sockets: [], weapons: [], source: null };
  });
  const fleet = includeWorldModels ? createFleetBatches(scene) : undefined;
  if (fleet) scene.onBeforeRender = () => fleet.prepare(instances);
  let previousWidth = 0;
  let previousHeight = 0;
  let previousLeft = 0;
  let previousTop = 0;
  let previousRight = 0;
  let previousBottom = 0;
  let previousPixelsX = 0;
  let previousPixelsY = 0;
  let dirty = true;
  let poseFrame = -Infinity;
  canvas.addEventListener("webglcontextlost", () => onContextLost?.());
  canvas.addEventListener("webglcontextrestored", () => {
    dirty = true;
    requested.clear();
    reserved.clear();
    scheduleWarmup();
    onContextRestored?.();
    onReady?.();
  });

  // Prioritize local models. Serial idle tasks keep
  // compilation and decoding off the first frame of a new encounter.
  const pending = new Set();
  const requested = new Set();
  let warming = false;
  function warm(task) {
    if (requested.has(task)) return;
    requested.add(task);
    pending.add(task);
    scheduleWarmup();
  }
  function scheduleWarmup() {
    if (warming || !pending.size || context.isContextLost()) return;
    warming = true;
    const run = async () => {
      const task = pending.values().next().value;
      pending.delete(task);
      try {
        if (!context.isContextLost()) await task();
      } catch (error) {
        console.warn("Model warmup", error);
      } finally {
        warming = false;
        scheduleWarmup();
      }
    };
    if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 1500 });
    else setTimeout(run, 80);
  }
  const compile = model => renderer.extensions.has("KHR_parallel_shader_compile")
    ? renderer.compileAsync(model, camera, scene)
    : renderer.compile(model, camera, scene);
  // Three defers uniform reflection until the first draw, even after
  // compileAsync has linked the program. Resolve it in the same idle job.
  async function prepareProgram(model) {
    await compile(model);
    if (context.isContextLost()) return;
    model.traverse(part => {
      if (part.material && !Array.isArray(part.material)) {
        renderer.properties.get(part.material).currentProgram?.getUniforms();
      }
    });
  }
  const warmCapsule = () => prepareProgram(capsule);
  const warmWakes = () => (wakes ??= createEngineWakes(scene)).prewarm(prepareProgram);

  function loadOnDemand(url, prepare = (model) => model, fallbackUrl, configure) {
    let request;
    let asset;
    function load(preload = false) {
      request ??= loader.loadAsync(url)
        .catch((error) => {
          if (!fallbackUrl) throw error;
          return loader.loadAsync(fallbackUrl);
        })
        .then(async ({ scene: model, animations }) => {
          configure?.(model);
          if (preload && !context.isContextLost()) {
            try { await prepareProgram(model); } catch (error) { console.warn("Shader warmup", error); }
          }
          asset = prepare(model, animations);
          dirty = true;
          onReady?.();
          return asset;
        }).catch(error => {
          if (preload) request = undefined;
          throw error;
        });
      return request;
    }
    function read() {
      if (!request) void load().catch(console.warn);
      return asset;
    }
    return { load, read, peek: () => asset, preload: () => load(true) };
  }

  function levels(name, original, prepare) {
    const full = loadOnDemand(original, prepare);
    const lods = name === "pirate-ship" ? [1, 2, 3] : [1, 2];
    const assets = [full, ...lods.map(level =>
      loadOnDemand(flightUrls[`./lod/${name}-${level}.glb`], prepare, original))];
    let last;
    return {
      load: full.load,
      preload: assets[1].preload,
      loadLevel: level => assets[level].load(),
      ready: level => assets[level].peek(),
      read(level) {
        // Keep the previous mesh visible until the new level is decoded.
        last = assets[level].read() ?? last;
        return last;
      },
    };
  }

  const civilian = loadOnDemand(modelUrl);
  const scout = loadOnDemand(scoutUrl, undefined, modelUrl);
  const pirate = levels("pirate-ship", pirateUrl);
  const security = levels("security-ship", securityUrl);
  const courier = levels("courier-02", courierUrl);
  const alienPools = [];
  const fauna = createFauna(scene, loadOnDemand, units);
  const swimmers = [], hearts = [];
  const iceTint = new Color(0x219fff);
  const rageTint = new Color(0xe47dff);
  function swimmerFactory(instances) {
    return (model, [clip]) => index => {
      if (instances[index]) return instances[index];
      const body = model.clone();
      const mixer = new AnimationMixer(body);
      mixer.clipAction(clip).play();
      // The light belongs to the creature. Varying the scene's light count
      // would recompile shaders for every hull and asteroid in view.
      const glow = new Map();
      body.traverse(mesh => {
        if (!mesh.isMesh) return;
        const source = mesh.material;
        if (!source.emissive || !/Pulse|Subdermal|Frosted membrane|Aurora glass|Tendril/.test(source.name)) return;
        if (!glow.has(source)) {
          const material = source.clone();
          const strength = /Pulse|Subdermal/.test(source.name) ? .35 : /Tendril/.test(source.name) ? .085 : .22;
          glow.set(source, { material, strength });
        }
        mesh.material = glow.get(source).material;
      });
      const root = new Group();
      root.add(body);
      const channels = Array.from(glow, ([source, { material, strength }]) => ({
        base: source.emissive, color: material.emissive, strength,
      }));
      return instances[index] = { root, body, mixer, channels };
    };
  }
  const cryonite = loadOnDemand(cryoniteUrl, swimmerFactory(swimmers));
  const frostHeart = loadOnDemand(frostHeartUrl, swimmerFactory(hearts));
  const noctils = levels("abyssal-alien", trainingAlienUrl, source => {
    const pool = { source, animate: prepareTentacles(source), models: [], count: 0 };
    alienPools.push(pool);
    return pool;
  });
  const repairDroid = loadOnDemand(repairDroidUrl);
  async function compileInstances(...parts) {
    // Instancing uses a different shader variant from the source mesh.
    const samples = new Group();
    for (const { geometry, material } of parts) samples.add(new InstancedMesh(geometry, material, 1));
    try { await prepareProgram(samples); } finally {
      for (const batch of samples.children) batch.dispose();
    }
  }
  const warmEquipment = () => compileInstances(weaponModels.compact.pulse,
    weaponModels.socket.children[0], engineEffects.create().children[0]);
  let readyDroid;
  async function warmDroid() {
    const model = await repairDroid.preload();
    const droid = readyDroid ??= droidEffects.create(model);
    droidEffects.hide(droid);
    await prepareProgram(droid.effects);
    await compileInstances(model.getObjectByName("RepairDroidGeometry"));
  }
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
  function pirateDock() {
    return pirateStationData ??= addStation(createPirateStationModel().group, -.35);
  }
  const warmPirateDock = () => prepareProgram(pirateDock().model);
  let updateAsteroids;
  if (!includeWorldModels) await Promise.all([civilian.load(), courier.load(), scout.load()]);

  // Share the scout airframe and its sockets, but cache a separate source per variant.
  const variants = new Map();
  function variant(model) {
    if (variants.has(model)) return variants.get(model);
    const base = civilian.read();
    if (!base) return;
    const frame = new Group();
    frame.add(base.clone());
    const freighter = model === "atlasFreighter";
    const accent = new MeshStandardMaterial({ color: freighter ? 0xf59935 : 0x4abde6, metalness: .36 });
    const graphite = new MeshStandardMaterial({ color: 0x394659, metalness: .53 });
    const box = new BoxGeometry();
    function part(material, x, y, z, width, height, length, yaw = 0) {
      const mesh = new Mesh(box, material);
      mesh.position.set(x, y, z);
      mesh.scale.set(width, height, length);
      mesh.rotation.y = yaw;
      frame.add(mesh);
    }
    for (const side of [-1, 1]) {
      if (freighter) {
        part(graphite, side * 1.08, .28, .02, .87, .77, 2.67);
        for (const z of [-.84, 0, .84]) part(accent, side * 1.08, .35, z, .91, .82, .67);
      } else {
        part(graphite, side * 1.04, .36, -.16, .43, .23, 2.68, side * .51);
        part(accent, side * 1.04, .49, -.16, .16, .06, 2.61, side * .51);
        part(accent, side * .71, .62, 1.32, .09, .79, .76, side * .22);
      }
    }
    batchParts(frame);
    variants.set(model, frame);
    return frame;
  }

  let vega;
  function hullLevels(model) {
    if (model === PATROL_HULL) return security;
    if (model === "pirate") return pirate;
    if (model === COURIER_HULL) return courier;
  }

  function shipSource(model, level, focused = false) {
    // Keep the lightweight airframe while loading and for distant fleets.
    if (model === "scout" && (level === 0 || (focused && level === 1))) {
      return scout.read() ?? civilian.read();
    }
    if (model === "vega") return vega ??= createVegaModel();
    if (model === "falcon" || model === "atlasFreighter") return variant(model);
    if (model === STARTER_HULL) return capsule;
    return (hullLevels(model) ?? civilian).read(level);
  }

  // The network interest area extends past the camera. Prepare actual hull
  // copies there, before the first frame that needs the entire fleet.
  const reserved = new Map();
  let slotGoal = 0;
  function prepareSlot(slot) {
    for (let i = 0; i < slot.mountCache.length; i++) {
      const cache = slot.mountCache[i];
      mountedCopy(cache, weaponModels.socket);
      if (i < 2) mountedCopy(cache, weaponModels.compact.pulse);
    }
  }
  function reserveSlots() {
    if (reserve(slotGoal, prepareSlot)) pending.add(reserveSlots);
  }
  function reserveHulls(model, count, level) {
    const distant = level > 1;
    const limit = Math.min(count, distant ? 32 : 6);
    const key = model + ":" + level;
    if (limit <= (reserved.get(key) ?? 0)) return;
    reserved.set(key, limit);
    pending.add(async () => {
      if (reserved.get(key) !== limit) return;
      const levels = hullLevels(model);
      if (levels) await (distant ? levels.loadLevel(level) : levels.preload());
      else if (model !== STARTER_HULL && model !== "vega") await civilian.preload();
      const source = shipSource(model, level);
      if (!source) return;
      const template = distant ? compactHull(source) : source;
      if (distant && flightHulls) {
        await prepareProgram(flightHulls.prepare(template).mesh);
      } else hullPool.reserve(template, limit);
    });
    scheduleWarmup();
  }

  function hideSwimmers(pool, used) {
    for (let i = used; i < pool.length && pool[i].root.parent; i++) {
      pool[i].root.removeFromParent();
      dirty = true;
    }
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

  const draw = (entries, width, height, ratio, time, missiles = [], meteors = [], stations = [], region, aliens = [],
    quality, star, observer, pressure = 0, modelScale = 1) => {
    draw.calls = draw.triangles = 0;
    draw.hasLocalHull = false;
    if (context.isContextLost()) return null;
    if (star) {
      // Keep some overhead light on the hull while the key light follows the nearest star.
      const dx = star.x - observer.x;
      const dz = (star.y - observer.y) / CAMERA_ELEVATION_SINE;
      const scale = 5 / Math.max(1, Math.hypot(dx, dz));
      if (litBy !== star.id || Math.abs(sunlight.position.x - dx * scale) > .035 ||
          Math.abs(sunlight.position.z - dz * scale) > .035) {
        sunlight.position.set(dx * scale, 6, dz * scale);
        if (litBy !== star.id) sunlight.color.setHex(star.id === "nival" ? 0xb9dbff : star.id === "saffron" ? 0xffcb93 : 0xfff2df);
        litBy = star.id;
        dirty = true;
      }
    }
    const droidSource = droidEffects && entries.some(({ droid }) => droid) && repairDroid.read();
    droidEffects?.beginFrame();
    if (includeWorldModels && meteors.length) updateAsteroids ??= asteroids.read();
    const freight = stations.find(({ id }) => id === "freight-station" || id.startsWith("station:"));
    const pirateBase = stations.find(({ id }) => id === PIRATE_STATION_ID);
    if (includeWorldModels && freight) stationData ??= station.read();
    if (includeWorldModels && pirateBase) pirateDock();

    const left = region?.left ?? 0;
    const top = region?.top ?? 0;
    const right = region?.right ?? width;
    const bottom = region?.bottom ?? height;
    if (wakes?.commit(left, top, right - left, bottom - top)) dirty = true;
    // Scale only the raster target. World-space projection, LOD selection
    // and HUD coordinates always use the original camera and pixel ratio.
    const pixelRatio = Math.min(ratio, Math.max(.6, ratio * modelScale));
    const pixelsX = Math.max(1, Math.round((right - left) * pixelRatio));
    const pixelsY = Math.max(1, Math.round((bottom - top) * pixelRatio));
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

    const shipLevel = includeWorldModels ? detailLevel(spriteSize * ratio) : 0;
    // Keep the pilot at its normal zoom LOD. Under sustained load simplify
    // the other hulls and fauna first, then coarsen the asteroid threshold.
    const remoteLevel = Math.min(2, shipLevel + pressure);
    assign(entries);

    // Limit only cosmetic motion. Positions, aim and heading always use live values.
    const poseMs = quality?.poseMs ?? 0;
    const animate = time !== undefined && (time - poseFrame >= poseMs - 1 || time < poseFrame);
    if (animate) poseFrame = time;
    for (const [index, instance] of instances.entries()) {
      const { group, attitude, hull, jets, mounts, mountCache } = instance;
      const entry = instance.entry;
      const level = entry?.sprite.local || entry?.focus ? shipLevel :
        entry?.distant ? (entry.farPirate ? 3 : 2) : remoteLevel;
      const compact = entry?.distant && !entry.focus && !entry.sprite.local;
      const original = entry && shipSource(entry.sprite.model, level, entry.sprite.local || entry.focus);
      // Do not bake the temporary, potentially full-resolution fallback
      // while the far LOD is still loading.
      const levels = compact && hullLevels(entry.sprite.model);
      const source = compact && original && (!levels || levels.ready(level) === original)
        ? compactHull(original) : original;
      if (group.visible !== Boolean(source)) {
        group.visible = Boolean(source);
        // Keep pooled hulls for reuse without updating offscreen matrices.
        if (source) scene.add(group);
        else group.removeFromParent();
        dirty = true;
      }
      const showDroid = source && droidSource && entry.droid && !entry.droid.simple;
      if (source && droidSource && entry.droid?.simple) droidEffects.addCompact(droidSource, entry, width, height);
      if (!showDroid && droidEffects?.hide(instance.droid)) dirty = true;
      if (!source) continue;
      instance.local = entry.sprite.local;
      const offset = instance.local ? pilotOffset : undefined;
      if (offset) draw.hasLocalHull = true;
      const poseDue = animate && (!entry.distant || time - (instance.poseTime ?? -Infinity) >= 100);
      if (engineEffects.update(jets, entry.sprite, time, poseDue || instance.source !== source, compact)) dirty = true;
      if (poseDue) {
        const idle = jets.visible ? 0 : 1;
        const elapsed = Math.max(0, time - (instance.poseTime ?? time - 16));
        instance.poseTime = time;
        const previous = instance.idleBlend;
        const step = elapsed * 0.005;
        instance.idleBlend += Math.max(-step, Math.min(step, idle - previous));
        const phase = time / 700 + index * 1.83;
        if (previous || instance.idleBlend) {
          attitude.rotation.set(Math.sin(phase * .76 + .6) * .031 * instance.idleBlend, 0,
            Math.sin(phase) * .063 * instance.idleBlend);
          attitude.position.y = Math.sin(phase * 1.2) * .065 * instance.idleBlend;
          attitude.updateMatrix();
          dirty = true;
        }
      }
      const isCapsule = entry.sprite.model === STARTER_HULL;
      const slot = flightHulls && compact && source !== original && !showDroid
        ? flightHulls.reserve(source) : -1;
      const packed = slot >= 0;
      if (instance.source !== source || instance.packed !== packed) {
        fleet?.invalidate(group);
        if (instance.source && !instance.packed) hullPool.release(instance.source, hull.children[0]);
        hull.clear();
        instance.packed = packed;
        if (!packed) hull.add(hullPool.take(source));
        for (const [slotIndex, mount] of mounts.entries()) {
          const { x, y, z } = weaponMount(entry.sprite.model, slotIndex);
          mount.position.set(x, y, z);
          mount.updateMatrix();
          mount.matrixAutoUpdate = false;
          mount.visible = isCapsule ? slotIndex === 2 :
            slotIndex !== 2 || (entry.sprite.model !== COURIER_HULL && entry.sprite.model !== PATROL_HULL);
        }
        instance.source = source;
        dirty = true;
      }
      const catalog = compact ? weaponModels.compact : weaponModels.weapons;
      for (let slotIndex = 0; slotIndex < WEAPON_MOUNTS.length; slotIndex++) {
        const mount = mounts[slotIndex];
        if (!mount.visible) continue;
        const model = entry.sprite[WEAPON_MOUNTS[slotIndex].field];
        const cache = mountCache[slotIndex];
        const weapon = Object.hasOwn(catalog, model) ? mountedCopy(cache, catalog[model]) : undefined;
        const socket = compact && weapon ? undefined :
          mountedCopy(cache, isCapsule ? weaponModels.bellySocket : weaponModels.socket);
        if (weapon !== instance.weapons[slotIndex] || socket !== instance.sockets[slotIndex]) {
          fleet?.invalidate(group);
          mount.clear();
          if (socket) mount.add(socket);
          if (weapon) mount.add(weapon);
          instance.sockets[slotIndex] = socket;
          instance.weapons[slotIndex] = weapon;
          dirty = true;
        }
        const yaw = entry.aim?.[slotIndex]?.yaw ?? 0;
        if (weapon && weapon.rotation.y !== yaw) {
          weapon.rotation.y = yaw;
          dirty = true;
        }
      }
      const x = (entry.x - width / 2) * units;
      const y = offset?.y ?? 0;
      const z = (entry.y - height / 2) * units / CAMERA_ELEVATION_SINE + (offset?.z ?? 0);
      const yaw = shipYaw(entry.sprite.heading);
      if (group.position.x !== x || group.position.y !== y || group.position.z !== z || group.rotation.y !== yaw) {
        group.position.set(x, y, z);
        group.rotation.y = yaw;
        dirty = true;
      }
      if (packed) flightHulls.set(source, slot, group, attitude);
      if (showDroid) {
        if (!instance.droid) {
          instance.droid = readyDroid ?? droidEffects.create(droidSource);
          readyDroid = undefined;
        }
        droidEffects.update(instance.droid, entry, hull, width, height, time, offset);
        dirty = true;
      }
    }

    if (flightHulls) flightHulls.commit();
    if (droidEffects?.finishFrame()) dirty = true;
    if (updateMissiles(missiles, width, height, ratio)) dirty = true;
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
    if (updateAsteroids?.(meteors, width, height, ratio, time, (quality?.nearRadius ?? 38) * (1 + pressure * .6))) dirty = true;

    for (const pool of alienPools) {
      pool.count = 0;
      pool.boss = undefined;
    }
    let swimming = 0, heartCount = 0;
    if (includeWorldModels) {
      for (const alien of aliens) {
        if (alien.variant) {
          fauna.draw(alien, width, height, time);
          continue;
        }
        if (alien.cryonite) {
          const swimmer = alien.heart ? frostHeart.read()?.(heartCount++) : cryonite.read()?.(swimming++);
          if (swimmer) {
            const { root, body, mixer, channels } = swimmer;
            if (!root.parent) scene.add(root);
            dirty = true;
            root.position.set((alien.x - width / 2) * units, 0,
              (alien.y - height / 2) * units / CAMERA_ELEVATION_SINE);
            root.scale.setScalar(alien.radius * units / (alien.heart ? 2.58 : 1.86));
            body.rotation.set(-.73, 0, .12 * Math.sin(alien.phase * 2 * Math.PI) - .16);
            mixer.setTime(1 / 24 + 2.5 * alien.phase);
            const enraged = alien.heart && alien.hp <= alien.maxHp / 2;
            const pulse = alien.charging ? 3 : .42 + 1.5 * Math.exp(-((alien.phase - .25) ** 2) / .016);
            for (const { base, color, strength } of channels) {
              color.copy(enraged ? rageTint : iceTint).multiplyScalar(pulse * strength).add(base);
            }
          }
          continue;
        }
        const pool = noctils.read(Math.min(2, detailLevel(2 * alien.radius * ratio) + pressure));
        if (!pool) continue;
        if (alien.matriarch) {
          pool.boss = alien;
          if (!pool.matriarch) {
            pool.matriarch = createMatriarchModel(pool.source);
            scene.add(pool.matriarch);
          }
          continue;
        }
        if (pool.count === pool.models.length) {
          const clone = pool.count ? pool.source.clone() : pool.source;
          pool.models.push(clone);
          scene.add(clone);
        }
        updateAlienModel(pool.models[pool.count++], alien, width, height);
      }
    }
    if (fauna.finish()) dirty = true;
    hideSwimmers(hearts, heartCount);
    hideSwimmers(swimmers, swimming);
    for (const pool of alienPools) {
      if (pool.matriarch) updateAlienModel(pool.matriarch, pool.boss, width, height);
      if (pool.count || pool.boss) pool.animate(time, quality?.tentacleMs);
      for (let i = pool.count; i < pool.models.length; i++) {
        updateAlienModel(pool.models[i], undefined, width, height);
      }
    }

    if (dirty) {
      try {
        renderer.render(scene, camera);
        draw.calls = renderer.info.render.calls;
        draw.triangles = renderer.info.render.triangles;
        dirty = false;
      } finally {
        if (fleet) fleet.restore();
      }
    }
    return canvas;
  };
  draw.beginWakes = () => {
    if (context.isContextLost()) return;
    wakes ??= createEngineWakes(scene);
    return wakes.reset();
  };
  draw.prewarmSector = (sector, iceSites) => {
    if (!sector) return;
    if (sector.kind === "hunt") warm(fauna.preload(sector.species));
    if (sector.heatRadius) warm(station.preload);
    if (sector.kind === "pirate") warm(warmPirateDock);
    if (sector.fieldId && sector.kind !== "hunt") warm(asteroids.preload);
    if (sector.noctils) warm(noctils.preload);
    for (const site of iceSites.values()) {
      if (site.sector === sector.id) warm(site.kind === FROST_HEART ? frostHeart.preload : cryonite.preload);
    }
  };
  draw.prewarm = (pilot, players, aliens, rocks, sector) => {
    warm(warmCapsule);
    warm(warmWakes);
    if (pilot.model === COURIER_HULL) warm(courier.preload);
    else if (pilot.model !== STARTER_HULL) warm(civilian.preload);
    if (sector?.heatRadius) warm(station.preload);
    if (sector?.kind === "hunt") warm(fauna.preload(sector.species));
    if (sector?.kind === "pirate") warm(warmPirateDock);
    const counts = new Map();
    let total = 0;
    for (const player of players.values()) {
      if (player.shieldModel) prewarmShield(SHIELD_MODELS[player.shieldModel]);
      if (player.repairDroid) warm(warmDroid);
      if (player === pilot) continue;
      counts.set(player.model, (counts.get(player.model) ?? 0) + 1);
      total++;
    }
    if (total >= 3) {
      warm(warmEquipment);
      const goal = Math.min(80, total + 1);
      if (goal > slotGoal) {
        slotGoal = goal;
        pending.add(reserveSlots);
        scheduleWarmup();
      }
    }
    for (const [model, count] of counts) {
      if (total >= 9) {
        if (model === "pirate") reserveHulls(model, count, 3);
        reserveHulls(model, count, 2);
      }
      reserveHulls(model, count, 1);
    }
    if (rocks?.size || (sector?.fieldId && sector.kind !== "hunt")) warm(asteroids.preload);
    for (const alien of aliens.values()) {
      if (alien.kind === CRYONITE) warm(cryonite.preload);
      else if (alien.kind === FROST_HEART) warm(frostHeart.preload);
      else if (sector?.kind !== "hunt") warm(noctils.preload);
    }
  };
  return draw;
}
