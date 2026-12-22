import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, DirectionalLight, Group, HemisphereLight, Mesh,
  MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Points, PointsMaterial, Scene,
  SRGBColorSpace, TextureLoader, Vector3, WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createEngineEffects } from "./engine-effect.js";
import { CAMERA_ELEVATION_SINE, SHIP_HULL_Y } from "../shared/ship-geometry.js";
import scoutUrl from "./scout.glb?url";
import rocksUrl from "./field-asteroids.glb?url";
import planetUrl from "./spawn-planet.webp";

function wakeTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  ctx.globalCompositeOperation = "lighter";
  ctx.translate(0, 48);
  for (const [length, radius, opacity] of [[512, 5, 1], [320, 20, .65], [74, 47, .55]]) {
    ctx.save();
    ctx.scale(length, radius);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    glow.addColorStop(0, `rgba(132,246,255,${opacity})`);
    glow.addColorStop(.32, `rgba(23,146,255,${opacity * .75})`);
    glow.addColorStop(1, "rgba(0,79,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, -1, 1, 2);
    ctx.restore();
  }
  return new CanvasTexture(canvas);
}

export async function startFlight(signal) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [{ scene: ship }, { scene: field }, planetMap] = await Promise.all([
    loader.loadAsync(scoutUrl), loader.loadAsync(rocksUrl), new TextureLoader().loadAsync(planetUrl),
  ]);
  if (signal.aborted) return;

  const canvas = document.createElement("canvas");
  canvas.id = "registration-flight";
  canvas.setAttribute("aria-hidden", "true");
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) return;
  const renderer = new WebGLRenderer({ canvas, context });
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 5000);
  camera.position.z = 1600;

  const quad = new PlaneGeometry();
  function layer(map, z, additive = false) {
    map.colorSpace = SRGBColorSpace;
    const material = new MeshBasicMaterial({ map, transparent: true, depthWrite: false });
    if (additive) material.blending = AdditiveBlending;
    const mesh = new Mesh(quad, material);
    mesh.position.z = z;
    scene.add(mesh);
    return mesh;
  }
  const planet = layer(planetMap, -1100);
  planet.scale.set(1000, 1000, 1);
  // Stars share one position buffer per depth layer, with no full-screen
  // transparent textures to blend over the planet.
  const stars = [[980, 1, 24], [210, 1.6, 79], [42, 2.4, 212]].map(([count, size, speed]) => {
    const positions = new BufferAttribute(new Float32Array(count * 3), 3);
    const geometry = new BufferGeometry().setAttribute("position", positions);
    const material = new PointsMaterial({
      size, color: 0xc1dcff, transparent: true, opacity: size * .24, depthWrite: false,
    });
    const points = new Points(geometry, material);
    points.position.z = -1300;
    points.frustumCulled = false;
    scene.add(points);
    const seeds = Float32Array.from({ length: count * 2 }, () => Math.random());
    return { positions, seeds, speed, material, size };
  });

  // The flight camera is tilted. Keep the sky in screen coordinates and
  // apply the same view rotation to the hull, its engines and the lights.
  const rig = new Group();
  rig.rotation.x = Math.asin(CAMERA_ELEVATION_SINE);
  scene.add(rig, new HemisphereLight(0xd7e5ff, 0x34415d, 1.45));
  for (const [color, power, x, y, z] of [
    [0xe4efff, 2.4, -3, 7, 1], [0xffd6b4, 1.3, 4, 3, -3], [0x8abfff, .65, 0, 3, 5],
  ]) {
    const light = new DirectionalLight(color, power);
    light.position.set(x, y, z);
    rig.add(light);
  }
  const hull = new Group();
  const effects = createEngineEffects();
  const jets = effects.create();
  const thrust = { thrustUntil: Infinity };
  ship.position.y = SHIP_HULL_Y;
  hull.add(ship, jets);
  hull.scale.setScalar(148);
  scene.add(hull);
  const plume = wakeTexture();
  const wakes = jets.children.map(() => layer(plume, 0, true));
  const rocks = Array.from({ length: 15 }, (_, i) => {
    const mesh = field.getObjectByName("Far_" + (1 + i % 3)).clone();
    const radius = 14 + (i * 29 % 70);
    mesh.geometry.computeBoundingSphere();
    mesh.scale.setScalar(radius / mesh.geometry.boundingSphere.radius);
    mesh.rotation.set(i, i * .7, i * .41);
    mesh.material = mesh.material.clone();
    mesh.material.color.multiplyScalar(.44);
    scene.add(mesh);
    return { mesh, speed: 48 + radius * 1.8 };
  });

  let width, height, frame, previous, time = 0;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio, 1.6, 1600 / w, 1080 / h);
    renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false);
    height = Math.max(1350, 1580 * h / w);
    width = height * w / h;
    camera.left = -width / 2;
    camera.right = width / 2;
    camera.top = height / 2;
    camera.bottom = -height / 2;
    camera.updateProjectionMatrix();
    for (const { material, size } of stars) material.size = Math.max(1, size * ratio);
  }

  const nozzle = new Vector3();
  function draw(now) {
    frame = requestAnimationFrame(draw);
    if (!width || (previous && now - previous < 1000 / 60 - 1)) return;
    time += Math.min(.05, (now - (previous ?? now)) / 1000);
    previous = now;
    const bank = Math.sin(time * .94);
    const yaw = -.85 + .032 * Math.sin(time * .68);
    const slope = CAMERA_ELEVATION_SINE / Math.tan(-yaw);
    hull.rotation.set(rig.rotation.x, yaw, .13 * bank);
    hull.position.set(width * .21 + 32 * Math.sin(time * .73), height * .05 + 24 * bank, 450);
    planet.position.set(width * .36 - 28 * Math.sin(time * .09), height * .33 + 16 * Math.sin(time * .12), -1100);
    effects.update(jets, thrust, time * 1000);
    hull.updateMatrixWorld();
    for (const [i, wake] of wakes.entries()) {
      nozzle.setFromMatrixPosition(jets.children[i].matrixWorld);
      const length = 865 + 47 * Math.sin(time * 7 + i);
      wake.rotation.z = Math.PI + Math.atan(slope);
      wake.scale.set(length, 156, 1);
      wake.position.copy(nozzle);
      wake.translateX(length / 2);
      wake.position.z -= 15;
    }
    for (const { positions, seeds, speed } of stars) {
      const drift = time * speed;
      for (let i = 0; i < positions.count; i++) {
        positions.setXY(i, width / 2 - (seeds[2*i] * width + drift) % width,
          height / 2 - (seeds[2*i+1] * height + drift * .68) % height);
      }
      positions.needsUpdate = true;
    }
    for (const [i, { mesh, speed }] of rocks.entries()) {
      const span = width + 220;
      const x = span / 2 - (time * speed + i * .618 * span) % span;
      const y = (height + 220) * ((i * .277 + .46) % 1 - .5) + x * .68;
      mesh.position.set(x, y, -630);
      mesh.rotation.z = i + time * .13;
    }
    renderer.render(scene, camera);
  }
  const observer = new ResizeObserver(resize);
  function stop() {
    if (!canvas.isConnected) return;
    cancelAnimationFrame(frame);
    observer.disconnect();
    canvas.remove();
    renderer.dispose();
    if (!context.isContextLost()) renderer.forceContextLoss();
  }
  signal.addEventListener("abort", stop, { once: true });
  canvas.addEventListener("webglcontextlost", stop, { once: true });
  document.body.append(canvas);
  observer.observe(canvas);
  resize();
  draw(performance.now());
}
