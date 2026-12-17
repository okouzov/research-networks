/* NRN BG member area — "Мониторинг и трафик": live traffic of the network from Cacti, drawn as an animated map.
   Two views: the Sofia core with its upstreams (GÉANT, BIX, ISPs) and member links, and the national map of Bulgaria.
   Data: member/netmon.php (24 h, 5-minute steps; longer ranges per link on demand). Refreshes every 5 minutes while open. */
(() => {
const { $, L } = RN;
const NS = 'http://www.w3.org/2000/svg';
const API = 'member/netmon.php';
const W = 1200, H = 680;
const REFRESH = 300;                       /* seconds */
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

let TOPO = null, DATA = null, LINKS = [], VIEW = 'core', timer = null, nextAt = 0, busy = false, started = false, HOVER = null;

/* ---------- helpers ---------- */
const lg = () => RN.lang === 'en' ? 'en' : 'bg';
const LT = (bg, en) => lg() === 'en' ? en : bg;           /* plain text for SVG, which is redrawn on a language change */
const T = (o) => o ? (o[lg()] || o.bg || '') : '';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function fmtBps(v, short) {
  if (v == null || !isFinite(v)) return '—';
  const u = [[1e9, 'Gb/s'], [1e6, 'Mb/s'], [1e3, 'kb/s'], [1, 'b/s']].find(([d]) => v >= d) || [1, 'b/s'];
  const x = v / u[0], s = (x >= 100 || short ? x.toFixed(x >= 10 ? 0 : 1) : x.toFixed(x >= 10 ? 1 : 2));
  return (lg() === 'bg' ? s.replace('.', ',') : s) + ' ' + u[1];
}
const pct = v => (v * 100 >= 10 ? (v * 100).toFixed(0) : (v * 100).toFixed(1)).replace('.', lg() === 'bg' ? ',' : '.') + '%';
const timeStr = t => new Date(t * 1000).toLocaleTimeString(lg() === 'bg' ? 'bg-BG' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
/* load colour: cyan when idle, through green and amber to red near saturation */
const STOPS = [[0, [62, 230, 255]], [.05, [71, 240, 162]],   /* blue = almost empty, then green */ [.3, [255, 211, 106]], [.6, [255, 159, 67]], [.85, [255, 77, 109]], [1, [255, 77, 109]]];
function loadColor(u, a = 1) {
  u = Math.max(0, Math.min(1, u || 0)); let i = 0; while (i < STOPS.length - 2 && u > STOPS[i + 1][0]) i++;
  const [u0, c0] = STOPS[i], [u1, c1] = STOPS[i + 1], k = (u - u0) / ((u1 - u0) || 1);
  const c = c0.map((v, j) => Math.round(v + (c1[j] - v) * k)); return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}
async function get(a, q = {}) {
  const r = await fetch(`${API}?a=${a}&${new URLSearchParams(q)}`, { credentials: 'same-origin' }); const d = await r.json();
  if (!d.ok) throw d.error || { bg: 'Грешка.', en: 'Error.' }; return d;
}
async function post(a, json) {
  const r = await fetch(`${API}?a=${a}`, { method: 'POST', credentials: 'same-origin', headers: { 'X-NRN': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(json) });
  const d = await r.json(); if (!d.ok) throw d.error || { bg: 'Грешка.', en: 'Error.' }; return d;
}
function loadScript(src) { return new Promise((ok, no) => { if ([...document.scripts].some(s => s.src === src)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }

/* summary of one Cacti series: now, average, peak, 95th percentile, share of valid samples */
function stats(s) {
  if (!s) return null;
  const v = s.in.map((x, i) => [x, s.out[i]]).filter(([a, b]) => a != null || b != null);
  if (!v.length) return { none: true };
  const last = v[v.length - 1], tot = v.map(([a, b]) => Math.max(a || 0, b || 0)).sort((a, b) => a - b);
  const avg = k => v.reduce((m, r) => m + (r[k] || 0), 0) / v.length;
  return { inNow: last[0] || 0, outNow: last[1] || 0, inAvg: avg(0), outAvg: avg(1), peak: tot[tot.length - 1], p95: tot[Math.floor(tot.length * .95) - 1] || tot[tot.length - 1], valid: v.length / s.in.length };
}

/* ---------- boot ---------- */
RN.netmon = { show: () => { if (!started) { started = true; boot(); } else { if (Date.now() / 1000 > nextAt) refresh(); kick(); } } };

async function boot() {
  const box = $('#nm');
  box.innerHTML = skeleton();
  bindUi();
  try { await Promise.all([loadScript('https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js').then(() => loadScript('https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js')), get('topo').then(d => { TOPO = d.topo; })]); }
  catch (e) { return status('err', e.bg ? e : { bg: 'Картата не можа да се зареди.', en: 'The map could not be loaded.' }); }
  await refresh();
  setInterval(tick, 1000);
  document.addEventListener('rn:lang', () => { if (DATA) { draw(); panel(); } });
  addEventListener('resize', fitCanvas);
  if (document.querySelector('[data-op]:not([hidden])')) $('#nmCfgBtn').hidden = false;
}

function skeleton() {
  return `<div class="nmBar">
      <div class="nmSeg" role="tablist">
        <button type="button" data-view="core" class="on">${L('Ядро и свързаност', 'Core and connectivity')}</button>
        <button type="button" data-view="nat">${L('Национална мрежа', 'National network')}</button></div>
      <div class="nmStatus"><span class="nmDot" id="nmDot"></span><span id="nmStat">${L('Зареждане…', 'Loading…')}</span></div>
      <button type="button" class="nmIcon" id="nmCfgBtn" hidden title="Cacti" aria-label="Cacti">⚙</button></div>
    <div class="nmMap"><div class="nmStage card" id="nmStage"><svg id="nmSvg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-label="network map"></svg><canvas id="nmCanvas"></canvas><svg id="nmOver" class="nmTopSvg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"></svg>
      <div class="nmTip" id="nmTip" hidden></div>
      <div class="nmLegend"><span>${L('Натоварване', 'Load')}</span><i></i><b>0%</b><b>50%</b><b>100%</b></div></div>
      <div class="nmWork" id="nmWork" role="note" hidden><svg class="wipIco" viewBox="0 0 120 120" aria-hidden="true"><g class="wipGear"><path d="M60 22l6 1 2 9 7 3 8-5 8 8-5 8 3 7 9 2v12l-9 2-3 7 5 8-8 8-8-5-7 3-2 9H54l-2-9-7-3-8 5-8-8 5-8-3-7-9-2V54l9-2 3-7-5-8 8-8 8 5 7-3 2-9z" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><circle cx="60" cy="60" r="13" fill="none" stroke="currentColor" stroke-width="4"/></g><g class="wipCone"><path d="M84 112l12-40h6l12 40z" fill="var(--am)"/><path d="M89 96h20M86 106h26" stroke="#0b1530" stroke-width="5"/><rect x="78" y="110" width="42" height="6" rx="2" fill="var(--am)"/></g></svg>
        <p>${L('Уважаеми колеги, нашата система за национален мониторинг и визуализация на мрежата е в процес на ъпгрейд и в момента настоящата графика не показва реални данни. За актуална статистика можете да се обърнете към нашия център за управление на мрежата.', 'Dear colleagues, our national network monitoring and visualisation system is being upgraded, and this map does not currently show real data. For up-to-date statistics, please contact our network operations centre.')}</p></div></div>
    <div class="nmKpis" id="nmKpis"></div>
    <div class="nmTop card" id="nmTop"></div>
    <dialog class="nmDlg" id="nmDlg"><div class="nmDlgIn"><button type="button" class="nmX" data-close aria-label="×">×</button><div id="nmDlgBody"></div></div></dialog>
    <dialog class="nmDlg" id="nmCfg"><form class="nmDlgIn" id="nmCfgForm"><button type="button" class="nmX" data-close aria-label="×">×</button>
      <h3>${L('Достъп до Cacti', 'Cacti access')}</h3>
      <p class="note mbSmall">${L('Сайтът чете трафика от сървъра за мониторинг с отделен акаунт само за четене. Паролата се пази на сървъра и не се показва отново.', 'The site reads traffic from the monitoring server with a separate read-only account. The password is kept on the server and never shown again.')}</p>
      <label class="mbField"><span>${L('Адрес на Cacti', 'Cacti address')}</span><input name="base" placeholder="http://netmon.acad.bg/cacti"></label>
      <label class="mbField"><span>${L('Потребител', 'User name')}</span><input name="user" autocomplete="off"></label>
      <label class="mbField"><span>${L('Парола', 'Password')}</span><input name="pass" type="password" autocomplete="new-password"></label>
      <p class="mbErr" id="nmCfgErr" hidden></p><p class="mbOk" id="nmCfgOk" hidden></p>
      <div class="nmRow"><button class="btn pri" type="submit">${L('Запази и провери', 'Save and test')}</button><button class="btn" type="button" id="nmCfgClear">${L('Премахни акаунта', 'Remove the account')}</button></div></form></dialog>`;
}

function bindUi() {
  const box = $('#nm');
  box.addEventListener('click', e => {
    const v = e.target.closest('[data-view]'); if (v) { VIEW = v.dataset.view; box.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('on', b === v)); draw(); return; }
    const l = e.target.closest('[data-g]'); if (l && VIEW === 'nat' && l.closest('#nmSvg')) return;      /* the national map has no current figures to open */
    if (l) { openLink(+l.dataset.g); return; }
    if (e.target.closest('[data-close]') || e.target.matches('dialog')) e.target.closest('dialog')?.close();
    if (e.target.closest('#nmCfgBtn')) openCfg();
  });
  const svg = $('#nmSvg'), tip = $('#nmTip');
  const point = e => {
    const el = e.target.closest('[data-g]'); const g = el ? +el.dataset.g : null;
    if (g !== HOVER) { HOVER = g; svg.querySelectorAll('.nmLk').forEach(p => p.classList.toggle('hov', +p.dataset.g === g)); }
    if (!el) { tip.hidden = true; return; }
    const lk = LINKS.find(k => k.g === g); if (!lk) return;
    const r = $('#nmStage').getBoundingClientRect();
    tip.innerHTML = tipHtml(lk); tip.hidden = false;
    const x = e.clientX - r.left, y = e.clientY - r.top;
    tip.style.left = Math.min(x + 16, r.width - tip.offsetWidth - 8) + 'px'; tip.style.top = Math.max(8, y - tip.offsetHeight - 12) + 'px';
  };
  svg.addEventListener('pointermove', point); svg.addEventListener('pointerdown', point);
  svg.addEventListener('pointerleave', () => { tip.hidden = true; HOVER = null; svg.querySelectorAll('.nmLk.hov').forEach(p => p.classList.remove('hov')); });
  $('#nmCfgForm').addEventListener('submit', saveCfg);
  $('#nmCfgClear').addEventListener('click', clearCfg);
}
function tipHtml(lk) {
  if (VIEW === 'nat') return `<b>${esc(lk.name)}</b><span class="nmNo">${L('Няма актуална информация', 'No up-to-date information')}</span>`;
  const s = lk.st;
  if (!s || s.none) return `<b>${esc(lk.name)}</b><span class="nmNo">${L('Няма данни от мониторинга', 'No monitoring data')}</span>`;
  return `<b>${esc(lk.name)}</b><span>↓ ${fmtBps(s.inNow)} &nbsp; ↑ ${fmtBps(s.outNow)}</span><span>${L('Пик 24 ч', 'Peak 24 h')}: ${fmtBps(s.peak)} · ${L('Капацитет', 'Capacity')} ${lk.cap} Gb/s</span><span class="nmTipU" style="color:${loadColor(lk.u)}">${pct(lk.u)}</span>`;
}

/* ---------- data ---------- */
async function refresh() {
  if (busy) return; busy = true;
  try { DATA = await get('data'); build(); draw(); panel(); status(DATA.demo ? 'demo' : 'live'); }
  catch (e) { status('err', e); if (!DATA) $('#nmStage').classList.add('empty'); }
  busy = false; nextAt = Date.now() / 1000 + REFRESH;
}
function tick() {
  const v = !$('#nm')?.closest('.mbView')?.hidden;
  if (v && Date.now() / 1000 >= nextAt && !document.hidden) refresh();
  else if (DATA) status(DATA.demo ? 'demo' : 'live');
}
function status(kind, err) {
  const dot = $('#nmDot'), st = $('#nmStat'); if (!dot) return;
  dot.className = 'nmDot ' + kind;
  if (kind === 'err') { st.innerHTML = L(err?.bg || 'Грешка', err?.en || 'Error'); return; }
  const left = Math.max(0, Math.round(nextAt - Date.now() / 1000)), mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  st.innerHTML = kind === 'demo'
    ? L(`ДЕМО данни · няма настроен достъп до Cacti`, `DEMO data · no Cacti access set`)
    : L(`На живо · ${timeStr(DATA.updated)} · следващо след ${mm}`, `Live · ${timeStr(DATA.updated)} · next in ${mm}`);
}

/* every link of the topology with its current numbers */
function build() {
  const t = TOPO, city = Object.fromEntries(t.cities.map(c => [c.id, c])), dev = Object.fromEntries(t.core.devices.map(d => [d.id, d]));
  const mk = (l, kind, extra = {}) => {
    const s = DATA.graphs[l.g], st = stats(s), cap = l.cap || 1;
    const u = st && !st.none ? Math.max(st.inNow, st.outNow) / (cap * 1e9) : 0;
    return { ...l, ...extra, kind, st, cap, u, series: s, name: T(l) || T(extra.label) || (s && s.title) || ('#' + l.g) };
  };
  LINKS = [
    ...t.backbone.map(l => mk(l, 'bb')),
    ...t.sites.map(l => mk(l, 'site')),
    ...(t.local || []).map(l => mk(l, 'loc')),             /* drawn only: between two member circles, no Cacti graph */
    ...t.core.internal.map(l => mk(l, 'int', { label: { bg: `${l.a} ↔ ${l.b}`, en: `${l.a} ↔ ${l.b}` } })),
    ...t.core.upstreams.map(l => mk(l, 'up')),
    ...t.core.members.map(l => mk(l, 'mem'))
  ];
  LINKS.forEach(l => { if (l.kind === 'int') l.name = `${T(dev[l.a])} ↔ ${T(dev[l.b])}`; if (l.kind === 'bb' && !T(l)) l.name = `${T(city[l.a])} – ${T(city[l.b])}`; });
}

/* ---------- KPIs and the list of busiest links ---------- */
function sum(filter, k) { return LINKS.filter(filter).reduce((m, l) => m + (l.st && !l.st.none ? l.st[k] : 0), 0); }
function panel() {
  const up = l => l.kind === 'up', ge = l => l.kind === 'up' && l.grp === 'geant', isp = l => l.kind === 'up' && l.grp !== 'geant', mem = l => l.kind === 'mem';
  const live = new Set(LINKS.filter(l => l.st && !l.st.none).map(l => l.g)).size, uniq = new Set(LINKS.filter(l => l.kind !== 'loc').map(l => l.g)).size;
  const peakUp = (() => { const ser = LINKS.filter(up).map(l => l.series).filter(Boolean); if (!ser.length) return 0;
    const n = Math.max(...ser.map(s => s.in.length)); let m = 0; for (let i = 0; i < n; i++) m = Math.max(m, ser.reduce((a, s) => a + (s.in[i] || 0), 0)); return m; })();
  const k = (lab, v, sub, cls = '') => `<div class="nmKpi ${cls}"><small>${lab}</small><b>${v}</b><span>${sub}</span></div>`;
  $('#nmKpis').innerHTML =
    k(L('GÉANT · към нас', 'GÉANT · inbound'), fmtBps(sum(ge, 'inNow')), L(`навън ${fmtBps(sum(ge, 'outNow'))}`, `outbound ${fmtBps(sum(ge, 'outNow'))}`), 'vi') +
    k(L('Интернет и пиъринг', 'Internet and peering'), fmtBps(sum(isp, 'inNow')), L(`навън ${fmtBps(sum(isp, 'outNow'))}`, `outbound ${fmtBps(sum(isp, 'outNow'))}`), 'cy') +
    k(L('Към членовете', 'To the members'), fmtBps(sum(mem, 'outNow')), L(`от членовете ${fmtBps(sum(mem, 'inNow'))}`, `from members ${fmtBps(sum(mem, 'inNow'))}`), 'gr') +
    k(L('Пик на входа за 24 ч', 'Inbound peak, 24 h'), fmtBps(peakUp), L('всички външни връзки', 'all external links'), 'am') +
    k(L('Линии с данни', 'Links with data'), `${live} / ${uniq}`, L('останалите не се отчитат в Cacti', 'the rest are not polled in Cacti'), 'gy');
  const top = [...new Map(LINKS.filter(l => l.st && !l.st.none && l.kind !== 'int').map(l => [l.g, l])).values()]
    .sort((a, b) => Math.max(b.st.inNow, b.st.outNow) - Math.max(a.st.inNow, a.st.outNow)).slice(0, 10);
  $('#nmTop').innerHTML = `<h3>${L('Най-натоварени линии в момента', 'Busiest links right now')}</h3><div class="nmList">` + top.map(l => `
    <button type="button" class="nmItem" data-g="${l.g}"><span class="nmName">${esc(l.name)}</span>${spark(l.series, 150, 30)}
      <span class="nmNum">↓ ${fmtBps(l.st.inNow, 1)}<br>↑ ${fmtBps(l.st.outNow, 1)}</span>
      <span class="nmBarU"><i style="width:${Math.max(2, Math.min(100, l.u * 100))}%;background:${loadColor(l.u)}"></i><em>${pct(l.u)} / ${l.cap}G</em></span></button>`).join('') + '</div>';
}
function spark(s, w, h) {
  if (!s) return '';
  const v = s.in.map((x, i) => Math.max(x || 0, s.out[i] || 0)), m = Math.max(1, ...v), n = v.length;
  const p = v.map((y, i) => `${(i / (n - 1) * w).toFixed(1)},${(h - y / m * (h - 2) - 1).toFixed(1)}`).join(' ');
  return `<svg class="nmSpark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="0,${h} ${p} ${w},${h}" class="a"/><polyline points="${p}" class="l"/></svg>`;
}

/* ---------- drawing ---------- */
let LANES = [];            /* sampled paths for the particles */
/* two widths only: 100G links are 2.5 times thicker than all the others */
function width(l) { return (l.cap >= 100 ? 2.5 : 1) * 2.6; }

function draw() {
  if (!TOPO || !DATA) return;
  const svg = $('#nmSvg'); HOVER = null;
  svg.innerHTML = `<defs>
      <radialGradient id="nmHalo"><stop offset="0" stop-color="#3ee6ff" stop-opacity=".45"/><stop offset="1" stop-color="#3ee6ff" stop-opacity="0"/></radialGradient>
      <radialGradient id="nmHaloV"><stop offset="0" stop-color="#8f7dff" stop-opacity=".5"/><stop offset="1" stop-color="#8f7dff" stop-opacity="0"/></radialGradient>
      <pattern id="nmGrid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="rgba(120,170,255,.05)"/></pattern></defs>
    <rect width="${W}" height="${H}" fill="url(#nmGrid)"/><g id="nmBg"></g><g id="nmLinks"></g><g id="nmNodes"></g><g id="nmLabels"></g>`;
  $('#nmOver').innerHTML = ''; $('#nmWork').hidden = VIEW !== 'nat';
  ['#nm .nmStatus', '#nmLead'].forEach(q => { const el = $(q); if (el) el.style.visibility = VIEW === 'nat' ? 'hidden' : ''; });      /* no "Live" claims over the illustrative map; the space stays, so the tabs do not jump */
  (VIEW === 'core' ? drawCore : drawNat)(svg);
  requestAnimationFrame(() => { sampleLanes(); fitCanvas(); kick(); });
}
/* national map while the system is being upgraded: every line moves with made-up traffic (the notice on the map says so);
   fixed per link, so it does not jump on refresh. The real figures in l.st are not touched. */
function simulate(l) {
  const r = (l.g * 137 % 101) / 101, u = .02 + r * r * .33, bps = u * l.cap * 1e9;
  l.sim = { u, inNow: bps, outNow: bps * (.35 + (l.g * 53 % 61) / 100) };
}
function linkPath(l, d, cls = '') {
  const nat = VIEW === 'nat', s = nat ? l.sim : l.st, u = nat ? s.u : l.u, none = !s || s.none;
  return `<path class="nmLk ${none ? 'none' : ''} ${cls}" data-g="${l.g}" d="${d}" stroke="${none ? 'rgba(150,170,210,.28)' : loadColor(u, .55)}" stroke-width="${width(l)}"/>
    <path class="nmHit" data-g="${l.g}" d="${d}"/>`;
}

/* --- core view: upstreams on the left, the four routers in the middle, members on the right --- */
function drawCore(svg) {
  const dev = { 'sf-br': [590, 330], 'sf-cr-1': [700, 190], 'sf-cr-2': [700, 470], 'sf-br-1': [490, 520] };
  const ups = LINKS.filter(l => l.kind === 'up'), mems = LINKS.filter(l => l.kind === 'mem'), ints = LINKS.filter(l => l.kind === 'int');
  const col = (arr, x, y0, y1) => arr.map((l, i) => [x, arr.length < 2 ? (y0 + y1) / 2 : y0 + (y1 - y0) * i / (arr.length - 1)]);
  const order = { geant: 0, bix: 1, isp: 2 };
  ups.sort((a, b) => order[a.grp] - order[b.grp]);
  const devOrder = { 'sf-cr-1': 0, 'sf-br': 1, 'sf-cr-2': 2, 'sf-br-1': 3 };
  mems.sort((a, b) => devOrder[a.dev] - devOrder[b.dev]);
  const up = col(ups, 250, 60, H - 50), mm = col(mems, 940, 30, H - 26);
  const curve = ([x1, y1], [x2, y2]) => { const mx = (x1 + x2) / 2; return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`; };
  let lk = '', nd = '', lb = '';
  /* group brackets on the left */
  const groups = [['geant', 'GÉANT', '#8f7dff'], ['bix', 'BIX', '#3ee6ff'], ['isp', LT('Интернет', 'Internet'), '#47f0a2']];
  let bg = '';
  groups.forEach(([g, name, c]) => { const ys = ups.map((l, i) => l.grp === g ? up[i][1] : null).filter(v => v != null); if (!ys.length) return;
    bg += `<path d="M30,${ys[0] - 10} h-8 V${ys[ys.length - 1] + 10} h8" fill="none" stroke="${c}" stroke-opacity=".5"/><text class="nmGrp" x="12" y="${(ys[0] + ys[ys.length - 1]) / 2}" fill="${c}" transform="rotate(-90 12 ${(ys[0] + ys[ys.length - 1]) / 2})" text-anchor="middle">${name}</text>`; });
  $('#nmBg', svg).innerHTML = bg + `<circle cx="590" cy="330" r="200" fill="url(#nmHalo)" opacity=".5"/>`;
  ups.forEach((l, i) => { l.path = curve(up[i], dev[l.dev] || dev['sf-br']); l.dir = 1; lk += linkPath(l, l.path);
    nd += `<circle class="nmEnd" cx="${up[i][0]}" cy="${up[i][1]}" r="5.5" fill="${l.grp === 'geant' ? '#8f7dff' : l.grp === 'bix' ? '#3ee6ff' : '#47f0a2'}"/>`;
    lb += `<text class="nmLbl end" x="${up[i][0] - 12}" y="${up[i][1] + 4}" data-g="${l.g}">${esc(l.name)}</text><text class="nmVal end" x="${up[i][0] - 12}" y="${up[i][1] + 17}">${l.st && !l.st.none ? '↓ ' + fmtBps(l.st.inNow, 1) : LT('няма данни', 'no data')}</text>`; });
  mems.forEach((l, i) => { l.path = curve(dev[l.dev] || dev['sf-br'], mm[i]); l.dir = -1; lk += linkPath(l, l.path);
    nd += `<circle class="nmEnd" cx="${mm[i][0]}" cy="${mm[i][1]}" r="4.5" fill="#47f0a2"/>`;
    lb += `<text class="nmLbl" x="${mm[i][0] + 10}" y="${mm[i][1] + 1}" data-g="${l.g}">${esc(l.name)}</text><text class="nmVal" x="${mm[i][0] + 10}" y="${mm[i][1] + 13}">${l.st && !l.st.none ? '↑ ' + fmtBps(l.st.outNow, 1) : LT('няма данни', 'no data')}</text>`; });
  ints.forEach(l => { const a = dev[l.a], b = dev[l.b]; l.path = `M${a[0]},${a[1]} L${b[0]},${b[1]}`; l.dir = 1; lk += linkPath(l, l.path, 'int'); });
  let top = '';             /* routers and their names go on the layer above the particles */
  TOPO.core.devices.forEach(d => { const [x, y] = dev[d.id], big = d.role === 'hub';
    top += `<g class="nmDev ${big ? 'hub' : ''}"><circle cx="${x}" cy="${y}" r="${big ? 30 : 20}" class="ring"/><circle cx="${x}" cy="${y}" r="${big ? 22 : 14}" class="core"/>
      <text x="${x}" y="${y + 4}" text-anchor="middle" class="nmDevId">${big ? 'BR' : d.id.replace('sf-', '').toUpperCase()}</text></g>`;
    /* name positions picked by hand: [dx, dy, anchor] */
    const [dx, dy, an] = ({ 'sf-br': [-72, -34, 'start'], 'sf-cr-2': [16, -20, 'start'], 'sf-br-1': [-38, 34, 'start'] })[d.id] || [0, -(big ? 40 : 28), 'middle'];
    top += `<text class="nmDevName" x="${x + dx}" y="${y + dy}" text-anchor="${an}">${esc(T(d))}</text>`; });
  $('#nmLinks', svg).innerHTML = lk; $('#nmNodes', svg).innerHTML = nd; $('#nmLabels', svg).innerHTML = lb; $('#nmOver').innerHTML = top;
}

/* --- national view: map of Bulgaria, backbone between cities, member sites around each city --- */
let LAND = null;
function drawNat(svg) {
  const BBOX = { type: 'MultiPoint', coordinates: [[22.36, 41.24], [28.61, 44.22]] };
  const proj = d3.geoMercator().fitExtent([[60, 50], [W - 220, H - 40]], BBOX);
  const P = ([lo, la]) => proj([lo, la]);
  const C = Object.fromEntries(TOPO.cities.map(c => { const [x, y] = P([c.lon, c.lat]); return [c.id, { ...c, x, y }]; }));
  const land = () => { if (LAND) $('#nmBg', svg).innerHTML = `<path class="nmLand" d="${d3.geoPath(proj)(LAND)}"/>`; };
  if (LAND) land(); else fetch('https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json').then(r => r.json()).then(t => { LAND = topojson.feature(t, t.objects.countries).features.find(f => f.id === '100'); if (VIEW === 'nat') land(); }).catch(() => {});
  let lk = '', nd = '';
  LINKS.forEach(simulate);
  LINKS.filter(l => l.kind === 'bb').forEach(l => { const a = C[l.a], b = C[l.b];
    if (l.bend) { const [cx, cy] = P(l.bend); l.path = `M${a.x},${a.y} Q${cx},${cy} ${b.x},${b.y}`; } else l.path = `M${a.x},${a.y} L${b.x},${b.y}`;
    l.dir = 1; lk += linkPath(l, l.path, 'bb'); });
  /* sites fan out around their city */
  const byCity = {}, at = {}; LINKS.filter(l => l.kind === 'site').forEach(l => (byCity[l.city] = byCity[l.city] || []).push(l));
  Object.entries(byCity).forEach(([cid, arr]) => { const c = C[cid]; const r = 46, a0 = -Math.PI / 2 - (arr.length - 1) * .32;
    arr.forEach((l, i) => { const a = a0 + i * .64, o = l.at;   /* 'at': hand-placed offset from the city */
      const x = o ? c.x + o[0] : c.x + Math.cos(a) * r, y = o ? c.y + o[1] : c.y + Math.sin(a) * r * .85;
      at[l.g] = [x, y];
      if (!l.noline) { l.path = `M${x.toFixed(1)},${y.toFixed(1)} L${c.x},${c.y}`; l.dir = 1; lk += linkPath(l, l.path, 'site'); }
      nd += `<circle class="nmSite" cx="${x}" cy="${y}" r="4" data-g="${l.g}"/>`; }); });
  LINKS.filter(l => l.kind === 'loc').forEach(l => { const pt = (g, c) => g ? at[g] : C[c] && [C[c].x, C[c].y], p = pt(l.from, l.a), q = pt(l.to, l.b);   /* between two member circles, or two cities */ if (!p || !q) return;
    const mid = l.bend ? `Q${P(l.bend).map(v => v.toFixed(1)).join(',')} ` : 'L';   /* 'bend' [lon, lat]: a gentle arc */
    l.path = `M${p[0].toFixed(1)},${p[1].toFixed(1)} ${mid}${q[0].toFixed(1)},${q[1].toFixed(1)}`; l.dir = 1; lk += linkPath(l, l.path, l.a ? 'bb' : 'site'); });
  /* Sofia: everything in the core view, shown here as one glowing hub */
  const s = C.sof, coreSum = sum(l => l.kind === 'up', 'inNow');
  nd += `<circle cx="${s.x}" cy="${s.y}" r="70" fill="url(#nmHaloV)"/>`;
  let top = '';             /* cities and their names on the layer above the particles */
  TOPO.cities.forEach(c0 => { const c = C[c0.id], hub = c.hub;
    top += `<g class="nmCity ${hub ? 'hub' : ''}"><circle cx="${c.x}" cy="${c.y}" r="${hub ? 13 : 7}" class="ring"/><circle cx="${c.x}" cy="${c.y}" r="${hub ? 7 : 3.5}" class="core"/></g>`;
    const [dx, dy, an] = c.label || (hub ? [-18, 30, 'end'] : [10, -10, 'start']);
    top += `<text class="nmCityT ${hub ? 'hub' : ''}" x="${c.x + dx}" y="${c.y + dy}" text-anchor="${an}">${esc(T(c))}</text>`; });
  const [sx, sy] = TOPO.cities.find(c => c.id === 'sof').label || [-18, 30];   /* the sub-line follows the name */
  top += `<text class="nmVal nmHalo" x="${Math.min(s.x + sx, s.x - 18)}" y="${s.y + sy + 16}" text-anchor="end">${LT('външен трафик', 'external traffic')}</text>`
    + `<text class="nmVal nmHalo" x="${Math.min(s.x + sx, s.x - 18)}" y="${s.y + sy + 29}" text-anchor="end">↓ ${fmtBps(coreSum, 1)}</text>`;
  $('#nmLinks', svg).innerHTML = lk; $('#nmNodes', svg).innerHTML = nd; $('#nmOver').innerHTML = top;
}

/* ---------- particles ---------- */
function sampleLanes() {
  LANES = [];
  $('#nmSvg').querySelectorAll('.nmLk').forEach(p => {
    const l = LINKS.find(k => k.g === +p.dataset.g && k.path === p.getAttribute('d')), st = l && (VIEW === 'nat' ? l.sim : l.st); if (!st || st.none) return;
    const len = p.getTotalLength(), n = Math.max(12, Math.min(160, Math.round(len / 6))), pts = [];
    for (let i = 0; i <= n; i++) { const q = p.getPointAtLength(len * i / n); pts.push([q.x, q.y]); }
    const lane = (bps, rev) => { if (!bps) return null; const u = bps / (l.cap * 1e9);
      const rate = Math.min(4, .15 + Math.log10(1 + bps / 1e6) * .55);      /* particles per second */
      return { l, pts, len, rev, u, rate, speed: 55 + Math.min(1, Math.sqrt(u)) * 150, size: Math.min(3.2, 1.3 + Math.log10(1 + bps / 1e7) * .8), acc: Math.random(), parts: [] }; };
    /* "in" flows from the far end towards the router, "out" away from it */
    const a = lane(st.inNow, l.dir === -1 ? true : false), b = lane(st.outNow, l.dir === -1 ? false : true);
    [a, b].forEach(x => { if (x) { LANES.push(x); for (let t = 0; t < 4; t++) step(x, .5); } });
  });
}
let raf = 0, last = 0;
function fitCanvas() {
  const cv = $('#nmCanvas'), svg = $('#nmSvg'); if (!cv) return;
  const r = svg.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px';
}
function kick() { if (!raf && !reduce) { last = performance.now(); raf = requestAnimationFrame(frame); } else if (reduce) frame(performance.now()); }
function step(ln, dt) {
  ln.acc += ln.rate * dt;
  while (ln.acc >= 1) { ln.acc -= 1; ln.parts.push(Math.random() * 6); }
  const d = ln.speed * dt; ln.parts = ln.parts.map(p => p + d).filter(p => p < ln.len);
}
function frame(now) {
  raf = 0;
  const view = $('#nm')?.closest('.mbView'); if (!view || view.hidden || document.hidden) return;   /* stops by itself when the tab is left */
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  const cv = $('#nmCanvas'), ctx = cv.getContext('2d'), svg = $('#nmSvg');
  const r = svg.getBoundingClientRect(), k = Math.min(r.width / W, r.height / H), ox = (r.width - W * k) / 2, oy = (r.height - H * k) / 2, dpr = cv.width / r.width;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy); ctx.globalCompositeOperation = 'lighter';
  for (const ln of LANES) {
    if (!reduce) step(ln, dt);
    const hot = HOVER == null || HOVER === ln.l.g, col = loadColor(ln.u, hot ? .95 : .25), glow = loadColor(ln.u, hot ? .22 : .06), n = ln.pts.length - 1;
    for (const p of ln.parts) {
      const f = (ln.rev ? ln.len - p : p) / ln.len * n, i = Math.min(n - 1, Math.floor(f)), t = f - i;
      const x = ln.pts[i][0] + (ln.pts[i + 1][0] - ln.pts[i][0]) * t, y = ln.pts[i][1] + (ln.pts[i + 1][1] - ln.pts[i][1]) * t;
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, ln.size * 2.2, 0, 6.283); ctx.fill();
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, ln.size, 0, 6.283); ctx.fill();
    }
  }
  if (!reduce) raf = requestAnimationFrame(frame);
}

/* ---------- details of one link ---------- */
let DLG = null;
async function openLink(g) {
  const lk = LINKS.find(l => l.g === g); if (!lk) return;
  DLG = { lk, range: 'day', series: { day: lk.series } };
  $('#nmDlg').showModal(); renderDlg();
}
function renderDlg() {
  const { lk, range } = DLG, s = DLG.series[range], st = stats(s);
  const r = (id, bg, en) => `<button type="button" class="${range === id ? 'on' : ''}" data-r="${id}">${L(bg, en)}</button>`;
  $('#nmDlgBody').innerHTML = `<div class="kicker">${esc(s?.title && s.title !== 'demo' ? s.title : '#' + lk.g)}</div><h3>${esc(lk.name)}</h3>
    <div class="nmSeg sm">${r('day', '24 часа', '24 hours')}${r('week', 'Седмица', 'Week')}${r('month', 'Месец', 'Month')}${r('year', 'Година', 'Year')}</div>
    ${!s ? `<p class="note">${L('Зареждане…', 'Loading…')}</p>` : st.none ? `<p class="note">${L('За този период Cacti няма данни за линията.', 'Cacti has no data for this link in this period.')}</p>` : `
    <div class="nmStats">
      <div><small>${L('Сега ↓ към нас', 'Now ↓ in')}</small><b class="ci">${fmtBps(st.inNow)}</b></div>
      <div><small>${L('Сега ↑ навън', 'Now ↑ out')}</small><b class="co">${fmtBps(st.outNow)}</b></div>
      <div><small>${L('Средно ↓ / ↑', 'Average ↓ / ↑')}</small><b class="two">${fmtBps(st.inAvg, 1)}<br>${fmtBps(st.outAvg, 1)}</b></div>
      <div><small>${L('Пик', 'Peak')}</small><b>${fmtBps(st.peak)}</b></div>
      <div><small>95%</small><b>${fmtBps(st.p95)}</b></div>
      <div><small>${L('Капацитет (прибл.)', 'Capacity (approx.)')}</small><b>${lk.cap} Gb/s</b></div></div>
    <div class="nmChart" id="nmChart">${chart(s, lk.cap)}</div>
    <p class="note mbSmall">${L('↓ — трафик от другия край към мрежата; ↑ — от мрежата към другия край. Капацитетът е по типа на порта.', '↓ — traffic from the far end into the network; ↑ — from the network to the far end. Capacity follows the port type.')}</p>`}`;
  $('#nmDlgBody').querySelectorAll('[data-r]').forEach(b => b.addEventListener('click', () => setRange(b.dataset.r)));
  const ch = $('#nmChart svg'); if (ch) bindChart(ch, s);
}
async function setRange(r) {
  DLG.range = r; renderDlg();
  if (DLG.series[r]) return;
  try { const d = await get('graph', { g: DLG.lk.g, r }); DLG.series[r] = d.graphs[DLG.lk.g] || { in: [], out: [], step: 300, start: 0 }; }
  catch (e) { DLG.series[r] = { in: [], out: [], step: 300, start: 0 }; }
  if (DLG.range === r) renderDlg();
}
const CW = 760, CH = 260, PL = 64, PB = 26, PT = 10;
function chart(s, cap) {
  const n = s.in.length, m = Math.max(1, ...s.in.map(v => v || 0), ...s.out.map(v => v || 0)) * 1.08;
  const X = i => PL + (CW - PL - 8) * i / Math.max(1, n - 1), Y = v => CH - PB - (CH - PB - PT) * (v || 0) / m;
  const area = arr => { let d = '', open = false; arr.forEach((v, i) => { if (v == null) { if (open) { d += `L${X(i - 1)},${CH - PB}Z`; open = false; } return; }
      if (!open) { d += `M${X(i)},${CH - PB}L${X(i)},${Y(v)}`; open = true; } else d += `L${X(i)},${Y(v)}`; }); if (open) d += `L${X(n - 1)},${CH - PB}Z`; return d; };
  const line = arr => arr.map((v, i) => v == null ? '' : `${i && arr[i - 1] != null ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('');
  let grid = ''; for (let k = 0; k <= 4; k++) { const v = m * k / 4, y = Y(v); grid += `<line x1="${PL}" x2="${CW - 8}" y1="${y}" y2="${y}"/><text x="${PL - 8}" y="${y + 4}" text-anchor="end">${fmtBps(v, 1)}</text>`; }
  const t0 = s.start, st = s.step, span = n * st, ticks = 6; let xt = '';
  for (let k = 0; k <= ticks; k++) { const i = Math.round((n - 1) * k / ticks), t = t0 + i * st, d = new Date(t * 1000);
    const lab = span > 3 * 86400 ? d.toLocaleDateString(lg() === 'bg' ? 'bg-BG' : 'en-GB', { day: 'numeric', month: 'short' }) : d.toLocaleTimeString(lg() === 'bg' ? 'bg-BG' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
    xt += `<text x="${X(i)}" y="${CH - 6}" text-anchor="middle">${lab}</text>`; }
  const capY = cap * 1e9 < m ? `<line class="cap" x1="${PL}" x2="${CW - 8}" y1="${Y(cap * 1e9)}" y2="${Y(cap * 1e9)}"/>` : '';
  return `<svg viewBox="0 0 ${CW} ${CH}" preserveAspectRatio="none"><defs>
      <linearGradient id="nmGi" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3ee6ff" stop-opacity=".55"/><stop offset="1" stop-color="#3ee6ff" stop-opacity="0"/></linearGradient>
      <linearGradient id="nmGo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff6ad5" stop-opacity=".4"/><stop offset="1" stop-color="#ff6ad5" stop-opacity="0"/></linearGradient></defs>
    <g class="grid">${grid}${xt}</g>${capY}
    <path d="${area(s.in)}" fill="url(#nmGi)" class="draw"/><path d="${area(s.out)}" fill="url(#nmGo)" class="draw"/>
    <path d="${line(s.in)}" class="lin" stroke="#3ee6ff"/><path d="${line(s.out)}" class="lin" stroke="#ff6ad5"/>
    <line class="cur" id="nmCur" y1="${PT}" y2="${CH - PB}" x1="-10" x2="-10"/><circle id="nmCi" r="4" fill="#3ee6ff" cx="-10" cy="-10"/><circle id="nmCo" r="4" fill="#ff6ad5" cx="-10" cy="-10"/>
    <rect class="hit" x="${PL}" y="${PT}" width="${CW - PL - 8}" height="${CH - PB - PT}"/></svg><div class="nmCTip" id="nmCTip" hidden></div>`;
}
function bindChart(svg, s) {
  const n = s.in.length, m = Math.max(1, ...s.in.map(v => v || 0), ...s.out.map(v => v || 0)) * 1.08, tip = $('#nmCTip');
  const X = i => PL + (CW - PL - 8) * i / Math.max(1, n - 1), Y = v => CH - PB - (CH - PB - PT) * (v || 0) / m;
  svg.addEventListener('pointermove', e => {
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * CW, i = Math.max(0, Math.min(n - 1, Math.round((x - PL) / (CW - PL - 8) * (n - 1))));
    $('#nmCur').setAttribute('x1', X(i)); $('#nmCur').setAttribute('x2', X(i));
    $('#nmCi').setAttribute('cx', X(i)); $('#nmCi').setAttribute('cy', Y(s.in[i])); $('#nmCo').setAttribute('cx', X(i)); $('#nmCo').setAttribute('cy', Y(s.out[i]));
    const d = new Date((s.start + i * s.step) * 1000);
    tip.innerHTML = `<b>${d.toLocaleString(lg() === 'bg' ? 'bg-BG' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</b><span class="ci">↓ ${fmtBps(s.in[i])}</span><span class="co">↑ ${fmtBps(s.out[i])}</span>`;
    tip.hidden = false; const px = X(i) / CW * r.width; tip.style.left = Math.min(r.width - tip.offsetWidth, Math.max(0, px - tip.offsetWidth / 2)) + 'px';
  });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
}

/* ---------- operator: Cacti account ---------- */
async function openCfg() {
  const f = $('#nmCfgForm'); ['#nmCfgErr', '#nmCfgOk'].forEach(s => $(s).hidden = true); f.pass.value = '';
  try { const c = await get('cfg'); f.base.value = c.base; f.user.value = c.user;
    f.pass.placeholder = c.configured ? (lg() === 'bg' ? '•••••••• (запазена — оставете празно)' : '•••••••• (saved — leave empty)') : ''; } catch (e) {}
  $('#nmCfg').showModal();
}
function cfgMsg(ok, m) { const el = $(ok ? '#nmCfgOk' : '#nmCfgErr'); $(ok ? '#nmCfgErr' : '#nmCfgOk').hidden = true; el.innerHTML = L(m.bg, m.en); el.hidden = false; }
async function saveCfg(e) {
  e.preventDefault(); const f = e.target, b = f.querySelector('[type=submit]'); b.disabled = true;
  try { await post('cfg', { base: f.base.value, user: f.user.value, pass: f.pass.value }); f.pass.value = '';
    cfgMsg(true, { bg: 'Свързването с Cacti е успешно. Данните са на живо.', en: 'Connected to Cacti. The data is live.' }); nextAt = 0; await refresh(); }
  catch (x) { cfgMsg(false, x); }
  b.disabled = false;
}
async function clearCfg() {
  if (!confirm(lg() === 'bg' ? 'Да премахна ли акаунта за Cacti? Картата ще показва демо данни.' : 'Remove the Cacti account? The map will show demo data.')) return;
  try { await post('cfg', { clear: 1 }); cfgMsg(true, { bg: 'Акаунтът е премахнат.', en: 'The account has been removed.' }); nextAt = 0; await refresh(); } catch (x) { cfgMsg(false, x); }
}
})();
