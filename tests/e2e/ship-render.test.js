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
