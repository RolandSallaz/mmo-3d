const clock = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });

export function plotPrices(plot, points) {
  if (!points.length) {
    plot.textContent = "В этом порту нет котировок.";
    return;
  }
  const live = points.at(-1);
  const series = points.filter(point => point === live || live.time - point.time >= 60_000);
  const low = Math.min(...series.map(p => p.bid)) - 1;
  const high = Math.max(...series.map(p => p.ask)) + 1;
  const start = series[0].time;
  const x = p => 36 + 374 * (p.time - start) / (live.time - start || 1);
  const y = price => 14 + 126 * (high - price) / (high - low);
  const paths = ["ask", "bid"].map(key => {
    const path = series.map((p, i) => (i ? "L" : "M") + x(p) + " " + y(p[key])).join(" ");
    return `<g stroke="var(--${key === "ask" ? "buy" : "sell"})" fill="none">
      <path d="${path}" stroke-width="2.5" />
      <circle cx="${x(live)}" cy="${y(live[key])}" r="3" stroke-width="3" /></g>`;
  });
  const grid = [...new Set([high, Math.round((high + low) / 2), low])].map(price =>
    `<path d="M36 ${y(price)} H418" stroke="#30465c"/><text x="0" y="${y(price) + 4}">${price}</text>`);
  const graph = `<svg viewBox="0 0 420 175" role="img" aria-label="Котировки в кредитах за единицу">
    ${grid.join("")}${paths.join("")}
    <text x="36" y="166">${clock.format(start)}</text><text x="418" y="166" text-anchor="end">${clock.format(live.time)}</text>
    </svg>`;
  plot.innerHTML = `<div class="price-values"><b>Купить · ${live.ask} кр.</b><b>Продать · ${live.bid} кр.</b></div>
    <p>Последние 24 ч · шаг 5 мин · запас ${live.stock} ед.</p>
    ${series.length > 1 ? graph : "<p>Первая котировка получена. График появится, когда накопятся данные.</p>"}
    <table class="ore-table"><thead><tr><th>Время</th><th>Купить</th><th>Продать</th><th>Запас</th></tr></thead>
    <tbody>${series.slice(-5).reverse().map(p => `<tr><td>${p === live ? "Сейчас" : clock.format(p.time)}</td>
      <td>${p.ask}</td><td>${p.bid}</td><td>${p.stock}</td></tr>`).join("")}</tbody></table>`;
}
