import { randomBytes, scryptSync } from "node:crypto";
import { OUTPOSTS } from "../../shared/outposts.js";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { acceptFirstDelivery, createInventory } from "../../server/inventory.js";
import { CONTRACT_CARGO, DELIVERY_PORTS, FIRST_DELIVERY, deliveryTerms } from "../../shared/delivery-contracts.js";
import { COURIER_HULL, DELIVERY_CARGO, DELIVERY_REWARD_ENGINE, REPAIR_DROID, REPAIR_DROID_PRICE } from "../../shared/inventory.js";
import { PIRATE_FACTION, PIRATE_STATION_ID, WORLD_SIZE, jumpGates, miningSystems, pirateStationPosition, sunPosition } from "../../shared/world.js";
import { connectPilot, createPilot, startGame, waitFor } from "./game.js";

let game;
let browser;

before(async () => {
  game = await startGame();
  browser = await chromium.launch({
    channel: process.env.E2E_BROWSER_CHANNEL || undefined,
    args: ["--disable-accelerated-2d-canvas", "--disable-gpu-compositing", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
});

after(async () => {
  try {
    await browser?.close();
  } finally {
    await game?.close();
  }
});

async function inBrowser(label, pilot, check, options) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce", ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  try {
    await context.tracing.start({ snapshots: true });
    const { id, nickname } = pilot.id ? pilot : await createPilot(game, pilot);
    const password = "Test-browser-54";
    const salt = randomBytes(16);
    const verifier = scryptSync(password, salt, 64, { N:131072, r:8, p:1, maxmem:192*1024*1024 });
    await game.pool.query("INSERT INTO pilot_accounts(login,character_id,salt,verifier) VALUES ($1,$2,$3,$4)",
      [nickname.normalize("NFKC").toLowerCase(), id, salt, verifier]);
    await page.goto(game.baseURL);
    await page.fill("#nickname", nickname);
    await page.fill("#account-pass", password);
    await page.click("#join");
    await check(page);
  } catch (error) {
    const directory = join("test-results", label);
    await mkdir(directory, { recursive: true });
    await Promise.allSettled([
      page.screenshot({ path: join(directory, "screen.png"), timeout: 3000 }),
      context.tracing.stop({ path: join(directory, "trace.zip") }),
    ]);
    throw error;
  } finally {
    await context.close();
  }
}

test("the NPC trader leaves Arid on a route to another system", { timeout: 25_000 }, async (t) => {
  const client = await connectPilot(game, await createPilot(game, { nickname: "Наблюдатель торговли" }));
  t.after(() => client.room.leave());
  const trader = () => client.room.state?.players?.get("npc:trader:1");
  await waitFor(() => trader()?.landing === "landed" && trader().dockTarget === "arid", "the trader at Arid");
  const destination = await waitFor(() => trader()?.landing === "approach" && trader().dockTarget, "the trader's new destination");
  assert.notEqual(DELIVERY_PORTS[destination].system, "lumena");
});

test("a new browser player accepts the first quest, sees the container and launches", { timeout: 120_000 }, async () => {
  const nickname = "Первый рейс";
  await inBrowser("first-quest", { nickname }, async (page) => {
    await page.getByRole("tab", { name: "Ангар" }).click();
    await page.getByRole("button", { name: "Модуль: Дроид-ремонтник", exact: true }).waitFor();
    await page.screenshot({path:"test-results/hangar.png"});
    assert.equal(await page.locator("#inventory-credits").innerText(), "0");
    assert.equal(await page.locator("#cargo-grid").getByRole("button", { name: "Дроид-ремонтник", exact: true }).count(), 0);
    const { rows: [{ inventory }] } = await game.pool.query("SELECT inventory FROM player_inventory WHERE nickname = $1", [nickname]);
    assert.equal(inventory.equipment.module, REPAIR_DROID);

    await page.getByRole("tab", { name: "Ангар" }).press("ArrowLeft");
    await page.getByRole("tab", { name: "Задания", selected: true }).waitFor();
    const first = page.locator('[data-quest="firstDelivery"]');
    await first.getByText("Доступен").waitFor();
    await page.getByRole("button", { name: "Что в контейнере?" }).click();
    assert.match(await page.locator("#quest-description").innerText(), /буксира/);
    await page.getByRole("button", { name: "А кто встретит на станции?" }).click();
    assert.match(await page.locator("#quest-description").innerText(), /Лев Корс/);
    await page.getByRole("button", { name: "К заданию", exact: true }).click();
    assert.match(await page.locator("#delivery-distance").innerText(), /460/);
    await page.locator("#quest-fine").waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Принять задание" }).click();
    await first.getByText("В пути").waitFor();
    await page.locator('[data-quest^="delivery:"]').first().click();
    await page.click("#journal-close");
    await page.waitForSelector("#dock-hangar");
    await page.keyboard.press("j");
    await page.waitForSelector("#quest-progress");
    assert.equal(await first.getAttribute("aria-current"), "true");
    await page.screenshot({path:"test-results/active.png"});
    await page.setViewportSize({ width:780, height:390 });
    await page.screenshot({path:"test-results/journal-mobile.png"});
    assert.equal(await page.locator("#quest-navigate").evaluate(button => {
      const bounds = button.getBoundingClientRect();
      return bounds.bottom <= innerHeight && bounds.right <= innerWidth && bounds.height > 0;
    }), true);
    await page.setViewportSize({ width:1280, height:800 });
    await page.getByRole("tab", { name: "Ангар" }).click();
    await page.locator("#cargo-grid").getByRole("button", { name: /Стартовый груз/ }).waitFor();
    await page.getByRole("button", { name: "Взлететь", exact: true }).click();
    await page.locator("#inventory").waitFor({ state: "hidden" });
    await page.locator("#world").waitFor();
    await page.waitForSelector("#combat-hud");
    assert.equal(await page.isVisible(".combat-readout"), false);
    await page.screenshot({path:"test-results/flight.png"});
    await page.locator("#chat-open").click();
    await page.locator("#chat-input").waitFor();
    await page.locator("#chat-close").click();
    await page.keyboard.press("j");
    await page.waitForSelector("#journal-close");
    for (const id of ["inventory-party","port-open","display-controls","inventory-close","inventory-credits"]) {
      assert.equal(await page.isVisible("#" + id), false, id);
    }
    await page.screenshot({path:"test-results/flight-journal.png"});
    await page.click("#journal-close");
    await page.waitForSelector("#inventory", { state:"hidden" });
    await page.reload();
    await page.locator("#quest-tracker-list").getByText("Доставить груз").waitFor();
    await page.keyboard.press("j");
    await page.waitForSelector("#quest-progress");
    assert.equal(await page.innerText("#delivery-quest-title"), "Первая доставка");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#inventory", { state:"hidden" });
    await page.getByRole("button", { name: "Открыть карту", exact: true }).click();
    const map = page.locator("#world-map-hud");
    await map.locator("#world-map").hover();
    assert.equal(await map.getByRole("tooltip").innerText(), "Веспар · Звезда");
  });
});

test("a browser without WebGL 2 stays at the menu with an explanation", { timeout: 30_000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type === "webgl2" ? null : getContext.call(this, type, ...args);
      };
    });
    await page.goto(game.baseURL);
    await page.fill("#account-pass", "Test-browser-54");
    await page.getByRole("textbox", { name: "Ник", exact: true }).fill("Без WebGL");
    await page.click("#join");
    await page.getByRole("status").filter({ hasText: "Для игры нужен WebGL 2.0" }).waitFor();
    assert.equal(await page.locator("#world").isVisible(), false);
  } finally {
    await page.close();
  }
});

