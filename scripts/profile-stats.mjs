// Gera os cartões do perfil a partir do calendário de contribuições do GitHub:
//   <dir>/stats.svg    → total, sequência atual e maior sequência
//   <dir>/activity.svg → contribuições por mês desde a primeira contribuição
// Uso: node scripts/profile-stats.mjs <usuario> <dir>             (precisa de GITHUB_TOKEN)
//      node scripts/profile-stats.mjs --from-json dias.json <dir>  (teste local)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const FONT = "-apple-system,Segoe UI,Helvetica,Arial,sans-serif";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (n) => n.toLocaleString("en-US");
const fmtDate = (iso, withYear = true) => {
  const d = new Date(iso + "T00:00:00Z");
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}${withYear ? `, ${d.getUTCFullYear()}` : ""}`;
};

async function gql(query, variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${process.env.GITHUB_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors ?? json));
  return json.data;
}

async function fetchDays(login) {
  const { user } = await gql(`query($login: String!) { user(login: $login) { createdAt } }`, { login });
  const now = new Date();
  const byDate = new Map();
  for (let y = new Date(user.createdAt).getUTCFullYear(); y <= now.getUTCFullYear(); y++) {
    const to = y === now.getUTCFullYear() ? now.toISOString() : `${y}-12-31T23:59:59Z`;
    const data = await gql(
      `query($login: String!, $from: DateTime!, $to: DateTime!) { user(login: $login) {
        contributionsCollection(from: $from, to: $to) { contributionCalendar {
          weeks { contributionDays { date contributionCount } } } } } }`,
      { login, from: `${y}-01-01T00:00:00Z`, to },
    );
    for (const w of data.user.contributionsCollection.contributionCalendar.weeks)
      for (const d of w.contributionDays) byDate.set(d.date, d.contributionCount);
  }
  return [...byDate].map(([date, count]) => ({ date, count }));
}

function computeStats(days) {
  days = days.filter((d) => d.date <= new Date().toISOString().slice(0, 10)).sort((a, b) => a.date.localeCompare(b.date));
  const firstIdx = days.findIndex((d) => d.count > 0);
  const active = firstIdx < 0 ? [] : days.slice(firstIdx);
  const total = active.reduce((s, d) => s + d.count, 0);

  let longest = { len: 0 }, run = null;
  for (const d of active) {
    if (d.count > 0) {
      run = run ? { ...run, len: run.len + 1, end: d.date } : { len: 1, start: d.date, end: d.date };
      if (run.len > longest.len) longest = run;
    } else run = null;
  }

  // A sequência atual não quebra só porque hoje ainda não teve contribuição.
  let i = active.length - 1;
  if (i >= 0 && active[i].count === 0) i--;
  let current = { len: 0 };
  for (; i >= 0 && active[i].count > 0; i--)
    current = { len: current.len + 1, start: active[i].date, end: current.end ?? active[i].date };

  const months = new Map();
  for (const d of active) {
    const k = d.date.slice(0, 7);
    months.set(k, (months.get(k) ?? 0) + d.count);
  }
  return { total, first: active[0]?.date, longest, current, months: [...months] };
}

function statsCard({ total, first, longest, current }) {
  const W = 840, H = 170;
  const range = (s) => (s.len ? `${fmtDate(s.start)} – ${fmtDate(s.end)}` : "—");
  const col = (cx, value, label, sub, accent) => `
  <text x="${cx}" y="78" text-anchor="middle" class="${accent ? "big accent" : "big"}">${value}</text>
  <text x="${cx}" y="108" text-anchor="middle" class="label">${label}</text>
  <text x="${cx}" y="132" text-anchor="middle" class="sub">${sub}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img"
  aria-label="${fmt(total)} total contributions, current streak ${current.len} days, longest streak ${longest.len} days">
