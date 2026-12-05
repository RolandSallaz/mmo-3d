import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { acceptFirstDelivery, createInventory } from "../../server/inventory.js";
import { FIRST_DELIVERY } from "../../shared/delivery-contracts.js";
import { COURIER_HULL, DELIVERY_CARGO, DELIVERY_REWARD_ENGINE } from "../../shared/inventory.js";
import { PIRATE_STATION_ID, WORLD_SIZE, jumpGates, pirateStationPosition, sunPosition } from "../../shared/world.js";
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

test("the game server takes a ship through a gate and places it at the reciprocal exit", { timeout: 30_000 }, async (t) => {
  const gates = jumpGates(WORLD_SIZE);
  const gate = gates.find(({ id }) => id === "gate:lumena:nival");
  const exit = gates.find(({ id }) => id === gate.exitId);
  const pilot = await createPilot(game, {
    nickname: "Пилот у врат",
    position: {
      x: gate.x + gate.exitX * 220, y: gate.y + gate.exitY * 220,
      heading: Math.atan2(-gate.exitX, gate.exitY),
    },
  });
  const client = await connectPilot(game, pilot);
  t.after(() => client.room.leave());
  await waitFor(() => client.player?.landing === "", "pilot near the gate");
  let jump;
  client.room.onMessage("gate:jump", (message) => { jump = message; });
  client.room.send("gate:approach", gate.id);
  await waitFor(() => jump, "jump through the Lumena–Nival gate");
  assert.equal(jump.sourceId, gate.id);
  assert.ok(Math.hypot(jump.x - exit.x, jump.y - exit.y) < 120);
});

test("the Lumena raider respawns at the Black Dock and jumps back to its patrol", { timeout: 40_000 }, async (t) => {
  const observer = await connectPilot(game, await createPilot(game, { nickname: "Наблюдатель" }));
  t.after(() => observer.room.leave());
  const raiderId = "npc:raider:2";
  const raider = () => observer.room.state?.players?.get(raiderId);
  const sun = sunPosition(WORLD_SIZE);
  const nearLumena = (ship) => Math.hypot(ship.x - sun.x, ship.y - sun.y) < 10_000;
  const target = await waitFor(() => {
    const ship = raider();
    if (ship?.hp && !ship.landing && nearLumena(ship)) return { x: ship.x, y: ship.y };
  }, "the raider on its Lumena patrol");

  const inventory = createInventory();
  inventory.shipModel = inventory.ownedShips[0].model = COURIER_HULL;
  inventory.equipment["weapon-left"] = inventory.equipment["weapon-right"] = "ion";
  const attacker = await connectPilot(game, await createPilot(game, {
    nickname: "Охотник за пиратами", inventory, position: { x: target.x + 55, y: target.y, heading: 0 },
  }));
  t.after(() => attacker.room.leave());
  await waitFor(() => attacker.player?.hp, "the armed pilot ready to attack");
  attacker.room.send("attack", raiderId);
  await waitFor(() => raider()?.hp === 0, "the Lumena raider destroyed");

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
  await waitFor(() => raider()?.hp && !raider().landing && nearLumena(raider()), "the raider returning through the gate", 15_000);
});