test("sound and graphics settings stay out of the port, show flight metrics and persist on reload", { timeout: 80_000 }, async () => {
  await inBrowser("sound-settings", { nickname: "Пилот со своим звуком" }, async (page) => {
    const inventory = page.locator("#inventory");
    const openSettings = page.getByRole("button", { name: "Настройки", exact: true });
    const settings = page.getByRole("dialog", { name: "Настройки", exact: true });
    await inventory.waitFor();
    assert.equal(await inventory.locator("#settings-open").isVisible(), false);
    await page.getByRole("button", { name: "Взлететь", exact: true }).click();
    await inventory.waitFor({ state: "hidden" });
    await openSettings.click();
    const sliders = ["Общая громкость", "Музыка", "Эффекты"].map((name) => settings.getByRole("slider", { name, exact: true }));
    const enabled = settings.getByRole("checkbox", { name: "Включить звук" });
    const quality = settings.getByRole("combobox", { name: "Качество" });
    const metrics = settings.getByRole("checkbox", { name: "FPS и сеть в полёте" });
    const space = settings.getByRole("checkbox", { name: "Живой космос" });
    assert.equal(await space.isChecked(), false);
    await space.check();
    assert.equal(await quality.inputValue(), "auto");
    await quality.selectOption("low");
    await metrics.check();
    assert.equal(await enabled.isChecked(), true);
    assert.deepEqual(await Promise.all(sliders.map((slider) => slider.inputValue())), ["62", "28", "100"]);
    await sliders[0].fill("74");
    await sliders[1].fill("16");
    await sliders[2].fill("43");
    assert.equal(await sliders[1].getAttribute("aria-valuetext"), "16%");
    await enabled.uncheck();
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "hidden" });
    await page.locator("#frame-metrics").filter({ hasText: /FPS.*1% low/ }).waitFor();
    await page.locator("#model-metrics").filter({ hasText: /3D.*выз.*треуг/ }).waitFor();
    assert.equal(await page.evaluate(() => {
      const world = document.querySelector("#world");
      const labels = document.querySelector("#world-labels");
      return !labels.hidden && labels.width === world.clientWidth && labels.width > world.width;
    }), true);
    await openSettings.click();
    assert.equal(await enabled.isChecked(), false);
    assert.equal(await quality.inputValue(), "low");
    await settings.getByRole("button", { name: "Готово", exact: true }).click();

    await page.reload();
    await openSettings.click();
    assert.equal(await quality.inputValue(), "low");
    assert.equal(await metrics.isChecked(), true);
    assert.equal(await space.isChecked(), true);
    assert.deepEqual(await Promise.all(sliders.map((slider) => slider.inputValue())), ["74", "16", "43"]);
    assert.equal(await enabled.isChecked(), false);
    await enabled.check();
    assert.deepEqual(await Promise.all(sliders.map((slider) => slider.inputValue())), ["74", "16", "43"]);
  });
});

test("quest pickup previews the issuer, flies there and switches to delivery", { timeout: 55000 }, async () => {
  const pilot = await createPilot(game, { nickname: "За заданием", base: "freight-station" });
  await inBrowser("quest-pickup", pilot, async page => {
    await page.click("#dock-tab-quests");
    await page.click('[data-quest="firstDelivery"]');
    await page.getByRole("button", { name: "Маршрут к месту выдачи" }).click();
    await page.waitForSelector("#map-quest-travel");
    assert.equal(await page.innerText("#map-quest-destination"), "Космопорт Люмены");
    assert.equal(await page.isVisible("#flight-eta"), false);
    await page.click("#map-quest-travel");
    await page.locator("#quest-tracker-list").getByText("Забрать задание").waitFor();
    await page.waitForSelector("#combat-distance");
    assert.match(await page.innerText("#combat-target"), /Люмена/);
    await page.locator("#combat-hud").screenshot({path:"test-results/target.png"});
    await page.locator("#quest-tracker").screenshot({path:"test-results/tracker.png"});
    await page.waitForSelector("#dock-tab-quests", { timeout: 35000 });
    await page.click("#dock-tab-quests");
    await page.waitForSelector("#delivery-accept");
    assert.equal(await page.isVisible("#quest-navigate"), false);
    await page.click("#delivery-accept");
    await page.getByRole("button", { name: "Маршрут к цели" }).click();
    await page.waitForSelector("#map-quest-travel");
    assert.equal(await page.innerText("#map-quest-destination"), "Грузовая станция Люмены");
  });
});

test("a delivery objective opens the destination map before starting a flight from the port", { timeout: 55_000 }, async (t) => {
  const start = "planet";
  const finish = "planet:nival:0";
  const inventory = createInventory();
  inventory.cargo[0] = CONTRACT_CARGO;
  inventory.deliveryContract = { id: "quest-route-test", load: "filters", start, finish, ...deliveryTerms(start, finish) };
  const pilot = await createPilot(game, { nickname: "Курьер на Иней", inventory });
  const observer = await connectPilot(game, await createPilot(game, { nickname: "Диспетчер доставки" }));
  t.after(() => observer.room.leave());
  const ship = () => [...observer.room.state.players.values()].find(({ nickname }) => nickname === pilot.nickname);
  await inBrowser("quest-route", pilot, async (page) => {
    await page.getByRole("tab", { name: "Задания" }).click();
    const progress = page.locator("#quest-progress");
    await progress.getByText("1/3", { exact: true }).waitFor();
    await progress.getByText("Доставить груз").waitFor();
    await page.getByRole("button", { name:"Маршрут к цели" }).click();

    const map = page.locator("#world-map-hud");
    const travel = map.getByRole("button", { name: "Отправиться в путь", exact: true });
    await travel.waitFor();
    assert.equal(await map.locator("#map-quest-destination").innerText(), "Иней · Ниваль");
    assert.equal(ship()?.landing, "landed");
    assert.equal(ship()?.dockTarget, start);
    assert.equal(await page.locator("#flight-eta").isVisible(), false);

    await travel.click();
    await waitFor(() => ship()?.landing === "approach" && ship()?.dockTarget === finish, "flight to the destination planet");
    await page.locator("#flight-eta").waitFor();
    await map.getByRole("button", { name: "Галактика" }).click();
    assert.equal(await map.locator("#galaxy-route").innerText(), "5 прыжков · Люмена → Дальний пояс → Ореол → Дрейф → Инейный пояс → Ниваль");
  });
});

test("the galaxy map inspects a sector before a local point starts the flight", { timeout: 120_000 }, async () => {
  const sun = sunPosition(WORLD_SIZE);
  const pilot = await createPilot(game, {
    nickname: "Картограф", position: { x: sun.x + 3100, y: sun.y - 300, heading: 0 },
  });
  await inBrowser("galaxy-map", pilot, async (page) => {
    await page.getByRole("button", { name: "Открыть карту", exact: true }).click();
    const map = page.locator("#world-map-hud");
    const chart = map.locator("#world-map");
    const eta = page.locator("#flight-eta");
    const galaxyTab = map.getByRole("button", { name: "Галактика" });
    await galaxyTab.click();
    assert.equal(await galaxyTab.getAttribute("aria-pressed"), "true");
    assert.equal(await map.locator("#galaxy-current").innerText(), "Люмена");
    assert.equal(await map.getByRole("combobox").count(), 0);

    await chart.hover();
    await page.mouse.wheel(0, -480);
    await waitFor(() => map.evaluate((panel) => panel.hasAttribute("data-galaxy-zoomed")), "zoomed galaxy map");
    const view = await chart.boundingBox();
    const center = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
    const pixels = () => chart.evaluate((canvas) => {
      const middle = Math.floor(canvas.width / 2);
      return canvas.getContext("2d").getImageData(middle, middle, 12, 12).data.join(",");
    });
    const before = await pixels();
    await page.mouse.move(center.x, center.y);
    await page.mouse.down();
    await page.mouse.move(center.x + 43, center.y + 30, { steps: 4 });
    await page.mouse.up();
    await waitFor(async () => (await pixels()) !== before, "galaxy map panned");
    assert.equal(await galaxyTab.getAttribute("aria-pressed"), "true");
    await chart.press("Home");
    assert.equal(await map.evaluate((panel) => panel.hasAttribute("data-galaxy-zoomed")), false);
    const sectors = await chart.evaluate(async (canvas) => {
      const { drawGalaxyMap } = await import("/src/minimap-window.js");
      const { travelSystems, WORLD_SIZE } = await import("/shared/world.js");
      const size = canvas.clientWidth;
      const scratch = new OffscreenCanvas(size, size);
      const view = drawGalaxyMap(scratch.getContext("2d"), size, travelSystems(WORLD_SIZE), {
        range: 1, offset: { x: 0, y: 0 }, currentId: "lumena",
      });
      return Object.fromEntries(view.markers.map(({ id, x, y }) => [id, { x, y }]));
    });
    await chart.click({ position: sectors.nival });
    await map.getByText("Карта · Ниваль", { exact: true }).waitFor();
    assert.equal(await eta.isVisible(), false);
    await chart.hover();
    assert.equal(await map.getByRole("tooltip").innerText(), "Астер");
    const localMap = await chart.boundingBox();
    await chart.click({ position: { x: localMap.width * .74, y: localMap.height * .24 } });
    await eta.waitFor();
    await galaxyTab.click();
    assert.equal(await map.getByRole("status").innerText(), "5 прыжков · Люмена → Дальний пояс → Ореол → Дрейф → Инейный пояс → Ниваль");

    await chart.click({ position: sectors.lumena });
    await map.getByText("Карта · Люмена", { exact: true }).waitFor();
    await chart.hover({ position: { x: localMap.width / 2, y: localMap.height * .9375 } });
    assert.equal(await map.getByRole("tooltip").innerText(), "Врата · Дальний пояс");
  });
});