<style>
  .big{font:700 30px ${FONT};fill:#e6edf3} .accent{fill:#3fb950}
  .label{font:600 14px ${FONT};fill:#e6edf3} .sub{font:12px ${FONT};fill:#8b949e}
</style>
<rect width="${W}" height="${H}" rx="8" fill="#0d1117"/>
<line x1="${W / 3}" x2="${W / 3}" y1="36" y2="${H - 36}" stroke="#21262d"/>
<line x1="${(2 * W) / 3}" x2="${(2 * W) / 3}" y1="36" y2="${H - 36}" stroke="#21262d"/>
${col(W / 6, fmt(total), "Total contributions", first ? `Since ${fmtDate(first)}` : "—")}
${col(W / 2, `${current.len} ${current.len === 1 ? "day" : "days"}`, "Current streak", range(current), true)}
${col((5 * W) / 6, `${longest.len} days`, "Longest streak", range(longest))}
</svg>
`;
}

function activityChart({ total, months }) {
  const W = 840, H = 260, L = 44, R = 20, T = 56, B = 36;
  const pw = W - L - R, ph = H - T - B;
  const rawMax = Math.max(1, ...months.map(([, c]) => c));
  const step = Math.max(5, Math.ceil(rawMax / 4 / 10) * 10);
  const max = step * 4;
  const x = (i) => L + (i / Math.max(1, months.length - 1)) * pw;
  const y = (v) => T + ph - (v / max) * ph;
  const pts = months.map(([, c], i) => [x(i), y(c)]);
  const line = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join("");
  const area = `${line}L${x(months.length - 1).toFixed(1)},${T + ph}L${L},${T + ph}Z`;

  const grid = [0, 1, 2, 3, 4].map((k) => {
    const v = k * step, gy = y(v).toFixed(1);
    return `<line x1="${L}" x2="${W - R}" y1="${gy}" y2="${gy}" stroke="#21262d"/>` +
      `<text x="${L - 8}" y="${gy}" class="axis" text-anchor="end" dominant-baseline="middle">${v}</text>`;
  }).join("");

  // Um rótulo por ano, no mês de janeiro (ou no primeiro mês da série).
  const ticks = months.map(([k], i) => {
    if (i !== 0 && !k.endsWith("-01")) return "";
    const anchor = i === 0 ? "start" : "middle";
    return `<text x="${x(i).toFixed(1)}" y="${H - 12}" class="axis" text-anchor="${anchor}">${k.slice(0, 4)}</text>`;
  }).join("");

  const bi = months.reduce((b, m, i) => (m[1] > months[b][1] ? i : b), 0);
  const [bk, bc] = months[bi];
  const bx = pts[bi][0], by = pts[bi][1];
  const label = `${MONTHS[+bk.slice(5) - 1]} ${bk.slice(0, 4)}: ${bc}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img"
  aria-label="Monthly contributions: ${fmt(total)} since ${months[0][0].slice(0, 4)}">
<style>
  .title{font:600 16px ${FONT};fill:#e6edf3} .sub{font:12px ${FONT};fill:#8b949e} .axis{font:11px ${FONT};fill:#8b949e}
</style>
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#3fb950" stop-opacity=".35"/><stop offset="1" stop-color="#3fb950" stop-opacity="0"/>
</linearGradient></defs>
<rect width="${W}" height="${H}" rx="8" fill="#0d1117"/>
<text x="20" y="28" class="title">Monthly contributions</text>
<text x="${W - R}" y="28" class="sub" text-anchor="end">${fmt(total)} since ${months[0][0].slice(0, 4)}</text>
${grid}
<path d="${area}" fill="url(#g)"/>
<path d="${line}" fill="none" stroke="#3fb950" stroke-width="2" stroke-linejoin="round"/>
<circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="4" fill="#3fb950" stroke="#0d1117" stroke-width="2"/>
<text x="${(bx - 8).toFixed(1)}" y="${(by - 4).toFixed(1)}" class="sub" text-anchor="end">${label}</text>
${ticks}
</svg>
`;
}

const args = process.argv.slice(2);
const fromJson = args[0] === "--from-json";
const days = fromJson ? JSON.parse(readFileSync(args[1], "utf8")) : await fetchDays(args[0]);
const outDir = args[fromJson ? 2 : 1];
const stats = computeStats(days);
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "stats.svg"), statsCard(stats));
writeFileSync(join(outDir, "activity.svg"), activityChart(stats));
console.log(`total=${stats.total} first=${stats.first} current=${stats.current.len} longest=${stats.longest.len}`);
