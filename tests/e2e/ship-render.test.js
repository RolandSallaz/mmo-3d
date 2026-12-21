import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createServer } from "vite";

test("the pilot stays visible through overlaps, loading and zoom changes", { timeout: 90000 }, async t => {
  const web = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false } });
  t.after(() => web.close());
  await web.listen();
  const browser = await chromium.launch({
    channel: process.env.E2E_BROWSER_CHANNEL || undefined,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route("**/test-hull", route => route.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await page.goto(web.resolvedUrls.local[0] + "test-hull");
  const result = await page.evaluate(async () => {
    const { createShipRenderer } = await import("/src/ship-model.js");
    const { drawPilotProfile, preloadShipProfile } = await import("/src/ship-profile.js");
    let ready;
    const render = await createShipRenderer(64, { includeWorldModels: true, onReady: () => ready?.() });
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const player = { sprite: { model: "capsule", heading: 0, hp: 20, local: true }, x: 64, y: 64 };
    const rock = { x: 64, y: 64, radius: 70, id: "1" };
    const alien = { x: 64, y: 64, radius: 44, angle: 0 };
    function frame(rocks = [], aliens = [], ratio = 1) {
      const models = render([player], 128, 128, ratio, 1000, [], rocks, [], undefined, aliens);
      ctx.clearRect(0, 0, 128, 128);
      ctx.drawImage(models, 0, 0, 128, 128);
      if (!render.hasLocalHull) drawPilotProfile(ctx, player.sprite, 64, 64);
      return Array.from(ctx.getImageData(57, 57, 14, 14).data);
    }
    const original = frame();
    // Wait for both background meshes to load before testing occlusion.
    const decoded = new Promise(resolve => {
      let count = 0;
      ready = () => { if (++count === 2) resolve(); };
    });
    frame([rock], [alien]);
    await decoded;
    const overlap = frame([rock], [alien]);
    const sameHull = original.some(Boolean) && original.every((v, i) => Math.abs(v - overlap[i]) <= 3);
    const frames = [];
    for (const model of ["courier", "scout"]) {
      player.sprite.model = model;
      await preloadShipProfile(model).decode();
      const loaded = new Promise(resolve => { ready = resolve; });
      const first = frame();
      frames.push(!render.hasLocalHull && first.some(Boolean));
      await loaded;
      for (const zoom of [1, .55, 1.85]) frames.push(frame([], [], zoom).some(Boolean) && render.hasLocalHull);
    }
    for (const model of ["vega", "falcon", "atlasFreighter"]) {
      player.sprite.model = model;
      await preloadShipProfile(model).decode();
      frames.push(frame().some(Boolean) && render.hasLocalHull);
    }
    ctx.clearRect(0, 0, 128, 128);
    drawPilotProfile(ctx, { ...player.sprite, hp: 0 }, 64, 64);
    return { sameHull, frames, afterDeath: ctx.getImageData(0, 0, 128, 128).data.some(Boolean) };
  });
  assert.equal(result.sameHull, true);
  assert.deepEqual(result.frames, Array(11).fill(true));
  assert.equal(result.afterDeath, false);
});

test("the fleet renders intact through grouping, dispersal and regrouping", { timeout: 60_000 }, async t => {
  const web = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false } });
  t.after(() => web.close());
  await web.listen();
  const browser = await chromium.launch({
    channel: process.env.E2E_BROWSER_CHANNEL || undefined,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  await page.route("**/test-fleet", route => route.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await page.goto(web.resolvedUrls.local[0] + "test-fleet");
  const frames = await page.evaluate(async () => {
    const { createShipRenderer } = await import("/src/ship-model.js");
    const render = await createShipRenderer(64, { includeWorldModels: true });
    const ships = Array.from({ length: 5 }, (_, i) => ({
      x: 48 + 96*i, y: 48,
      sprite: { local: !i, model: "capsule", hp: 20, heading: i*.8, thrustUntil: 5000 },
    }));
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    ctx.canvas.width = 480;
    ctx.canvas.height = 96;
    const result = [];
    for (const count of [5, 2, 1, 5]) {
      const image = render(ships.slice(0, count), 480, 96, 1, 1000 + result.length * 50);
      ctx.clearRect(0, 0, 480, 96);
      ctx.drawImage(image, 0, 0);
      const gl = image.getContext("webgl2");
      const hulls = ships.map(ship => ctx.getImageData(ship.x - 5, ship.y - 5, 10, 10).data
        .some((v, i) => i % 4 === 3 && v > 100));
      result.push({ pilot: render.hasLocalHull, hulls, error: gl.getError() });
    }
    // Render the same cropped view with and without a wake crossing the pilot.
    const crop = { left: 16, top: 8, right: 176, bottom: 88 };
    const pair = ships.slice(0, 2);
    pair[1].sprite.weaponNose = "starterLaser";
    function sample() {
      const image = render(pair, 480, 96, 1, 1500, [], [], [], crop);
      ctx.clearRect(0, 0, 480, 96);
      ctx.drawImage(image, crop.left, crop.top);
      return {
        pilot: Array.from(ctx.getImageData(48, 48, 1, 1).data),
        gap: ctx.getImageData(96, 48, 1, 1).data[0],
        triangles: render.triangles, calls: render.calls,
      };
    }
    const before = sample();
    const batch = render.beginWakes();
    for (const y of [24, 48, 70]) batch.add(24, y, 165, y, "#ff4422", 1);
    const withTrail = sample();
    const after = sample();
    pair[1].distant = true;
    const far = sample();
    pair[1].focus = true;
    const selected = sample();
    return { result, before, withTrail, after, far, selected };
  });
  const mixed = await page.evaluate(async () => {
    const { createShipRenderer } = await import("/src/ship-model.js");
    const render = await createShipRenderer(64, { includeWorldModels: true });
    const models = ["capsule", "vega", "courier", "scout", "patrol", "pirate", "atlasFreighter", "falcon"];
    const ships = Array.from({ length: 16 }, (_, i) => ({
      sprite: { model: models[i % 8], heading: .25, local: i === 0 },
      x: 40 + 80 * (i % 8), y: i < 8 ? 40 : 120, distant: i !== 0,
    }));
    const work = [];
    window.requestIdleCallback = task => work.push(task);
    render.prewarm(ships[0].sprite, ships.map(e => e.sprite), [], null);
    while (work.length) await work.shift()();
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    ctx.canvas.width = 640;
    ctx.canvas.height = 160;
    function sample(scale) {
      const image = render(ships, 640, 160, 1, 2000, [], [], [], undefined, [], undefined,
        undefined, undefined, 0, scale);
      ctx.clearRect(0, 0, 640, 160);
      ctx.drawImage(image, 0, 0, 640, 160);
      const visible = ships.map(({ x, y }) => ctx.getImageData(x - 6, y - 6, 12, 12).data
        .some((v, i) => i % 4 === 3 && v > 100));
      return { width: image.width, visible, calls: render.calls, triangles: render.triangles };
    }
    const full = sample(1);
    const reduced = sample(.8);
    ships[5].farPirate = true;
    const compact = sample(1);
    ships[5].focus = true;
    const selected = sample(1);
    return { full, reduced, compact, selected };
  });
  assert.equal(mixed.reduced.width, 512);
  assert.equal(mixed.selected.width, 640);
  assert.equal(mixed.full.triangles, mixed.reduced.triangles);
  assert.ok(mixed.compact.triangles < mixed.full.triangles);
  assert.ok(mixed.selected.triangles > mixed.full.triangles);
  for (const frame of Object.values(mixed)) assert.ok(frame.visible.every(Boolean));
  assert.deepEqual(errors, []);
  assert.ok(frames.before.pilot[3] > 200);
  assert.deepEqual(frames.withTrail.pilot, frames.before.pilot);
  assert.ok(frames.withTrail.gap > frames.before.gap + 30);
  assert.equal(frames.withTrail.calls, frames.before.calls + 1);
  assert.equal(frames.after.gap, frames.before.gap);
  assert.ok(frames.far.triangles < frames.selected.triangles);
  assert.equal(frames.selected.triangles, frames.before.triangles);
  assert.deepEqual(frames.result, [5, 2, 1, 5].map(count => ({
    pilot: true, error: 0, hulls: Array.from({ length: 5 }, (_, i) => i < count),
  })));
});

test("cryonite charging and boss rage stay local without new shader programs for a crowd", { timeout: 60_000 }, async t => {
  const web = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false } });
  t.after(() => web.close());
  await web.listen();
  const browser = await chromium.launch({
    channel: process.env.E2E_BROWSER_CHANNEL || undefined,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route("**/test-ice", route => route.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await page.goto(web.resolvedUrls.local[0] + "test-ice");
  const result = await page.evaluate(async () => {
    let links = 0;
    const proto = WebGL2RenderingContext.prototype;
    const link = proto.linkProgram;
    proto.linkProgram = function(program) {
      links++;
      return link.call(this, program);
    };
    const { createShipRenderer } = await import("/src/ship-model.js");
    let ready, loaded = 0;
    const decoded = new Promise(resolve => { ready = resolve; });
    const draw = await createShipRenderer(64, { includeWorldModels: true, onReady: () => {
      if (++loaded === 2) ready();
    } });
    const aliens = [64, 192, 320].map((x, i) => ({
      x, y: 64, angle: 0, radius: 44, cryonite: true, heart: i === 1, phase: .75, hp: 100, maxHp: 100,
    }));
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    ctx.canvas.width = 384;
    ctx.canvas.height = 128;
    function frame(count) {
      const canvas = draw([], 384, 128, 1, 1000, [], [], [], undefined, aliens.slice(0, count));
      ctx.clearRect(0, 0, 384, 128);
      ctx.drawImage(canvas, 0, 0);
      return aliens.map(({ x }) => ctx.getImageData(x - 48, 16, 96, 96).data);
    }
    frame(2);
    await decoded;
    const initial = frame(2);
    const warm = links;
    const crowd = frame(3);
    aliens[0].charging = true;
    aliens[1].hp = 40;
    const attack = frame(3);
    const hidden = frame(0);
    const back = frame(3);
    const differs = (a, b) => a.some((v, i) => Math.abs(v - b[i]) > 2);
    return {
      changes: crowd.map((pixels, i) => differs(pixels, attack[i])),
      extraPrograms: links - warm,
      appeared: differs(initial[2], crowd[2]),
      cleared: hidden.every(pixels => !pixels.some(Boolean)),
      returned: back.every(pixels => pixels.some(Boolean)),
    };
  });
  assert.deepEqual(result, {
    changes: [true, true, false], extraPrograms: 0, appeared: true, cleared: true, returned: true,
  });
});

test("sector warmup prepares couriers and load adaptation preserves the pilot mesh", { timeout: 60000 }, async t => {
  const web = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false } });
  t.after(() => web.close());
  await web.listen();
  const browser = await chromium.launch({
    channel: process.env.E2E_BROWSER_CHANNEL || undefined,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route("**/test-warmup", route => route.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await page.goto(web.resolvedUrls.local[0] + "test-warmup");
  const result = await page.evaluate(async () => {
    const { createShipRenderer } = await import("/src/ship-model.js");
    const proto = WebGL2RenderingContext.prototype;
    const link = proto.linkProgram;
    let programs = 0;
    proto.linkProgram = function(program) {
      programs++;
      return link.call(this, program);
    };
    let ready;
    const draw = await createShipRenderer(64, { includeWorldModels: true, onReady: () => ready?.() });
    const pilot = { model: "courier", heading: 0, local: true, hp: 100 };
    const entries = [{ sprite: pilot, x: 48, y: 48 }, { sprite: { ...pilot, local: false }, x: 144, y: 48 }];
    const warmed = new Promise(resolve => { ready = resolve; });
    draw.prewarm(pilot, [pilot], [], null);
    await warmed;
    const compiled = programs > 0;
    let time = 0;
    function frame(count, pressure) {
      draw(entries.slice(0, count), 192, 96, 1, time += 50, [], [], [], undefined, [], undefined, undefined, undefined, pressure);
      return { pilot: draw.hasLocalHull, triangles: draw.triangles, calls: draw.calls };
    }
    const solo = frame(1, 0);
    const both = frame(2, 0);
    const loaded = new Promise(resolve => { ready = resolve; });
    const switching = frame(2, 1);
    await loaded;
    const lighter = frame(2, 1);
    const stillSolo = frame(1, 1);
    return { compiled, solo, both, switching, lighter, stillSolo };
  });
  assert.ok(result.compiled && result.solo.calls > 0 && result.solo.pilot);
  assert.ok(result.switching.pilot && result.lighter.pilot);
  assert.equal(result.solo.triangles, result.stillSolo.triangles);
  assert.ok(result.solo.triangles < result.lighter.triangles && result.lighter.triangles < result.both.triangles);
});

test("shield worker transfers both atlases and nickname cache preserves color and density", { timeout: 30000 }, async t => {
  const web = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false } });
  t.after(() => web.close());
  await web.listen();
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route("**/test-hud", route => route.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await page.goto(web.resolvedUrls.local[0] + "test-hud");
  const result = await page.evaluate(async () => {
    const { drawShieldShell, prewarmShield } = await import("/src/shield-effect.js");
    const { SHIELD_MODELS } = await import("/shared/equipment.js");
    const { createNicknameCache } = await import("/src/nickname-cache.js");
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const models = [SHIELD_MODELS.shield, SHIELD_MODELS.prism];
    for (const model of models) prewarmShield(model);
    const widths = [];
    const draw = ctx.drawImage.bind(ctx);
    ctx.drawImage = (atlas, ...args) => {
      if (atlas instanceof ImageBitmap) widths.push(atlas.width);
      draw(atlas, ...args);
    };
    for (let i = 0; i < 200 && widths.length < 2; i++) {
      widths.length = 0;
      for (const model of models) drawShieldShell(ctx, model, 90, 70, 0);
      if (widths.length < 2) await new Promise(resolve => setTimeout(resolve, 25));
    }
    const cache = createNicknameCache();
    function label(color, density) {
      ctx.clearRect(0, 0, 300, 150);
      cache.draw(ctx, "Ниваль", color, 150, 75, density);
      const data = ctx.getImageData(90, 50, 120, 40).data;
      return [0, 2].map(channel => data.some((v, i) => i % 4 === channel && v > 100));
    }
    return { widths, red: label("#ff0000", 1), blue: label("#0000ff", 1), retina: label("#0000ff", 2) };
  });
  assert.deepEqual(result.widths, [1248, 1344]);
  assert.deepEqual(result.red, [true, false]);
  assert.deepEqual(result.blue, [false, true]);
  assert.deepEqual(result.retina, result.blue);
});