test("a browser player trades ore at a remote port with the balance and cargo persisted", { timeout: 45_000 }, async () => {
  const pilot = await createPilot(game, {
    nickname: "Торговец", inventory: { ...createInventory(), credits: 300 }, base: "planet:saffron:1",
  });
  await inBrowser("ore-market", pilot, async (page) => {
    await page.getByRole("heading", { name: "Агат", exact: true }).first().waitFor();
    await page.getByRole("tab", { name: "Торговля" }).click();
    const row = page.getByRole("table", { name: "Котировки руды в этом порту" }).getByRole("row", { name: /Иридиевая руда/ });
    const owned = row.getByRole("cell").nth(1);
    const amount = page.getByRole("spinbutton", { name: "Количество · Иридиевая руда" });
    const confirm = page.locator("#ore-order-confirm");
    const done = page.getByText("Сделка проведена.", { exact: true });
    await row.getByRole("button", { name: "Купить · Иридиевая руда" }).click();
    await page.getByRole("button", { name: "Больше · Иридиевая руда" }).click();
    assert.equal(await amount.inputValue(), "2");
    const cost = Number((await page.innerText("#ore-net")).match(/\d+/)[0]);
    assert.equal(await page.innerText("#ore-balance"), (300 - cost) + " кр.");
    await confirm.click();
    await done.waitFor();
    await waitFor(async () => (await owned.innerText()) === "2", "two units in the hold");
    assert.equal(await page.locator("#inventory-credits").innerText(), String(300 - cost));

    await page.click("#sell-all");
    assert.equal(await amount.inputValue(), "2");
    await page.click("#clear-order");
    assert.ok(await confirm.isDisabled());
    await page.click("#planet-sell");
    await page.locator("#market-goods").getByRole("button", { name: "Продать · Иридиевая руда" }).click();
    await page.getByRole("button", { name: "Меньше · Иридиевая руда" }).click();
    assert.equal(await amount.inputValue(), "1");
    const revenue = Number((await page.innerText("#ore-net")).match(/\d+/)[0]);
    await page.getByRole("button", { name: "Купить · Железная руда" }).click();
    const ironCost = Number((await page.locator(".order-line[data-side=buy]:visible b").innerText()).match(/\d+/)[0]);
    assert.equal(await page.innerText("#ore-balance"), (300 - cost + revenue - ironCost) + " кр.");
    await confirm.click();
    await done.waitFor();
    assert.equal(await page.locator("#last-exchange > div").count(), 2);
    await waitFor(async () => (await owned.innerText()) === "1", "one unit in the hold");
    assert.equal(await page.locator("#inventory-credits").innerText(), String(300 - cost + revenue - ironCost));
    await page.click("#compare-ports");
    assert.equal(await page.locator("#ore-comparison-quotes tr").count(), 8);
    await page.click("#price-history");
    await page.locator("#price-plot").getByText("Сейчас").waitFor();
    await page.getByRole("button", { name: "Закрыть сравнение" }).click();

    const { rows: [{ inventory }] } = await game.pool.query("SELECT inventory FROM player_inventory WHERE character_id = $1", [pilot.id]);
    assert.equal(inventory.credits, 300 - cost + revenue - ironCost);
    assert.ok(inventory.cargo.includes("ironOre"));
    assert.equal(inventory.cargo.filter((item) => item === "iridiumOre").length, 1);
    assert.equal(inventory.cargoExtras?.iridiumOre, undefined);
  });
});

test("a browser player buys a repair droid and sees it fly around the ship", { timeout: 75_000 }, async () => {
  const inventory = createInventory();
  inventory.credits = REPAIR_DROID_PRICE;
  inventory.equipment.module = null;
  const pilot = await createPilot(game, {
    nickname: "Пилот с дроидом", inventory,
  });
  await inBrowser("repair-droid", pilot, async (page) => {
    // Nearby pilots can trigger preloading before the player opens the shop.
    const model = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === "/assets/repair-droid.glb" && !url.searchParams.has("import");
    }, { timeout: 45000 });
    await page.evaluate(() => {
      const gl = WebGL2RenderingContext.prototype;
      const draw = gl.drawElements;
      const getLocation = gl.getUniformLocation;
      const setMatrix = gl.uniformMatrix4fv;
      const modelView = new WeakSet();
      const currentX = new WeakMap();
      window.repairDroidFlightBounds = { left: Infinity, right: -Infinity };
      gl.getUniformLocation = function (program, name) {
        const location = getLocation.call(this, program, name);
        if (location && name === "modelViewMatrix") modelView.add(location);
        return location;
      };
      gl.uniformMatrix4fv = function (location, transpose, data, ...args) {
        if (modelView.has(location)) currentX.set(this, data[12]);
        return setMatrix.call(this, location, transpose, data, ...args);
      };
      gl.drawElements = function (mode, count, ...args) {
        // The indexed body of the repair droid has 206 triangles.
        const x = currentX.get(this);
        if (count === 618 && Number.isFinite(x)) {
          const bounds = window.repairDroidFlightBounds;
          bounds.left = Math.min(bounds.left, x);
          bounds.right = Math.max(bounds.right, x);
        }
        return draw.call(this, mode, count, ...args);
      };
    });
    await page.getByRole("tab", { name: "Торговля" }).click();
    await page.getByRole("button", { name: "Каталог", exact: true }).click();
    await page.getByRole("button", { name: "Оборудование", exact: true }).click();
    await page.getByRole("button", { name: `Купить дроида-ремонтника за ${REPAIR_DROID_PRICE} кредитов` }).click();
    await page.getByText("Сделка проведена.", { exact: true }).waitFor();
    assert.equal(await page.locator("#inventory-credits").innerText(), "0");
    await page.getByRole("tab", { name: "Ангар" }).click();
    await page.locator("#cargo-grid").getByRole("button", { name: "Дроид-ремонтник", exact: true }).click();
    await page.getByRole("button", { name: "Установить", exact: true }).click();
    await page.getByRole("button", { name: "Модуль: Дроид-ремонтник", exact: true }).waitFor();
    await page.getByRole("button", { name: "Взлететь", exact: true }).click();
    assert.ok((await model).ok());
    await page.waitForFunction(() => {
      const { left, right } = window.repairDroidFlightBounds;
      return left < -1.4 && right > 1.4;
    }, undefined, { timeout: 20_000 });
    const { rows: [{ inventory }] } = await game.pool.query("SELECT inventory FROM player_inventory WHERE character_id = $1", [pilot.id]);
    assert.equal(inventory.equipment.module, REPAIR_DROID);
  }, { viewport: { width: 960, height: 600 } });
});

