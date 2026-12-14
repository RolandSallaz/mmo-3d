import { setTimeout as delay } from "node:timers/promises";
import { startGame, createPilot, connectPilot, waitFor } from "../e2e/game.js";

const count = Number(process.argv[2] ?? 16);
const seconds = Number(process.argv[3] ?? 15);
if (!Number.isInteger(count) || count < 1 || count > 32 || !Number.isInteger(seconds) || seconds < 5 || seconds > 300) {
  throw new Error("Usage: node tests/bench/room.js [1..32 pilots] [5..300 seconds]");
}
const game = await startGame();
const pilots = [];
const ticks = [], rtts = [];
let patches = 0;
const bases = ["planet", "arid", "planet:nival:0", "planet:saffron:1"];
try {
  for (let i = 0; i < count; i++) {
    const base = bases[i % bases.length];
    const pilot = await connectPilot(game, await createPilot(game, { nickname: "Bench-" + i, base }));
    pilots.push(pilot);
    await waitFor(() => pilot.player, "pilot");
    pilot.room.onStateChange(() => patches++);
    pilot.room.onMessage("stats:pong", ({ sent, tick }) => {
      ticks.push(tick);
      rtts.push(performance.now() - sent);
    });
  }
  if (new Set(pilots.map(p => p.room.roomId)).size !== 1) throw new Error("Expected one room");
  for (const { room, player } of pilots) {
    const id = player.dockTarget;
    room.send(id.startsWith("planet:") ? "remote-planet:launch" : id + ":launch", id);
  }
  await waitFor(() => pilots.every(p => p.player?.landing === ""), "launch");
  patches = 0;
  const start = performance.now();
  for (let i = 0; i < seconds; i++) {
    for (const { room, player } of pilots) {
      room.send("stats:ping", performance.now());
      if (i % 5 === 0) room.send("move", { x: player.x + 450, y: player.y + 250 });
    }
    await delay(1000);
  }
  if (!ticks.length || pilots.some(p => !p.room.connection.isOpen)) throw new Error("Disconnected or missing telemetry");
  const elapsed = (performance.now() - start) / 1000;
  console.log({ count, seconds: elapsed.toFixed(1), maxWindowTickP95Ms: Math.max(...ticks),
    localPingP95Ms: rtts.sort((a,b) => a-b)[Math.ceil(.95*rtts.length)-1].toFixed(2),
    patchesPerSecondPerPilot: (patches / count / elapsed).toFixed(1) });
} finally {
  await Promise.allSettled(pilots.map(p => p.room.leave()));
  await game.close();
}
