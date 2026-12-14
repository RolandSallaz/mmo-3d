import { DirectionalLight, HemisphereLight, OrthographicCamera, Scene, WebGLRenderer } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import gateUrl from "./jump-gate.glb?url";

export async function renderJumpGateModels(tilt, gates) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true, preserveDrawingBuffer: true });
  if (!context) return null;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  try {
    renderer.setSize(512, 512, false);
    renderer.setClearColor(0, 0);
    const scene = new Scene();
    const { scene: gate } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(gateUrl);
    scene.add(gate);
    scene.add(new HemisphereLight(0xe4efff, 0x39455a, 1.8));
    const key = new DirectionalLight(0xffe1b7, 3.1);
    key.position.set(-4, 7, 5);
    scene.add(key);
    const camera = new OrthographicCamera(-6.9, 6.9, 6.9, -6.9, .1, 40);
    camera.position.z = 18;
    return new Map(gates.map(({ id, exitX, exitY }) => {
      const roll = Math.atan2(exitY, exitX);
      gate.rotation.set(0, tilt, -roll, "ZYX");
      renderer.render(scene, camera);
      const image = document.createElement("canvas");
      image.width = image.height = 512;
      image.getContext("2d").drawImage(canvas, 0, 0);
      return [id, image];
    }));
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