test("a flying droid repairs damage on the server and stops after unequipping", { timeout: 30_000 }, async (t) => {
  const position = { x: WORLD_SIZE / 2 - 22_000, y: WORLD_SIZE / 2 - 10_000, heading: 0 };
  const attackerInventory = createInventory();
  attackerInventory.faction = "polar";
  attackerInventory.equipment["weapon-nose"] = "starterLaser";
  const victim = await connectPilot(game, await createPilot(game, {
    nickname: "Испытатель ремонта", position,
  }));
  t.after(() => victim.room.leave());
  const attacker = await connectPilot(game, await createPilot(game, {
    nickname: "Испытатель лазера", inventory: attackerInventory, position: { ...position, y: position.y + 100 },
  }));
  t.after(() => attacker.room.leave());
  const victimId = victim.room.sessionId;
  await waitFor(() => victim.player?.repairDroid && attacker.room.state?.players?.get(victimId)?.repairDroid,
    "repair droid advertised to both clients");
  const takeHit = async () => {
    const previous = victim.player.hp;
    attacker.room.send("attack", victimId);
    const hit = await waitFor(() => victim.player.hp < previous && victim.player.hp, "a laser hit on the hull");
    attacker.room.send("attack", "");
    return hit;
  };
  const damaged = await takeHit();
  assert.equal(await waitFor(() => victim.player.hp > damaged && victim.player.hp, "the first repair tick"),
    damaged + 1);
  await waitFor(() => victim.player.hp === victim.player.maxHp, "the hull fully repaired");
  const { revision } = await victim.inventory();
  const result = await victim.inventory("inventory:move", { revision, source: "module", destination: 0 });
  assert.equal(result.equipment.module, null);
  await waitFor(() => !attacker.room.state?.players?.get(victimId)?.repairDroid, "droid removed on the other client");
  const secondHit = await takeHit();
  await new Promise((resolve) => setTimeout(resolve, 1350));
  assert.equal(victim.player.hp, secondHit);
});

test("the first delivery container and balance survive real destruction and respawn", { timeout: 45_000 }, async () => {
  const inventory = createInventory();
  assert.ok(acceptFirstDelivery(inventory));
  const sun = sunPosition(WORLD_SIZE);
  const pilot = await createPilot(game, {
    nickname: "Утрата груза", inventory, position: { x: sun.x + 810, y: sun.y, heading: 0 },
  });
  await inBrowser("lost-cargo", pilot, async (page) => {
    await page.locator("#pilot-recovery").waitFor();
    await page.locator("#pilot-recovery").waitFor({ state: "hidden" });
    await page.getByRole("tab", { name: "Задания" }).click({ timeout: 20_000 });
    await page.locator('[data-quest="firstDelivery"]').getByText("В пути").waitFor();
    await page.locator("#delivery-failure").waitFor({ state: "hidden" });
    await page.locator("#quest-fine").waitFor({ state: "hidden" });
    assert.equal(await page.locator("#inventory-credits").innerText(), "0");
    await page.getByRole("tab", { name: "Ангар" }).click();
    await page.locator("#cargo-grid").getByRole("button", { name: /Стартовый груз/ }).waitFor();
    const { rows: [saved] } = await game.pool.query("SELECT inventory, revision FROM player_inventory WHERE character_id = $1", [pilot.id]);
    assert.ok(saved.revision > 0, "A death committed an inventory update");
    assert.ok(saved.inventory.cargo.includes(DELIVERY_CARGO));
    assert.equal(saved.inventory.credits, 0);
  });
});

test("the ore exchange fits an emulated landscape phone and portrait prompts for rotation", { timeout: 45_000 }, async () => {
  await inBrowser("mobile-port", { nickname: "Мобильный пилот" }, async (page) => {
    await page.getByRole("tab", { name: "Торговля" }).click();
    await page.getByRole("table", { name: "Котировки руды в этом порту" }).waitFor();
    assert.equal(await page.getByRole("tablist", { name: "Разделы космопорта" }).getAttribute("aria-orientation"), "horizontal");
    const layout = await page.evaluate(() => {
      const table = document.querySelector(".ore-table-wrap");
      const bottom = document.querySelector("#planet-market").getBoundingClientRect().bottom;
      return {
        fitsWidth: table.scrollWidth === table.clientWidth,
        fitsHeight: table.getBoundingClientRect().bottom <= bottom,
        actionVisible: document.querySelector("#ore-order-confirm").getBoundingClientRect().bottom <= bottom,
      };
    });
    assert.deepEqual(layout, { fitsWidth: true, fitsHeight: true, actionVisible: true });
    for (const button of (await page.locator("#ore-market-quotes button[aria-label^=Купить]").all()).slice(0, 3)) {
      await button.click();
    }
    assert.equal(await page.locator("#ore-lines .order-line:visible").count(), 3);
    await page.locator("#ore-order-confirm").evaluate(button => {
      if (button.getBoundingClientRect().bottom > innerHeight) throw new Error("Order confirmation below viewport");
    });
    await page.setViewportSize({ width: 390, height: 780 });
    await page.getByRole("heading", { name: "Поверните телефон" }).waitFor();
    await page.setViewportSize({ width: 780, height: 390 });
    await page.getByRole("heading", { name: "Поверните телефон" }).waitFor({ state: "hidden" });
    await page.getByRole("table", { name: "Котировки руды в этом порту" }).waitFor();
  }, { viewport: { width: 780, height: 390 }, isMobile: true, hasTouch: true });
});

test("the game server launches, docks and pays the first delivery after a real flight", { timeout: 45_000 }, async (t) => {
  const pilot = await createPilot(game, { nickname: "Рейс до станции" });
  const client = await connectPilot(game, pilot);
  t.after(() => client.room.leave());
  await waitFor(() => client.player?.landing === "landed", "pilot docked at Lumena");
  const initial = await client.inventory();
  const accepted = await client.inventory("quest:accept", { revision: initial.revision });
  assert.equal(accepted.firstDelivery, "accepted");
  client.room.send("planet:launch");
  await waitFor(() => client.player?.landing === "", "pilot in flight");
  client.room.send("station:dock", FIRST_DELIVERY.finish);
  await waitFor(() => client.player?.landing === "landed" && client.player.dockTarget === FIRST_DELIVERY.finish,
    "arrival at the freight station", 25_000);
  const arrived = await client.inventory();
  assert.equal(arrived.wear.module, 1);
  const completed = await client.inventory("quest:deliver", { revision: arrived.revision });
  assert.equal(completed.firstDelivery, "completed");
  assert.equal(completed.credits, FIRST_DELIVERY.credits);
  assert.ok(completed.cargo.includes(DELIVERY_REWARD_ENGINE));
  const repeated = await client.inventory("quest:deliver", { revision: completed.revision });
  assert.equal(repeated.credits, completed.credits);
});

test("selecting the remote Nival gate plots a flight through the frontier sectors", { timeout: 150_000 }, async (t) => {
  const gates = jumpGates(WORLD_SIZE);
  const gate = gates.find(({ id }) => id === "gate:lumena:belt");
  const inventory = createInventory();
  inventory.shipModel = inventory.ownedShips[0].model = COURIER_HULL;
  inventory.equipment.engine = inventory.equipment["engine-secondary"] = "engine100";
  const pilot = await createPilot(game, {
    nickname: "Пилот у врат", inventory,
    position: {
      x: gate.x + gate.exitX * 220, y: gate.y + gate.exitY * 220,
      heading: Math.atan2(-gate.exitX, gate.exitY),
    },
  });
  const client = await connectPilot(game, pilot);
  t.after(() => client.room.leave());
  await waitFor(() => client.player?.landing === "", "pilot near the gate");
  const jumps = [];
  client.room.onMessage("gate:jump", (message) => jumps.push(message));
  client.room.send("gate:approach", "gate:frost-belt:nival");
  await waitFor(() => jumps.length === 5, "five jumps through the frontiers to Nival", 140_000);
  assert.deepEqual(jumps.map(({ sourceId }) => sourceId), [gate.id, "gate:belt:halo", "gate:halo:drift", "gate:drift:frost-belt", "gate:frost-belt:nival"]);
  for (const jump of jumps) {
    const source = gates.find(({ id }) => id === jump.sourceId);
    const exit = gates.find(({ id }) => id === source.exitId);
    assert.equal(exit.from, source.to);
    assert.ok(Math.hypot(jump.x - exit.x, jump.y - exit.y) < 120);
  }
});

