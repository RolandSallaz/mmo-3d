// Local-only stress scene. Run with E2E_DATABASE_URL set to a test database.
// Browser route overrides never ship with the client or change server state.
import { startGame, createPilot } from "../tests/e2e/game.js";
import { randomBytes, scryptSync } from "node:crypto";
import { chromium } from "playwright-core";
import { sunPosition, travelSystems, WORLD_SIZE } from "../shared/world.js";

function battle(time) {
  const sector = window.sector;
  if (!sector) return;
  const site = worldTopology().systems.find(s => s.id === sector);
  const body = sector === "lumena" ? celestialTargets(time)[0] :
    celestialTargets(time).find(b => b.system?.id === sector && b.id.endsWith(":1")) ?? site;
  localSprite.x = body.x + 480 + 120 * Math.sin(time/1100);
  localSprite.y = body.y + 140;
  const fleet = window.fleet ??= Array.from({length:64}, (_,i) => ({
    id:"test"+i, repairDroid:true, nickname:"Pilot "+i, model:["courier","patrol","pirate"][i%3],
    hp:85, maxHp:100, shieldModel:"shield", shield:55, maxShield:65, weaponLeft:"pulse",
    weaponRight:"pulse", weaponNose:"", engineModel:"engine", online:true, hostile:!!(i%2),
    attackTarget:"test"+(i^1), shots:[0,1].map(slotIndex => ({
      slotIndex, model:LASER_MODELS.pulse, modelId:"pulse", hit:true, shooterId:"test"+i,
    })),
  }));
  if (!window.prepared) {
    renderShipModels.prewarm(localSprite, fleet, [], null);
    window.prepared = true;
  }
  missileImpacts.length = 0;
  for (let i = 0; i < 24; i++) {
    const hit = (window.blasts ??= [])[i] ??= { explosion:{} };
    hit.time = time - ((time+i*63)%1550);
    hit.explosion.x = localSprite.x - 700 + 280*(i%6);
    hit.explosion.y = localSprite.y - 350 + 230*Math.floor(i/6);
    missileImpacts.push(hit);
  }
  missileSprites.clear();
  for (let i = 0; i < 96; i++) {
    const rocket = (window.rockets ??= [])[i] ??= {id:"missile:"+i, missile:true, hp:10};
    const phase = time/600 + i*.5;
    rocket.x = localSprite.x - 735 + 210*(i%8) + 135*Math.sin(phase);
    rocket.y = localSprite.y - 420 + 76*Math.floor(i/8) + 40*Math.cos(phase);
    rocket.heading = Math.atan2(135*Math.cos(phase),40*Math.sin(phase));
    missileSprites.set(i,rocket);
  }
  visiblePlayers.clear();
  visiblePlayers.set(localSprite.id,localSprite);
  laserEffects.length = 0;
  for (const [i,p] of fleet.entries()) {
    p.x = localSprite.x + (i ? -770 + (i%8)*220 + 30*Math.sin(time/500+i) : -1024 + 105*Math.sin(time/175));
    p.y = localSprite.y - 420 + Math.floor(i/8)*120 + 30*Math.cos(time/450+i);
    p.heading = (i%2 ? -1 : 1)*Math.PI/2 + .2*Math.cos(time/500+i);
    p.thrustUntil = time + 150;
    visiblePlayers.set(p.id,p);
  }
  for (const [i,p] of fleet.entries()) {
    const target = fleet[i^1], age = (time+i*37)%390;
    if (age >= 190) continue;
    for (const shot of p.shots) {
      shot.time = time-age;
      shot.endX = shot.targetX = target.x;
      shot.endY = shot.targetY = target.y;
      laserEffects.push(shot);
    }
  }
}

