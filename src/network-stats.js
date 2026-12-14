export function monitorConnection(room) {
  const panel = document.querySelector("#flight-metrics");
  const label = document.querySelector("#network-metrics");
  if (!panel || !label) return;
  let previous = 0;
  label.textContent = "";
  room.onMessage("stats:pong", ({ sent, tick, online }) => {
    previous = performance.now();
    label.textContent = `Пинг ${Math.round(previous - sent)} мс · Тик p95 ${tick} мс · Онлайн ${online}`;
  });
  const timer = setInterval(() => {
    if (panel.hidden || document.hidden || !room.connection.isOpen) return;
    if (performance.now() - previous > 5000) label.textContent = "Пинг —";
    room.send("stats:ping", performance.now());
  }, 2000);
  room.onLeave(() => clearInterval(timer));
}