test("Lumena patrols destroy a raider, and the Black Dock guards defend their own sector", { timeout: 80_000 }, async (t) => {
  const pirateGame = await startGame();
  let observer;
  let intruder, dockObserver;
  t.after(async () => {
    await Promise.allSettled([observer?.room.leave(), intruder?.room.leave(), dockObserver?.room.leave()]);
    await pirateGame.close();
  });
  observer = await connectPilot(pirateGame, await createPilot(pirateGame, { nickname: "Наблюдатель" }));
  const raiderId = "npc:raider:2";
  const raider = () => (dockObserver ?? observer).room.state?.players?.get(raiderId);
  await waitFor(() => observer.room.state?.players?.get("npc:patrol:0")?.attackTarget === raiderId,
    "the Lumena patrol intercepting the raider");
  assert.equal(raider().faction, PIRATE_FACTION);
  await waitFor(() => raider()?.hp === 0, "the Lumena raider destroyed by the patrol", 25_000);

  const base = pirateStationPosition(WORLD_SIZE);
  dockObserver = await connectPilot(pirateGame, await createPilot(pirateGame, {
    nickname: "Диспетчер дока", base: PIRATE_STATION_ID,
  }));
  const docked = await waitFor(() => {
    const ship = raider();
    if (ship?.landing === "landed") return { ...ship };
  }, "the raider respawned in the dock");
  assert.equal(docked.dockTarget, PIRATE_STATION_ID);
  assert.equal(docked.x, base.x);
  assert.equal(docked.y, base.y);
  assert.equal(docked.hp, docked.maxHp);
  assert.equal(docked.shield, docked.maxShield);
  assert.equal(docked.attackTarget, "");
  await waitFor(() => raider()?.landing === "launching", "the raider launching from the dock");
  await waitFor(() => {
    const ship = raider();
    return ship?.hp && !ship.landing && Math.hypot(ship.x - base.x, ship.y - base.y) > 550;
  }, "the raider starting a patrol near the dock");
  assert.ok(Math.hypot(raider().x - base.x, raider().y - base.y) < 2000);

  intruder = await connectPilot(pirateGame, await createPilot(pirateGame, {
    nickname: "Чужак у Чёрного дока", position: { x: base.x, y: base.y + 3000, heading: 0 },
  }));
  const demand = await waitFor(() => intruder.messages.find(message => message.type === "pirate:call")?.body, "pirate call");
  assert.notEqual(dockObserver.room.state.players.get("npc:raider:0")?.attackTarget, intruder.room.sessionId);
  intruder.room.send("pirate:answer", { id: demand.id, choice: "refuse" });
  await waitFor(() => dockObserver.room.state.players.get("npc:raider:0")?.attackTarget === intruder.room.sessionId,
    "the Black Dock guard intercepting an unarmed foreign pilot");
  await waitFor(() => intruder.player?.hp === 0, "the foreign pilot destroyed by the pirates", 25_000);
});

test("destroying a large asteroid in the Deep Rift scatters multiple loot piles", { timeout: 30_000 }, async (t) => {
  const field = miningSystems(WORLD_SIZE).find(({ rich }) => rich);
  const observer = await connectPilot(game, await createPilot(game, {
    nickname: "Геолог", position: { x: field.x + 6000, y: field.y, heading: 0 },
  }));
  t.after(() => observer.room.leave());
  const rocks = await waitFor(() => observer.room.state?.meteorites?.size && [...observer.room.state.meteorites], "asteroids loaded");
  const [id, rock] = rocks.filter(([, asteroid]) => Math.hypot(asteroid.x - field.x, asteroid.y - field.y) <= field.radius)
    .sort(([, a], [, b]) => b.x - a.x)[0];
  assert.ok(rock.maxHp >= 100 && rock.radius >= 80);
  const { x, y } = rock;
  const inventory = createInventory();
  inventory.shipModel = inventory.ownedShips[0].model = COURIER_HULL;
  inventory.equipment["weapon-left"] = inventory.equipment["weapon-right"] = "ion";
  const miner = await connectPilot(game, await createPilot(game, {
    nickname: "Рудокоп", inventory, position: { x: x + rock.radius + 95, y, heading: 0 },
  }));
  t.after(() => miner.room.leave());
  await waitFor(() => miner.player?.hp, "miner connected");
  miner.room.send("attack", `meteorite:${id}`);
  await waitFor(() => !observer.room.state.meteorites.has(id), "the large asteroid destroyed");
  const drops = [...observer.room.state.spaceLoot.values()].filter((loot) => Math.hypot(loot.x - x, loot.y - y) < 55);
  assert.ok(drops.length >= 3 && drops.length <= 5);
});

test("a pilot creates a corporation and a reserved ore order in port", { timeout: 55_000 }, async () => {
  const inventory = { ...createInventory(), credits: 40 };
  const pilot = await createPilot(game, { nickname: "Глава корпорации", inventory });
  await inBrowser("port-network", pilot, async page => {
    await page.click("#dock-tab-trade");
    await page.locator("#port-open").click();
    const dialog = page.locator("#port-network");
    await dialog.getByLabel("Сумма за лот, K").fill("25");
    await dialog.getByRole("button", { name: "Заказать поставку" }).click();
    await dialog.locator(".order-row").filter({ hasText: /Ваш заказ[\s\S]*25 K/ }).waitFor();
    assert.equal(await page.locator("#inventory-credits").innerText(), "15");
    await dialog.getByRole("button", { name:"Отменить" }).click();
    await dialog.getByText("Открытых заказов пока нет.").waitFor();
    assert.equal(await page.locator("#inventory-credits").innerText(), "40");
    await dialog.getByRole("button", { name: "Корпорация", exact: true }).click();
    await dialog.getByLabel("Название").fill("Горизонт");
    await dialog.getByRole("button", { name: "Создать" }).click();
    await dialog.getByText(/Горизонт · №/).waitFor();
    await dialog.getByRole("button", { name: "Закрыть" }).click();
    await dialog.waitFor({ state:"hidden" });
  }, { viewport:{ width:844,height:390 } });
});