const systems = travelSystems(WORLD_SIZE).map(s => s.id);
const cases = process.argv.length > 2 ? process.argv.slice(2) : systems;
if (cases.some(id => !systems.includes(id))) throw Error("Unknown sector");
const game = await startGame();
let browser;
try {
  browser = await chromium.launch({args:["--enable-gpu","--use-angle=gl"]});
  const site = sunPosition(WORLD_SIZE);
  const {id,nickname} = await createPilot(game,{nickname:"Ледовый тест",
    position:{x:site.x+5000,y:site.y-2400,heading:0}});
  const salt = randomBytes(16), password = randomBytes(10).toString("hex");
  const verifier = scryptSync(password,salt,64,{N:131072,r:8,p:1,maxmem:192*1024*1024});
  await game.pool.query("INSERT INTO pilot_accounts(login,character_id,salt,verifier) VALUES ($1,$2,$3,$4)",
    [nickname.toLowerCase(),id,salt,verifier]);
  const page = await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", msg => {
    if (["warning","error"].includes(msg.type())) {
      if (!errors.length) console.error(msg.text().slice(0,1000));
      errors.push(msg.text());
    }
  });
  await page.addInitScript(() => localStorage.setItem("mmo.graphics.v1",JSON.stringify({
    space:true,metrics:true,quality:"ultra",
  })));
  await page.route("**/src/main.js*", async route => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace("    drawWorldFrame(time);", `
        const begin = performance.now();
        drawWorldFrame(time);
        if (window.samples) window.samples.push({
          time, cost:performance.now()-begin, sector:closestSystem(worldTopology().systems,localSprite).id,
          quality:graphics.preset.id, width:world.width, height:world.height,
          ships:renderLists.entries.length, tris:renderShipModels.triangles, gpu:liveSpace.hasSky()
        });`)
      .replace("  gameAudio.setThrust(Boolean(localSprite.hp", `
        (${battle.toString()})(time);
        gameAudio.setThrust(Boolean(localSprite.hp`)
      .replace("if (interpolateShip(player, time, motionTime))", "if (!player.id.startsWith('test') && interpolateShip(player,time,motionTime))");
    await route.fulfill({response,body});
  });
  if (process.env.GPU_TIMER) {
    await page.route("**/src/ship-model.js*", async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace("  const scene = new Scene();", `
        const timer = includeWorldModels && context.getExtension("EXT_disjoint_timer_query_webgl2");
        let gpuPending;
        if (includeWorldModels && !timer) console.info("GPU timer unavailable");
        const scene = new Scene();`).replace("        renderer.render(scene, camera);", `
          if (timer && gpuPending && context.getQueryParameter(gpuPending, context.QUERY_RESULT_AVAILABLE)) {
            if (!context.getParameter(timer.GPU_DISJOINT_EXT) && window.samples) {
              window.gpuTimes.push(context.getQueryParameter(gpuPending, context.QUERY_RESULT)/1e6);
            }
            context.deleteQuery(gpuPending);
            gpuPending = null;
          }
          const measure = timer && !gpuPending && window.samples;
          if (measure) {
            gpuPending = context.createQuery();
            context.beginQuery(timer.TIME_ELAPSED_EXT, gpuPending);
          }
          renderer.render(scene, camera);
          if (measure) context.endQuery(timer.TIME_ELAPSED_EXT);`);
      await route.fulfill({response,body});
    });
  }
  await page.goto(game.baseURL);
  await page.fill("#nickname",nickname);
  await page.fill("#account-pass",password);
  await page.click("#join");
  await page.waitForSelector("#world",{timeout:25000});
  console.log(await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    return gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
  }));
  for (const [index,sector] of cases.entries()) {
    await page.evaluate(id => { window.sector = id; }, sector);
    await page.waitForTimeout(index ? 1300 : 6500);
    await page.evaluate(() => { window.samples = []; window.gpuTimes = []; });
    await page.waitForTimeout(4000);
    const frames = await page.evaluate(() => { const f = window.samples; window.samples = null; return f; });
    if (errors.length) throw Error(errors[0].slice(0,1200));
    if (frames.length < 2 || frames.some(f => !f.gpu || f.ships < 64 || f.sector !== sector ||
        f.quality !== "ultra" || f.width !== 1920 || f.height !== 1080 || !f.tris)) throw Error(JSON.stringify(frames[0]));
    const gpu = await page.evaluate(() => window.gpuTimes);
    const dt = frames.slice(1).map((f,i) => f.time-frames[i].time).sort((a,b) => a-b);
    const p95 = values => +values[Math.floor(values.length*.95)].toFixed(2);
    console.log(JSON.stringify({sector, fps:+(1000*dt.length/(frames.at(-1).time-frames[0].time)).toFixed(1),
      p95:p95(dt),slow:+(100*dt.filter(t => t>25).length/dt.length).toFixed(1),
      gpu3d95:gpu.length ? p95(gpu.sort((a,b)=>a-b)) : undefined,
      draw95:p95(frames.map(f=>f.cost).sort((a,b)=>a-b)),tris:frames.at(-1).tris}));
    if (process.env.CAPTURE) await page.screenshot({path:`/tmp/ultra-${sector}.jpg`});
  }
} finally {
  await browser?.close();
  await game.close();
}
