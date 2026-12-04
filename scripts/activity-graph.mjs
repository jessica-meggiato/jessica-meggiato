// Gera um gráfico de área com as contribuições por semana dos últimos 12 meses.
// Uso: node scripts/activity-graph.mjs <usuario> <saida.svg>   (precisa de GITHUB_TOKEN)
//      node scripts/activity-graph.mjs --from-json dias.json <saida.svg>  (teste local)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

async function fetchDays(user) {
  const query = `query($login: String!) {
    user(login: $login) { contributionsCollection { contributionCalendar {
      weeks { contributionDays { date contributionCount } } } } } }`;
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${process.env.GITHUB_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables: { login: user } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors ?? json));
  return json.data.user.contributionsCollection.contributionCalendar.weeks
    .flatMap((w) => w.contributionDays)
    .map((d) => ({ date: d.date, count: d.contributionCount }));
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function render(days) {
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) {
    const chunk = days.slice(i, i + 7);
    weeks.push({ date: chunk[0].date, count: chunk.reduce((s, d) => s + d.count, 0) });
  }
  const total = days.reduce((s, d) => s + d.count, 0);
  const W = 840, H = 260, L = 44, R = 20, T = 56, B = 36;
  const pw = W - L - R, ph = H - T - B;
  const rawMax = Math.max(1, ...weeks.map((w) => w.count));
  const step = Math.max(1, Math.ceil(rawMax / 4 / 5) * 5);
  const max = step * 4;
  const x = (i) => L + (i / Math.max(1, weeks.length - 1)) * pw;
  const y = (v) => T + ph - (v / max) * ph;
  const pts = weeks.map((w, i) => [x(i), y(w.count)]);
  const line = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join("");
  const area = `${line}L${x(weeks.length - 1).toFixed(1)},${T + ph}L${L},${T + ph}Z`;

  const grid = [0, 1, 2, 3, 4].map((k) => {
    const v = k * step, gy = y(v).toFixed(1);
    return `<line x1="${L}" x2="${W - R}" y1="${gy}" y2="${gy}" class="grid"/>` +
      `<text x="${L - 8}" y="${gy}" class="axis" text-anchor="end" dominant-baseline="middle">${v}</text>`;
  }).join("");

  let lastMonth = -1;
  const ticks = weeks.map((w, i) => {
    const m = new Date(w.date + "T00:00:00Z").getUTCMonth();
    if (m === lastMonth) return "";
    lastMonth = m;
    if (i === 0) return "";
    return `<text x="${x(i).toFixed(1)}" y="${H - 12}" class="axis" text-anchor="middle">${MONTHS[m]}</text>`;
  }).join("");

  const best = weeks.reduce((a, b) => (b.count > a.count ? b : a));
  const bi = weeks.indexOf(best);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Contribuições por semana: ${total} no último ano">
<style>
  .bg{fill:#0d1117} .title{font:600 16px -apple-system,Segoe UI,Helvetica,Arial,sans-serif;fill:#e6edf3}
  .sub{font:12px -apple-system,Segoe UI,Helvetica,Arial,sans-serif;fill:#8b949e}
  .axis{font:11px -apple-system,Segoe UI,Helvetica,Arial,sans-serif;fill:#8b949e}
  .grid{stroke:#21262d;stroke-width:1} .line{fill:none;stroke:#3fb950;stroke-width:2;stroke-linejoin:round}
</style>
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#3fb950" stop-opacity=".35"/><stop offset="1" stop-color="#3fb950" stop-opacity="0"/>
</linearGradient></defs>
<rect class="bg" width="${W}" height="${H}" rx="8"/>
<text x="${L - 24}" y="28" class="title">Contribuições por semana</text>
<text x="${W - R}" y="28" class="sub" text-anchor="end">${total} no último ano</text>
${grid}
<path d="${area}" fill="url(#g)"/>
<path d="${line}" class="line"/>
<circle cx="${pts[bi][0].toFixed(1)}" cy="${pts[bi][1].toFixed(1)}" r="4" fill="#3fb950" stroke="#0d1117" stroke-width="2"/>
${ticks}
</svg>
`;
}

const args = process.argv.slice(2);
const days = args[0] === "--from-json"
  ? JSON.parse(readFileSync(args[1], "utf8"))
  : await fetchDays(args[0]);
const out = args[args[0] === "--from-json" ? 2 : 1];
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, render(days));
console.log(`ok: ${out}`);