test("a registered pilot signs out and returns to Nival by password", { timeout: 60000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(game.baseURL);
    await page.click("[data-mode=register]");
    await page.fill("#nickname", "НивальТест");
    await page.fill("#account-pass", "UI-Test-pass-54");
    await page.fill("#confirm-pass", "UI-Test-pass-54");
    assert.equal(await page.isVisible("#allegiance"), false);
    await page.click("#join");
    await page.waitForSelector("#allegiance");
    assert.equal(await page.isVisible("#game-news"), false);
    assert.equal(await page.getByRole("radio").count(), 3);
    await page.check("[value=dawn]");
    await page.check("[value=amber]");
    assert.equal(await page.isChecked("[value=dawn]"), false);
    await page.setViewportSize({ width:390, height:844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.setViewportSize({ width:1280, height:800 });
    await page.reload();
    await page.fill("#nickname", "НивальТест");
    await page.fill("#account-pass", "UI-Test-pass-54");
    await page.click("#join");
    await page.check("[value=polar]");
    await page.locator("#allegiance label").evaluateAll(labels => Promise.all(labels.map(label => {
      const art = new Image();
      art.src = getComputedStyle(label, "::before").backgroundImage.slice(5, -2);
      return art.decode();
    })));
    await page.screenshot({path:"test-results/factions.png", animations:"disabled"});
    await page.click("#join");
    await page.waitForSelector("#dock-launch");
    assert.equal(await page.innerText("#inventory-title"), "Иней");
    await page.click("#dock-tab-quests");
    assert.equal(await page.innerText("#delivery-destination"), "Торговая станция Нивали");
    await page.click("#journal-close");
    await page.click("#settings-open");
    assert.match(await page.innerText("#account-info"), /Полярный конкорд/);
    await page.click("#logout");
    await page.waitForSelector("#menu");
    await page.fill("#account-pass", "UI-Test-pass-54");
    await page.click("#join");
    await page.waitForSelector("#dock-launch");
    assert.equal(await page.innerText("#inventory-title"), "Иней");
  } finally { await page.close(); }
});

test("planet textures resolve at flight zoom and stay cached on the map", { timeout: 30000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(game.baseURL);
    const sizes = await page.evaluate(async () => {
      const { createSpaceBackdrop } = await import("/src/space-backdrop.js");
      const { remotePlanets, WORLD_SIZE } = await import("/shared/world.js");
      const { PLANET_FILL } = await import("/src/space-textures.js");
      const results = [];
      for (const body of remotePlanets(WORLD_SIZE, 0)) {
        const pixels = body.radius * 2 * 1.85 / PLANET_FILL;
        const color = body.color.slice(1).match(/../g).map(hex => parseInt(hex, 16));
        const seed = [...body.id].reduce((n, c) => Math.imul(n, 31) + c.charCodeAt(0), 0);
        let ready;
        const loaded = new Promise(resolve => { ready = resolve; });
        const backdrop = createSpaceBackdrop({ onReady: ready });
        backdrop.planet(body.id, seed, color, pixels);
        await loaded;
        const image = backdrop.planet(body.id, seed, color, pixels);
        results.push(image.width >= pixels && image === backdrop.planet(body.id, seed, color, 64));
      }
      return results;
    });
    assert.deepEqual(sizes, [true, true, true, true]);
  } finally { await page.close(); }
});

test("live space animates while stationary in all fourteen systems", { timeout: 90000 }, async () => {
  await inBrowser("live-space", { nickname: "Звездочёт" }, async page => {
    page.setDefaultTimeout(30000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", msg => { if (msg.text().startsWith("Nebula")) errors.push(msg.text()); });
    await page.getByRole("button", { name: "Взлететь", exact: true }).click();
    await page.locator("#inventory").waitFor({ state: "hidden" });
    assert.equal(await page.locator("#settings-space").isChecked(), true);
    await page.locator("#world").waitFor({ state: "visible" });
    const animated = await page.evaluate(async () => {
      const { createLiveSpace, drawTunnel } = await import("/src/live-space.js");
      const layer = createLiveSpace();
      const canvas = document.createElement("canvas");
      const c = canvas.getContext("2d");
      function render(system, time) {
        c.clearRect(0, 0, 300, 150);
        layer(c, 300, 150, 0, 0, time, system, "high");
        return canvas.toDataURL();
      }
      const { drawSkyObject } = await import("/src/sky-objects.js");
      const { travelSystems, WORLD_SIZE } = await import("/shared/world.js");
      function object(id, time, low) {
        c.clearRect(0, 0, 300, 150);
        drawSkyObject(c, id, 150, 75, .5, time, low);
        return canvas.toDataURL();
      }
      const result = travelSystems(WORLD_SIZE).map(({ id }, i) => {
        const moving = render(id, i * 20000) !== render(id, i * 20000 + 3000);
        // Isolate each landmark so moving dust cannot mask a missing or static object.
        return moving && (id === "lumena" || [true, false].every(low =>
          object(id, 1, low) !== object(id, 4, low)));
      });
      layer(c, 300, 150, 50, 0, 63100, "belt", "ultra");
      drawTunnel(c, 150, 75, 300, 150, .5);
      return result;
    });
    assert.equal(animated.length, 14);
    assert.ok(animated.every(Boolean));
    assert.deepEqual(errors, []);
  }, { reducedMotion: "no-preference" });
});

test("the location map leads to a supply outpost and requires explicit collection", { timeout: 100_000 }, async () => {
  const site = OUTPOSTS.get("outpost:lumena");
  const pilot = await createPilot(game, {
    nickname: "Гелиос", position: { x: site.x, y: site.y + 300, heading: 0 },
  });
  await inBrowser("outpost", pilot, async page => {
    page.setDefaultTimeout(30_000);
    await page.locator("#world-map-open").click();
    assert.match(await page.locator("#map-outpost").innerText(), /Солнечные паруса/);
    await page.locator("#map-outpost").click();
    await page.getByRole("button", { name: "Проложить курс", exact: true }).click();
    await page.getByRole("button", { name: "Забрать припасы" }).click();
    await page.getByRole("button", { name: /Повтор через/ }).waitFor();
    assert.equal(await page.locator("#outpost-action").isDisabled(), true);
  });
});

test("pilot pays a pirate once for safe passage through the harbor", { timeout: 60000 }, async () => {
  const base = pirateStationPosition(WORLD_SIZE);
  const inventory = createInventory();
  inventory.credits = 120;
  const pilot = await createPilot(game, {
    nickname: "Гость гавани", inventory, position: { x: base.x + 1200, y: base.y, heading: 0 },
  });
  await inBrowser("pirate-payment", pilot, async page => {
    const call = page.locator("#pirate-call");
    await call.waitFor();
    await call.getByRole("button", { name: "Заплатить 50 кр." }).click();
    await call.waitFor({ state: "hidden" });
    const { rows: [row] } = await game.pool.query("SELECT inventory FROM player_inventory WHERE character_id=$1", [pilot.id]);
    assert.equal(row.inventory.credits, 70);
    assert.ok(row.inventory.piratePassUntil > Date.now());
  });
});

test("a failed world frame preserves the pilot name and resumes 3D flight", { timeout: 60000 }, async () => {
  const sun = sunPosition(WORLD_SIZE);
  const pilot = await createPilot(game, {
    nickname: "Возврат кадра", position: { x: sun.x + 4500, y: sun.y - 1800, heading: 0 },
  });
  await inBrowser("frame-recovery", pilot, async page => {
    await page.locator("#world").waitFor();
    await page.evaluate(name => {
      const ctx = document.querySelector("#world").getContext("2d");
      const draw = ctx.drawImage.bind(ctx);
      const text = ctx.fillText.bind(ctx);
      const check = window.frameRecovery = { failed: false, fallback: false, resumed: false };
      ctx.drawImage = (source, ...args) => {
        if (source instanceof HTMLCanvasElement && source.getContext("webgl2")) {
          if (!check.failed) {
            check.failed = true;
            throw new Error("test: model layer unavailable for one frame");
          }
          if (check.fallback) check.resumed = true;
        }
        draw(source, ...args);
      };
      ctx.fillText = (label, ...args) => {
        if (check.failed && label === name && args[0] === 0) check.fallback = true;
        text(label, ...args);
      };
    }, pilot.nickname);
    await page.waitForFunction(() => window.frameRecovery.resumed);
  });
});

test("dragging cargo to storage and back keeps the stack in the chosen cell", { timeout: 60000 }, async () => {
  const inventory = { ...createInventory(), cargo: ["ironOre", "shield", null, null], cargoExtras: { ironOre: 6 } };
  const pilot = await createPilot(game, { nickname: "Кладовщик", inventory });
  await inBrowser("storage-drag", pilot, async page => {
    await page.getByRole("tab", { name: "Ангар" }).click();
    const cells = page.locator("#cargo-grid .cargo-cell");
    const storage = page.locator("#station-storage");
    const ore = storage.locator('[data-storage-item="ironOre"]');
    await cells.nth(0).locator("button").dragTo(storage);
    await ore.getByText("7").waitFor();
    await ore.locator("button").dragTo(cells.nth(3));
    await cells.nth(3).getByText("7").waitFor();
    await cells.nth(1).locator("button").dragTo(storage);
    await storage.locator('[data-storage-item="shield"]').waitFor();
  });
  const client = await connectPilot(game, pilot);
  try {
    const saved = await client.inventory();
    assert.deepEqual(saved.cargo, [null, null, null, "ironOre"]);
    assert.equal(saved.cargoExtras.ironOre, 6);
    assert.deepEqual(saved.stationStorage, { shield: 1 });
    assert.equal(saved.equipment.module, REPAIR_DROID);
  } finally { await client.room.leave(); }
});

test("the shipyard builds Vega and offers three specializations", { timeout: 60000 }, async () => {
  const inventory = { ...createInventory(), credits: 1000, cargo: ["alloy","ironOre","copperOre","cobaltOre"],
    cargoExtras: { ironOre: 5, copperOre: 3, cobaltOre: 2 } };
  inventory.ownedShips.push({ id: "materials-scout", model: COURIER_HULL, cargo: Array(8).fill(null), equipment: {} });
  await inBrowser("shipyard", { nickname: "Корабел", inventory }, async page => {
    await page.getByRole("tab", { name: "Торговля" }).click();
    await page.click("#planet-workshop");
    for (const section of ["manufacturing", "training", "insurance", "yard"]) {
      await page.click(`.workshop-nav [aria-controls="${section}"]`);
      assert.ok(await page.isVisible("#" + section));
      assert.equal(await page.locator("#workshop > section:visible").count(), 1);
    }
    await page.locator("#vega-recipe button").click();
    await page.locator("#ship-path").getByText(/в ангаре/).waitFor();
    assert.equal(await page.locator("#ship-branches li").count(), 3);
    await page.getByRole("tab", { name: "Ангар" }).click();
    await page.locator(".hangar-fleet").getByText("Вега М‑3", { exact: true }).waitFor();
  });
});

test("reconnect screen restores a dropped connection and allows login after an expired session", { timeout: 65000 }, async () => {
  await inBrowser("reconnect", { nickname: "Связист" }, async page => {
    await page.waitForSelector("#dock-launch");
    await page.addInitScript(() => {
      const NativeSocket = window.WebSocket;
      window.WebSocket = class extends NativeSocket {
        constructor(...args) {
          super(...args);
          window.gameSocket = this;
        }
      };
    });
    await page.reload();
    await page.waitForSelector("#dock-launch");
    await page.evaluate(() => {
      const dialog = document.querySelector("#reconnect");
      new MutationObserver(() => {
        if (dialog.open) window.sawReconnect = true;
      }).observe(dialog, { attributes:true, attributeFilter:["open"] });
      window.gameSocket.close();
    });
    await page.waitForFunction(() => window.sawReconnect && !document.querySelector("#reconnect").open);
    await page.waitForSelector("#dock-launch");
    const reconnectURL = "**/matchmake/reconnect/**";
    await page.route(reconnectURL, route => route.abort());
    await page.reload();
    const retry = page.getByRole("button", { name:"Повторить", exact:true });
    await retry.waitFor();
    await page.screenshot({path:"test-results/reconnect-failed.png"});
    await page.unroute(reconnectURL);
    await retry.click();
    await page.waitForSelector("#dock-launch");
    assert.equal(await page.isVisible("#reconnect"), false);
    await page.evaluate(() => {
      const key = Object.keys(sessionStorage).find(key => key.startsWith("mmo-session:"));
      sessionStorage.setItem(key, "invalid:expired");
    });
    await page.reload();
    await page.getByRole("button", { name:"Повторить", exact:true }).waitFor();
    await page.getByRole("button", { name:"Ко входу" }).click();
    await page.waitForSelector("#nickname");
    assert.equal(await page.isVisible("#reconnect"), false);
  });
});

test("camera reveals cropped planet pixels immediately and reuses gate renders", { timeout: 45000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(game.baseURL);
    const result = await page.evaluate(async () => {
      const { createPlanetRenderer } = await import("/src/planet.js");
      const { createJumpGateRenderer } = await import("/src/jump-gate-model.js");
      const planet = await createPlanetRenderer({ desert: true });
      const view = { x: 64, y: -32, extent: 64, width: 128, height: 128 };
      const image = planet(1000, 1, 0, true, 128, null, view);
      const ctx = image.getContext("2d");
      const alpha = y => ctx.getImageData(64, y, 1, 1).data[3];
      const bottomOnly = [alpha(32), alpha(100)];
      planet(1001, 1, 0, true, 128, null, { ...view, y: 64 });
      const restored = alpha(32);
      const render = await createJumpGateRenderer(Math.PI / 3);
      const first = render(.5, true);
      const pixels = first.getContext("2d").getImageData(0, 0, first.width, first.height).data;
      return { bottomOnly, restored, reused: first === render(.5, true),
        nonempty: pixels.some((value, i) => i % 4 === 3 && value > 0),
        resolutions: [first.width, render(.5, false).width] };
    });
    assert.deepEqual(result, { bottomOnly: [0, 255], restored: 255, reused: true, nonempty: true, resolutions: [256, 512] });
  } finally {
    await page.close();
  }
});

