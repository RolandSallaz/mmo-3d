export class TickStats {
  samples = new Float64Array(150);
  count = 0;
  p95 = 0;
  record(elapsed) {
    this.samples[this.count++ % this.samples.length] = elapsed;
    if (this.count % 30 === 0) {
      const window = this.samples.slice(0, Math.min(this.count, this.samples.length)).sort();
      this.p95 = Math.round(window[Math.ceil(window.length * .95) - 1] * 100) / 100;
    }
  }

  bind(room) {
    const last = new WeakMap();
    room.onMessage("stats:ping", (client, sent) => {
      const now = performance.now();
      if (!Number.isFinite(sent) || now - (last.get(client) ?? -Infinity) < 500) return;
      last.set(client, now);
      client.send("stats:pong", { sent, tick: this.p95, online: room.state.roster.size });
    });
  }
}
