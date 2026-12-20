import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@colyseus/sdk";
import { Pool } from "pg";
import { createServer as createViteServer } from "vite";
import { createInventory } from "../../server/inventory.js";

export async function waitFor(check, description, timeout = 10_000) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(40);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function freePort() {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  listener.close();
  await once(listener, "close");
  return port;
}

function startProcess(script, args, env) {
  const child = spawn(process.execPath, [script, ...args], {
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let output = "";
  let error;
  child.on("error", (failure) => { error = failure; });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk) => { output = (output + chunk).slice(-6000); });
  }
  return {
    async ready(url, accept) {
      try {
        await waitFor(async () => {
          if (error) throw error;
          if (child.exitCode !== null) throw new Error(`Exited with code ${child.exitCode}`);
          const response = await fetch(url, { signal: AbortSignal.timeout(750) }).catch(() => undefined);
          if (!response) return false;
          await response.body?.cancel();
          return accept(response);
        }, script, 15_000);
      } catch (failure) {
        throw new Error(`${script}: ${failure.message}\n${output}`, { cause: failure });
      }
    },
    async close() {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, "exit");
      child.kill();
      await exited;
    },
  };
}

export async function startGame() {
  const database = process.env.E2E_DATABASE_URL;
  if (!database) throw new Error("Set E2E_DATABASE_URL to a PostgreSQL database for the end-to-end tests.");
  const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 5000 });
  const schema = `mmo_e2e_${randomBytes(8).toString("hex")}`;
  const services = [];
  let createdSchema = false;
  let pool;
  let cacheDir;
  async function close() {
    try {
      await Promise.all(services.map((service) => service.close()));
      await pool?.end();
      if (createdSchema) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await admin.end();
      if (cacheDir && dirname(await realpath(cacheDir)) === await realpath(tmpdir())) {
        await rm(cacheDir, { recursive: true, force: true });
      }
    }
  }

  try {
    const url = new URL(database);
    const options = url.searchParams.get("options");
    url.searchParams.set("options", [options, `-c search_path=${schema}`].filter(Boolean).join(" "));
    const isolatedDatabase = url.toString();
    await admin.query(`CREATE SCHEMA ${schema}`);
    createdSchema = true;
    pool = new Pool({ connectionString: isolatedDatabase, connectionTimeoutMillis: 5000 });

    const gamePort = await freePort();
    const endpoint = `http://127.0.0.1:${gamePort}`;
    const server = startProcess("server/index.js", [], { PORT: String(gamePort), DATABASE_URL: isolatedDatabase });
    services.push(server);
    await server.ready(endpoint, ({ status }) => status < 500);

    const webPort = await freePort();
    const baseURL = `http://127.0.0.1:${webPort}`;
    cacheDir = await mkdtemp(join(tmpdir(), "mmo-e2e-vite-"));
    const web = await createViteServer({
      cacheDir,
      define: { "import.meta.env.VITE_COLYSEUS_URL": JSON.stringify(endpoint) },
      server: { host: "127.0.0.1", port: webPort, strictPort: true, hmr: false },
    });
    services.push({ close: () => web.close() });
    await web.listen();
    return { endpoint, baseURL, pool, close };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function createPilot(game, { nickname, inventory = createInventory(), base = "planet", position = null }) {
  const token = randomBytes(32).toString("hex");
  const id = createHash("sha256").update(token).digest("hex");
  await game.pool.query(
    "INSERT INTO player_inventory (character_id, nickname, inventory, last_base, flight_position) VALUES ($1, $2, $3, $4, $5)",
    [id, nickname, inventory, base, position],
  );
  return { token, id, nickname };
}

export async function connectPilot(game, pilot) {
  const room = await new Client(game.endpoint).joinOrCreate("world", { nickname: pilot.nickname, inventoryToken: pilot.token, damageBatches: true });
  const messages = [];
  room.onMessage("*", (type, body) => messages.push({ type, body }));
  return {
    room, messages,
    get player() { return room.state?.players?.get(room.sessionId); },
    async inventory(type = "inventory:get", body) {
      const from = messages.length;
      room.send(type, body);
      return waitFor(() => {
        const message = messages.slice(from).find(({ type }) => type === "inventory:state" || type === "inventory:error");
        if (message?.type === "inventory:error") throw new Error(message.body);
        return message?.body;
      }, type);
    },
  };
}