test("GPU particles render two sky batches and one mixed impact batch, then recover context", { timeout: 45000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(game.baseURL);
    const result = await page.evaluate(async () => {
      const { createParticleRenderer } = await import("/src/particles-gl.js");
      const { spiralPoints } = await import("/src/spiral.js");
      const canvas = document.createElement("canvas");
      canvas.width = 480;
      canvas.height = 180;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const gl = document.createElement("canvas").getContext("webgl2", { depth: false, antialias: false });
      const calls = [];
      const draw = gl.drawArraysInstanced.bind(gl);
      gl.drawArraysInstanced = (...args) => {
        calls.push(args[3]);
        draw(...args);
      };
      const points = Array.from({ length: 180 }, (_, i) => ({ u: i/180, v: .5, depth: .6, phase: i }));
      const layer = createParticleRenderer(points, spiralPoints, gl);
      const sky = t => {
        ctx.clearRect(0, 0, 480, 180);
        layer.draw(ctx, 480, 180, t*100, 0, 150, 0, t, [1,.6,.4], false, 180, { x: 100, y: 80, radius: 70, count: 560 });
        return canvas.toDataURL();
      };
      const visible = sky(1) !== sky(2);
      ctx.clearRect(0, 0, 480, 180);
      const batch = layer.beginBursts(ctx);
      batch.ice(80, 90, .35);
      batch.explosion(240, 90, .2, 7);
      batch.noctil(400, 90, .4, .5, 15);
      batch.flush(ctx, 480, 180, 1);
      const hits = [0,160,320].map(x => ctx.getImageData(x,0,160,180).data.some((v,i) => i%4===3 && v > 0));
      ctx.clearRect(0, 0, 480, 180);
      const empty = canvas.toDataURL();
      const { combat } = layer.beginBursts(ctx);
      combat.laser(10, 25, 150, 25, "#ffad45", 1, 1, 10, .1);
      combat.trail(175, 70, 300, 70, .9);
      combat.repair(340, 105, 460, 105, .9, 100);
      batch.flush(ctx, 480, 180, 1);
      const painted = [[80, 25], [230, 70], [400, 105]].map(([x, y]) =>
        ctx.getImageData(x, y, 1, 1).data[3] > 0);
      ctx.clearRect(0, 0, 480, 180);
      batch.flush(ctx, 480, 180, 1);
      const cleared = canvas.toDataURL() === empty;
      // Two nearby impacts share smoke but retain both flashes and debris.
      const scaled = layer.beginBursts(ctx, .75);
      scaled.blast(80, 90, .03, 7);
      scaled.blast(84, 90, .03, 8);
      const atlas = document.createElement("canvas");
      atlas.width = 128;
      atlas.height = 96;
      const ink = atlas.getContext("2d");
      ink.fillStyle = "cyan";
      ink.fillRect(16, 16, 16, 16);
      scaled.shields.add(atlas, 400, 90, 48, 9);
      scaled.flush(ctx, 480, 180, 2);
      const flash = ctx.getImageData(80, 90, 1, 1).data[0] > 0;
      const shield = ctx.getImageData(400, 90, 1, 1).data[1] > 200;
      ctx.clearRect(0, 0, 480, 180);
      scaled.flush(ctx, 480, 180, 2);
      const drained = canvas.toDataURL() === empty;
      const sparse = layer.beginBursts(ctx, .75);
      sparse.combat.trail(25, 132, 115, 132, 1);
      sparse.flush(ctx, 480, 180, 1);
      if (!ctx.getImageData(75, 132, 1, 1).data[3] || ctx.getImageData(400, 90, 1, 1).data[3] ||
          gl.isEnabled(gl.SCISSOR_TEST)) throw Error("Cropped combat layer shifted or retained old pixels");
      ctx.clearRect(0, 0, 480, 180);
      layer.drawTunnel(ctx, 240, 90, 480, 180, .5);
      const tunnel = canvas.toDataURL() !== empty;
      const error = gl.getError();
      const ext = gl.getExtension("WEBGL_lose_context");
      const wait = event => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Missing " + event)), 5000);
        gl.canvas.addEventListener(event, () => {
          clearTimeout(timer);
          // Finish dispatching the cancelable loss event before restoring.
          setTimeout(resolve, 0);
        }, { once: true });
      });
      const lost = wait("webglcontextlost");
      ext.loseContext();
      await lost;
      const stopped = !layer.ready && !layer.beginBursts(ctx);
      const restored = wait("webglcontextrestored");
      ext.restoreContext();
      await restored;
      return { visible, calls, hits, painted, cleared, flash, shield, drained, tunnel, error, stopped, ready: layer.ready && Boolean(layer.beginBursts(ctx)?.combat) };
    });
    assert.deepEqual(result, { visible: true, calls: [180, 560, 180, 560, 3, 7, 1, 2, 2, 1, 1, 180], hits: [true, true, true],
      painted: [true, true, true], cleared: true, flash: true, shield: true, drained: true, tunnel: true, error: 0, stopped: true, ready: true });
  } finally {
    await page.close();
  }
});

