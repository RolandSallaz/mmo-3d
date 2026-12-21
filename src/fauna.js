import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from "three";
import { CAMERA_ELEVATION_SINE } from "../shared/ship-geometry.js";

// Each sector needs one GLB. Workers and elites share geometry and morph targets.
const files = import.meta.glob("../assets/fauna/*.glb", { eager: true, query: "?url", import: "default" });
const speed = { vespid: 26, ignid: 3.4, phantom: 3.9, ferrite: 5, devourer: 3 };
const rage = new Color("#ff4222");

// Object-space coordinates keep the mineral grain locked to the animated skin.
// One small, mipmapped noise tile for all five species, no per-creature lights.
let grain;
function shellGrain() {
  if (grain) return grain;
  const data = new Uint8Array(128 * 128 * 4);
  let seed = 253;
  for (let i = 0; i < data.length; i++) {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0;
    data[i] = seed >>> 24;
  }
  grain = new DataTexture(data, 128, 128);
  grain.wrapS = grain.wrapT = RepeatWrapping;
  grain.magFilter = LinearFilter;
  grain.minFilter = LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.needsUpdate = true;
  return grain;
}

function chitin(shader) {
  shader.uniforms.shellGrain = { value: shellGrain() };
  shader.vertexShader = "varying vec3 skinPoint;\n" + shader.vertexShader.replace(
    "#include <begin_vertex>", "#include <begin_vertex>\n skinPoint = position;");
  shader.fragmentShader = "varying vec3 skinPoint; uniform sampler2D shellGrain;\n" +
    shader.fragmentShader.replace("#include <color_fragment>", `
      #include <color_fragment>
      vec2 uvShell = skinPoint.xz + skinPoint.y * vec2(.36,-.42);
      vec3 cells = texture2D(shellGrain, uvShell*.057).rgb;
      vec3 veins = texture2D(shellGrain, uvShell*.238 + .014*cells.rg).rgb;
      vec3 dust = texture2D(shellGrain, uvShell*.93).rgb;
      float mineral = cells.r*.47 + veins.g*.33 + dust.b*.2;
      float capillary = 1.-smoothstep(.016,.07,abs(mineral-.58));
      float heat = max(max(vColor.r,vColor.g),vColor.b);
      float luminous = smoothstep(.18,.89,heat);
      diffuseColor.rgb *= (.24 + mineral*mineral*1.63) * (1.-.42*luminous);
    `).replace("#include <roughnessmap_fragment>", `
      #include <roughnessmap_fragment>
      roughnessFactor = .23 + .31*mineral - .11*luminous;
    `).replace("#include <normal_fragment_maps>", `
      #include <normal_fragment_maps>
      normal = normalize(normal + (veins.xyz + dust.xyz - 1.)*.105);
    `).replace("#include <emissivemap_fragment>", `
      #include <emissivemap_fragment>
      float rim = pow(1.-clamp(dot(normal, normalize(vViewPosition)),0.,1.),2.6);
      float fleck = smoothstep(.74,.93, veins.r*.6 + dust.g*.4);
      totalEmissiveRadiance = emissive * (.012 + .56*rim + heat*(.09+.8*capillary) + .45*fleck)
        + vColor.rgb * luminous * (.21 + capillary*.98 + rim*.79 + fleck);
    `);
}

export function createFauna(scene, loadOnDemand, units) {
  const assets = new Map();
  const pools = [];
  function asset(species) {
    if (!assets.has(species)) {
      const source = loadOnDemand(files[`../assets/fauna/${species}.glb`], root => {
        function pool(key) {
          const mesh = root.getObjectByName(key);
          const bucket = { mesh, instances: [], used: 0 };
          pools.push(bucket);
          return bucket;
        }
        return { normal: pool(species), boss: pool(species + "Boss") };
      }, undefined, root => {
        // Warm the same program that will be used after the gate transition.
        root.traverse(part => {
          if (!part.isMesh) return;
          part.material.onBeforeCompile = chitin;
          part.material.transparent = species === "phantom";
        });
      });
      assets.set(species, source);
    }
    return assets.get(species);
  }

  function draw(alien, width, height, time) {
    const v = alien.variant;
    const group = asset(v.species).read();
    alien.hasModel = Boolean(group);
    if (!group) return;
    const pool = v.boss ? group.boss : group.normal;
    const index = pool.used++;
    if (!pool.instances[index]) {
      const mesh = pool.mesh.clone();
      mesh.material = mesh.material.clone();
      mesh.material.onBeforeCompile = chitin;
      mesh.userData.tint = new Color(v.color);
      scene.add(mesh);
      pool.instances.push(mesh);
    }
    const mesh = pool.instances[index];
    mesh.visible = true;
    const t = time * .001;
    const offset = alien.phaseOffset ?? index * 2;
    const enraged = v.boss && alien.hp <= alien.maxHp * .5;
    const cycle = t * speed[v.species] * (enraged ? 1.32 : 1) + offset;
    const strike = alien.charging ? .87 + .13 * Math.cos(t * 24) : 0;
    const size = alien.radius * units;
    mesh.position.set((alien.x - width / 2) * units, 0,
      (alien.y - height / 2) * units / CAMERA_ELEVATION_SINE);
    mesh.scale.setScalar(size * (1 + .02 * Math.sin(t * 3 + offset)));
    mesh.rotation.set(.09, alien.angle, .085 * Math.sin(t * 2 + offset), "YXZ");
    mesh.morphTargetInfluences[0] = Math.sin(cycle) * .84;
    mesh.morphTargetInfluences[1] = strike;
    mesh.material.opacity = alien.phased ? .24 : 1;
    mesh.material.emissive.copy(enraged ? rage : mesh.userData.tint);
    mesh.material.emissiveIntensity = .19 + .035 * Math.sin(cycle * .65) + 1.6 * strike + (v.elite ? .26 : 0) + (enraged ? .52 : 0);
  }

  function finish() {
    let changed = false;
    for (const pool of pools) {
      if (pool.used) changed = true;
      for (let i = pool.used; i < pool.instances.length; i++) {
        const mesh = pool.instances[i];
        if (mesh.visible) changed = true;
        mesh.visible = false;
      }
      pool.used = 0;
    }
    return changed;
  }
  return { draw, finish, preload: species => asset(species).preload };
}