test("hunting grounds render animated 3D creatures and bosses and release hidden instances", { timeout: 60000 }, async t => {
  const web = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false } });
  t.after(() => web.close());
  await web.listen();
  const browser = await chromium.launch({
    channel: process.env.E2E_BROWSER_CHANNEL || undefined,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route("**/test-fauna", route => route.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await page.goto(web.resolvedUrls.local[0] + "test-fauna");
  const results = await page.evaluate(async () => {
    const { createShipRenderer } = await import("/src/ship-model.js");
    const { SPECIES, VARIANTS } = await import("/shared/frontier.js");
    let loaded = 0;
    const render = await createShipRenderer(64, { includeWorldModels: true, onReady: () => loaded++ });
    const aliens = Object.keys(SPECIES).flatMap(key => ["", "Elite", "Boss"].map(suffix => ({
      x: 64, y: 64, radius: 43, angle: .25, hp: 10, maxHp: 10, variant: VARIANTS[key + suffix],
    })));
    const frame = (list, time) => render([], 128, 128, 1, time, [], [], [], undefined, list);
    frame(aliens, 0);
    while (loaded < Object.keys(SPECIES).length) await new Promise(resolve => setTimeout(resolve, 20));
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const pixels = (list, time) => {
      ctx.clearRect(0, 0, 128, 128);
      ctx.drawImage(frame(list, time), 0, 0);
      return ctx.getImageData(0, 0, 128, 128).data;
    };
    const checks = aliens.map(alien => {
      const idle = pixels([alien], 0);
      const active = pixels([alien], 146);
      alien.charging = true;
      const strike = pixels([alien], 146);
      return alien.hasModel && idle.some(Boolean) && idle.some((v,i) => v !== active[i]) &&
        strike.some((v,i) => v !== active[i]) && render.calls === 1 &&
        render.triangles > 500 && render.triangles <= 4000;
    });
    frame(aliens, 160);
    const count = render.calls;
    const clear = !pixels([], 170).some(Boolean);
    return { checks, clear, count };
  });
  assert.equal(results.count, 15);
  assert.ok(results.checks.every(Boolean));
  assert.ok(results.clear);
});