test("sector map reuses a padded layer while panning and invalidates it on zoom and resize", async () => {
  const page = await browser.newPage();
  try {
    await page.goto(game.baseURL);
    const result = await page.evaluate(async () => {
      const { drawMapBackground } = await import("/src/map-background.js");
      const { createStarLayers } = await import("/src/starfield.js");
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 200;
      const ctx = canvas.getContext("2d");
      const cache = {};
      const input = { size: 200, pixels: 200, left: 0, top: 0, range: 2000, topology: { zones: [] },
        stars: createStarLayers(ctx), layers: 2, opacity: .42, sun: { x: 8000, y: 4000 },
        extras: [{ exitId: "gate", x: 900, y: 800 }] };
      const render = changes => {
        const previous = cache.background;
        ctx.clearRect(0,0,200,200);
        drawMapBackground(ctx, cache, Object.assign(input, changes));
        return previous === cache.background;
      };
      render({});
      const reused = render({ left: 100 });
      // Gate centre has moved from x=90 to x=80. Its rim is at x=84.5.
      const rim = ctx.getImageData(84,80,1,1).data[3];
      const rebuilt = [render({left: 300}), render({range: 4000}), render({pixels: 300}), render({layers: 1})];
      return { reused, rim, rebuilt };
    });
    assert.ok(result.reused && result.rim > 120);
    assert.deepEqual(result.rebuilt, [false,false,false,false]);
  } finally {
    await page.close();
  }
});

test("the GPU sky combines the nebula and moving stars in one canvas copy and restores its resources", { timeout: 45000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(game.baseURL);
    const result = await page.evaluate(async () => {
      const { createParticleRenderer } = await import("/src/particles-gl.js");
      const { createStarLayers } = await import("/src/starfield.js");
      const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const gl = document.createElement("canvas").getContext("webgl2", { depth: false, antialias: false });
      const point = { u: .5, v: .5, depth: 1, phase: 0 };
      const layer = createParticleRenderer([point], [{ r: .5, angle: 0 }], gl);
      const layers = createStarLayers(ctx);
      // Test deterministic parallax independently from the moving dust.
      layers[0].seeds.set([30, 20, 2, .95]);
      const sky = { layers, count: 3, opacity: 1, image: document.createElement("canvas"),
        version: 1, field: [300, 150, 0, 0, 1, 0, "medium", 0, 0, 1] };
      let copies = 0;
      const copy = ctx.drawImage.bind(ctx);
      ctx.drawImage = (...args) => { copies++; copy(...args); };
      function frame(x) {
        ctx.clearRect(0, 0, 300, 150);
        layer.draw(ctx, 300, 150, x, 0, 0, 0, 1, [1,1,1], false, 0, null, sky);
        return ctx.canvas.toDataURL();
      }
      const first = frame(0);
      const moved = first !== frame(150);
      const repeated = first === frame(0);
      sky.field = null;
      const clouds = frame(0) !== first;
      const withoutClouds = frame(0);
      const ext = gl.getExtension("WEBGL_lose_context");
      const wait = event => new Promise(resolve => gl.canvas.addEventListener(event, () => setTimeout(resolve), { once: true }));
      const lost = wait("webglcontextlost");
      ext.loseContext();
      await lost;
      const restored = wait("webglcontextrestored");
      ext.restoreContext();
      await restored;
      return { moved, repeated, clouds, restored: layer.hasSky && frame(0) === withoutClouds, copies, error: gl.getError() };
    });
    assert.deepEqual(result, { moved: true, repeated: true, clouds: true, restored: true, copies: 6, error: 0 });
  } finally {
    await page.close();
  }
});

test("frontier panel lists stored cargo and Q activates a fitted module", { timeout:90000 }, async () => {
  const inventory = createInventory();
  inventory.stationStorage = { vespidPart:2 };
  inventory.equipment.module = "afterburner";
  await inBrowser("frontier", { nickname:"Рубежник", inventory }, async page => {
    await page.click("#frontier-dock");
    await page.locator("#frontier time").first().waitFor();
    await page.getByRole("button",{name:"Аукцион",exact:true}).click();
    await page.getByText("Открытых лотов пока нет.").waitFor();
    await page.waitForTimeout(400);
    await page.getByRole("button",{name:"Выставить",exact:true}).click();
    await page.locator("#frontier").getByText("Снять",{exact:true}).waitFor();
    await page.locator("#frontier").getByText("Закрыть").click();
    await page.click("#dock-launch");
    await page.waitForSelector("#module-q");
    await page.keyboard.press("q");
    await page.waitForSelector("#module-q:disabled");
  });
});

test("hangar opens repairs and the order ticket survives a history check", { timeout: 60_000 }, async () => {
  const inventory = { ...createInventory(), credits: 200, wear: { module: 100, 0: 30 } };
  inventory.cargo[0] = "starterLaser";
  const pilot = await createPilot(game, { nickname: "Бортмеханик", inventory });
  await inBrowser("maintenance", pilot, async page => {
    await page.click("#repair-open");
    await page.locator("#repair-list").getByText("Отключено").waitFor();
    await page.click("#repair-all");
    await page.getByText("На борту нет повреждённого оборудования.").waitFor();
    const { rows: [saved] } = await game.pool.query("SELECT inventory FROM player_inventory WHERE character_id=$1", [pilot.id]);
    assert.deepEqual(saved.inventory.wear, {});
    assert.equal(saved.inventory.credits, 134);
    await page.click("#port-open");
    const ticket = page.locator("#port-body");
    await ticket.locator("select[name=item]").selectOption("starterLaser");
    await ticket.locator("input[name=total]").fill("74");
    await page.click('[data-page="history"]');
    await ticket.getByText("Сделок в этом порту пока нет.").waitFor();
    await page.click('[data-page="orders"]');
    assert.equal(await ticket.locator("input[name=total]").inputValue(), "74");
  });
});
