import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { acceptFirstDelivery, createInventory } from "../../server/inventory.js";
import { CONTRACT_CARGO, DELIVERY_PORTS, FIRST_DELIVERY, deliveryTerms } from "../../shared/delivery-contracts.js";
import { COURIER_HULL, DELIVERY_CARGO, DELIVERY_REWARD_ENGINE } from "../../shared/inventory.js";
import { PIRATE_FACTION, PIRATE_STATION_ID, WORLD_SIZE, jumpGates, miningSystems, pirateStationPosition, sunPosition } from "../../shared/world.js";
import { connectPilot, createPilot, startGame, waitFor } from "./game.js";

let game;
let browser;

before(async () => {
  game = await startGame();
  browser = await chromium.launch({
    channel: process.env.E2E_BROWSER_CHANNEL || undefined,
    args: ["--disable-gpu", "--disable-webgl"],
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
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  try {
    await context.tracing.start({ snapshots: true });
    if (pilot.token) {
      await page.addInitScript(({ key, token }) => localStorage.setItem(key, token), {
        key: `mmo-character:${game.endpoint}:${pilot.nickname.toLowerCase()}`, token: pilot.token,
      });
    }
    await page.goto(game.baseURL);
    await page.getByRole("textbox", { name: "Ник", exact: true }).fill(pilot.nickname);
    await page.getByRole("button", { name: "Начать игру" }).click();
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

test("a new browser player accepts the first quest, sees the container and launches", { timeout: 45_000 }, async () => {
  await inBrowser("first-quest", { nickname: "Первый рейс" }, async (page) => {
    await page.getByRole("tab", { name: "Задания" }).click();
    const first = page.locator('[data-quest="firstDelivery"]');
    await first.getByText("Доступен").waitFor();
    assert.match(await page.locator("#delivery-distance").innerText(), /460/);
    await page.locator("#quest-fine").waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Принять задание" }).click();
    await first.getByText("В пути").waitFor();
    await page.getByRole("tab", { name: "Ангар" }).click();
    await page.locator("#cargo-grid").getByRole("button", { name: /Груз Люмены/ }).waitFor();
    await page.getByRole("button", { name: "Взлететь", exact: true }).click();
    await page.locator("#inventory").waitFor({ state: "hidden" });
    await page.locator("#world").waitFor();
    await page.getByRole("button", { name: "Открыть карту", exact: true }).click();
    const map = page.locator("#world-map-hud");
    await map.locator("#world-map").hover();
    assert.equal(await map.getByRole("tooltip").innerText(), "Веспар · Звезда");
  });
});

test("sound settings are available at the port and in flight, and persist on reload", { timeout: 55_000 }, async () => {
  await inBrowser("sound-settings", { nickname: "Пилот со своим звуком" }, async (page) => {
    const inventory = page.locator("#inventory");
    const openSettings = page.getByRole("button", { name: "Настройки", exact: true });
    const settings = page.getByRole("dialog", { name: "Настройки", exact: true });
    await inventory.getByRole("button", { name: "Настройки", exact: true }).click();
    const sliders = ["Общая громкость", "Музыка", "Эффекты"].map((name) => settings.getByRole("slider", { name, exact: true }));
    const enabled = settings.getByRole("checkbox", { name: "Включить звук" });
    assert.equal(await enabled.isChecked(), true);
    assert.deepEqual(await Promise.all(sliders.map((slider) => slider.inputValue())), ["62", "28", "100"]);
    await sliders[0].fill("74");
    await sliders[1].fill("16");
    await sliders[2].fill("43");
    assert.equal(await sliders[1].getAttribute("aria-valuetext"), "16%");
    await enabled.uncheck();
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "hidden" });
    await inventory.getByRole("button", { name: "Взлететь", exact: true }).click();
    await inventory.waitFor({ state: "hidden" });
    await openSettings.click();
    assert.equal(await enabled.isChecked(), false);
    await settings.getByRole("button", { name: "Готово", exact: true }).click();

    await page.reload();
    await openSettings.click();
    assert.deepEqual(await Promise.all(sliders.map((slider) => slider.inputValue())), ["74", "16", "43"]);
    assert.equal(await enabled.isChecked(), false);
    await enabled.check();
    assert.deepEqual(await Promise.all(sliders.map((slider) => slider.inputValue())), ["74", "16", "43"]);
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
    await progress.getByRole("button", { name: /Доставить груз.*Иней.*На карте/ }).click();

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
    assert.equal(await map.locator("#galaxy-route").innerText(), "3 прыжка · Люмена → Дальний пояс → Инейный пояс → Ниваль");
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
    assert.equal(await map.getByRole("status").innerText(), "3 прыжка · Люмена → Дальний пояс → Инейный пояс → Ниваль");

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
    const owned = row.getByRole("cell").nth(2);
    const amount = page.getByRole("spinbutton", { name: "Количество" });
    await row.getByRole("button", { name: "Купить · Иридиевая руда" }).click();
    await amount.fill("2");
    const buy = page.getByRole("button", { name: /Купить · \d+ кр\./ });
    const cost = Number((await buy.innerText()).match(/\d+/)[0]);
    await buy.click();
    await page.getByText("Сделка проведена.", { exact: true }).waitFor();
    await waitFor(async () => (await owned.innerText()) === "2", "two units in the hold");
    assert.equal(await page.locator("#inventory-credits").innerText(), String(300 - cost));

    await row.getByRole("button", { name: "Продать · Иридиевая руда" }).click();
    await amount.fill("1");
    const sell = page.getByRole("button", { name: /Продать · \d+ кр\./ });
    const revenue = Number((await sell.innerText()).match(/\d+/)[0]);
    await sell.click();
    await page.getByText("Сделка проведена.", { exact: true }).waitFor();
    await waitFor(async () => (await owned.innerText()) === "1", "one unit in the hold");
    assert.equal(await page.locator("#inventory-credits").innerText(), String(300 - cost + revenue));
    assert.equal(await page.locator("#ore-comparison-quotes tr").count(), 6);

    const { rows: [{ inventory }] } = await game.pool.query("SELECT inventory FROM player_inventory WHERE character_id = $1", [pilot.id]);
    assert.equal(inventory.credits, 300 - cost + revenue);
    assert.equal(inventory.cargo.filter((item) => item === "iridiumOre").length, 1);
    assert.equal(inventory.cargoExtras?.iridiumOre, undefined);
  });
});

test("the first delivery container and balance survive real destruction and respawn", { timeout: 45_000 }, async () => {
  const inventory = createInventory();
  assert.ok(acceptFirstDelivery(inventory));
  const sun = sunPosition(WORLD_SIZE);
  const pilot = await createPilot(game, {
    nickname: "Утрата груза", inventory, position: { x: sun.x + 810, y: sun.y, heading: 0 },
  });
  await inBrowser("lost-cargo", pilot, async (page) => {
    await page.getByRole("tab", { name: "Задания" }).click({ timeout: 20_000 });
    await page.locator('[data-quest="firstDelivery"]').getByText("В пути").waitFor();
    await page.locator("#delivery-failure").waitFor({ state: "hidden" });
    await page.locator("#quest-fine").waitFor({ state: "hidden" });
    assert.equal(await page.locator("#inventory-credits").innerText(), "0");
    await page.getByRole("tab", { name: "Ангар" }).click();
    await page.locator("#cargo-grid").getByRole("button", { name: /Груз Люмены/ }).waitFor();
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
  const completed = await client.inventory("quest:deliver", { revision: accepted.revision });
  assert.equal(completed.firstDelivery, "completed");
  assert.equal(completed.credits, FIRST_DELIVERY.credits);
  assert.ok(completed.cargo.includes(DELIVERY_REWARD_ENGINE));
  const repeated = await client.inventory("quest:deliver", { revision: completed.revision });
  assert.equal(repeated.credits, completed.credits);
});

test("selecting the remote Nival gate plots a flight through both home belts", { timeout: 90_000 }, async (t) => {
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
  await waitFor(() => jumps.length === 3, "three jumps through the belts to Nival", 80_000);
  assert.deepEqual(jumps.map(({ sourceId }) => sourceId), [gate.id, "gate:belt:frost-belt", "gate:frost-belt:nival"]);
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
  let intruder;
  t.after(async () => {
    await Promise.allSettled([observer?.room.leave(), intruder?.room.leave()]);
    await pirateGame.close();
  });
  observer = await connectPilot(pirateGame, await createPilot(pirateGame, { nickname: "Наблюдатель" }));
  const raiderId = "npc:raider:2";
  const raider = () => observer.room.state?.players?.get(raiderId);
  await waitFor(() => observer.room.state?.players?.get("npc:patrol:0")?.attackTarget === raiderId,
    "the Lumena patrol intercepting the raider");
  assert.equal(raider().faction, PIRATE_FACTION);
  await waitFor(() => raider()?.hp === 0, "the Lumena raider destroyed by the patrol", 25_000);

  const base = pirateStationPosition(WORLD_SIZE);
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
  await waitFor(() => observer.room.state.players.get("npc:raider:0")?.attackTarget === intruder.room.sessionId,
    "the Black Dock guard intercepting an unarmed foreign pilot");
  await waitFor(() => intruder.player?.hp === 0, "the foreign pilot destroyed by the pirates", 25_000);
});

test("destroying a large asteroid in the Deep Rift scatters multiple loot piles", { timeout: 30_000 }, async (t) => {
  const observer = await connectPilot(game, await createPilot(game, { nickname: "Геолог" }));
  t.after(() => observer.room.leave());
  const field = miningSystems(WORLD_SIZE).find(({ rich }) => rich);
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
