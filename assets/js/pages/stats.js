/* NRN BG member area — "Статистика" (operators only): the dashboards over member/stats.php.
   Tabs: "Сайт" (anonymous public visits), "Сдружители" (named activity of the member organisations), "Събиране" (status).
   Charts are drawn here (SVG / HTML); the world map uses d3 + world-atlas from the CDN like the public map pages.
   Excel export reuses the workbook writer of "Плащания" (RN.xlsxBlob). */
(() => {
const { $, $$, L } = RN;
const API = 'member/stats.php';
const en = () => RN.lang === 'en';
const T = (bg, e) => en() ? e : bg;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n, d = 0) => RN.nf(n, d, RN.lang);
const pct = (a, b, d = 0) => b ? nf(a / b * 100, d) + ' %' : '—';
const MONTHS = [['януари', 'January'], ['февруари', 'February'], ['март', 'March'], ['април', 'April'], ['май', 'May'], ['юни', 'June'],
  ['юли', 'July'], ['август', 'August'], ['септември', 'September'], ['октомври', 'October'], ['ноември', 'November'], ['декември', 'December']];
const WD = [['Пн', 'Mon'], ['Вт', 'Tue'], ['Ср', 'Wed'], ['Чт', 'Thu'], ['Пт', 'Fri'], ['Сб', 'Sat'], ['Нд', 'Sun']];
const COLS = [RN.C.cy, RN.C.vi, RN.C.pk, RN.C.am, RN.C.gr, RN.C.bl, RN.C.yl, RN.C.rd, RN.C.gy];
const PG = () => Object.assign(Object.fromEntries(RN.PAGES.map(p => [p.id, [p.bg, p.en]])), { member: ['Членска зона', 'Member area'] });
const pageL = id => { const p = PG()[id]; return p ? L(esc(p[0]), esc(p[1])) : esc(id); };
const pageT = id => { const p = PG()[id]; return p ? T(p[0], p[1]) : id; };
const ccName = cc => { try { return new Intl.DisplayNames([en() ? 'en' : 'bg'], { type: 'region' }).of(cc); } catch (e) { return cc; } };
/* durations: "2 ч 05 мин", "4 мин 10 с", "35 с" */
const durT = (sec, lg = RN.lang) => { sec = Math.round(sec || 0); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60, b = lg !== 'en';
  return h ? `${h} ${b ? 'ч' : 'h'} ${String(m).padStart(2, '0')} ${b ? 'мин' : 'min'}` : m ? `${m} ${b ? 'мин' : 'min'} ${s} ${b ? 'с' : 's'}` : `${s} ${b ? 'с' : 's'}`; };
const durL = sec => L(durT(sec, 'bg'), durT(sec, 'en'));
/* Sofia dates */
const sofia = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(d);
const addDays = (ymd, n) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dmy = s => s ? s.split('-').reverse().join('.') : '—';
const tsParts = ts => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', year: 'numeric', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ts * 1000)).map(x => [x.type, x.value]));
const tsDay = ts => { const P = tsParts(ts); return `${P.day}.${P.month}.${P.year}`; };
const tsHm = ts => { const P = tsParts(ts); return `${P.hour}:${P.minute}`; };

async function api(a, get, json) {
  const url = `${API}?a=${a}${get ? '&' + new URLSearchParams(get) : ''}`;
  const opt = { credentials: 'same-origin', headers: {} };
  if (json) { opt.method = 'POST'; opt.headers['X-NRN'] = '1'; opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(json); }
  let r, d;
  try { r = await fetch(url, opt); d = await r.json(); } catch (e) { throw { bg: 'Няма връзка със сървъра.', en: 'No connection to the server.' }; }
  if (!d.ok) throw d.error || { bg: 'Грешка.', en: 'Error.' };
  return d;
}

/* ---------- state ---------- */
let MODE = 'site', PER = '30', FROM = '', TO = '', SITE = null, MEM = null, ORG = null, SECPAGE = '';
const periodRange = () => {
  const t = sofia();
  if (PER === 'custom') return [FROM || t, TO || t];
  if (PER === 'today') return [t, t];
  if (PER === 'yest') { const y = addDays(t, -1); return [y, y]; }
  if (PER === 'month') return [t.slice(0, 8) + '01', t];
  return [addDays(t, -(+PER - 1)), t];
};
const perLabel = () => { const [f, t] = periodRange(); return f === t ? dmy(f) : `${dmy(f)} – ${dmy(t)}`; };

/* ---------- small chart helpers ---------- */
const card = (title, body, cls = '') => `<section class="card stCard ${cls}"><h3>${title}</h3>${body}</section>`;
const delta = (a, b, inv) => {
  if (!b) return a ? `<i class="stD up">${L('ново', 'new')}</i>` : '';
  const d = (a - b) / b * 100, up = d >= 0, good = inv ? !up : up;
  return Math.abs(d) < .5 ? `<i class="stD">= </i>` : `<i class="stD ${good ? 'up' : 'down'}" title="${T('спрямо предходния период', 'compared with the previous period')}">${up ? '▲' : '▼'} ${nf(Math.abs(d), Math.abs(d) < 10 ? 1 : 0)} %</i>`;
};
const kpi = (label, val, dl = '', sub = '') => `<div class="mbSum stKpi"><span>${label}</span><b>${val}</b>${dl}${sub ? `<small>${sub}</small>` : ''}</div>`;
/* horizontal bars: rows [{label(html), v, txt(html), color?}] */
const bars = rows => rows.length ? `<div class="stBars">${rows.map(r => `<div class="stBarRow"><span class="stBl">${r.label}</span><span class="stBt"><i style="width:${Math.max(1.5, r.w ?? 0).toFixed(1)}%${r.color ? `;background:${r.color}` : ''}"></i></span><span class="stBv">${r.txt}</span></div>`).join('')}</div>` : empty();
const barRows = (obj, labelF, total, max = 10, colorF) => { const e = Object.entries(obj || {}).sort((a, b) => b[1] - a[1]).slice(0, max), top = e.length ? e[0][1] : 1;
  return e.map(([k, n], i) => ({ label: labelF(k), w: n / top * 100, txt: `${nf(n)} <small>${pct(n, total)}</small>`, color: colorF ? colorF(k, i) : null })); };
const empty = () => `<p class="note stEmpty">${L('Няма данни за периода.', 'No data for the period.')}</p>`;
/* donut with legend */
function donut(parts, center) {
  const tot = parts.reduce((s, p) => s + p.v, 0); if (!tot) return empty();
  const R = 52, C = 2 * Math.PI * R; let off = 0;
  const arcs = parts.map(p => { const len = p.v / tot * C, s = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${p.color}" stroke-width="20" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"><title>${esc(p.t)}: ${nf(p.v)}</title></circle>`; off += len; return s; }).join('');
  return `<div class="stDonut"><svg viewBox="0 0 140 140" aria-hidden="true"><circle cx="70" cy="70" r="${R}" fill="none" stroke="var(--line)" stroke-width="20"/>${arcs}<text x="70" y="68" text-anchor="middle" class="stDc">${center[0]}</text><text x="70" y="86" text-anchor="middle" class="stDs">${center[1]}</text></svg>
    <ul>${parts.map(p => `<li><i style="background:${p.color}"></i>${p.label}<b>${pct(p.v, tot)}</b></li>`).join('')}</ul></div>`;
}
const donutOf = (obj, labelF, max = 6) => { const e = Object.entries(obj || {}).sort((a, b) => b[1] - a[1]); const top = e.slice(0, max), rest = e.slice(max).reduce((s, x) => s + x[1], 0);
  if (rest) top.push(['_other', rest]);
  return top.map(([k, v], i) => ({ v, color: COLS[i % COLS.length], label: k === '_other' ? L('други', 'other') : labelF(k), t: k === '_other' ? T('други', 'other') : k })); };
/* line chart (views + visitors) over days or hours */
function lineChart(pts, keys) {
  if (!pts.length) return empty();
  const W = 860, H = 230, P = { l: 40, r: 12, t: 14, b: 26 }, iw = W - P.l - P.r, ih = H - P.t - P.b;
  const max = Math.max(1, ...pts.flatMap(p => keys.map(k => p[k.k])));
  const nice = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / nice) * nice;
  const x = i => P.l + (pts.length === 1 ? iw / 2 : i / (pts.length - 1) * iw), y = v => P.t + ih - v / top * ih;
  const grid = [0, .25, .5, .75, 1].map(f => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(top * f)}" y2="${y(top * f)}" class="stGl"/><text x="${P.l - 6}" y="${y(top * f) + 4}" text-anchor="end" class="stAx">${nf(top * f)}</text>`).join('');
  const step = Math.max(1, Math.ceil(pts.length / 12));
  const xl = pts.map((p, i) => i % step === 0 || i === pts.length - 1 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" class="stAx">${esc(p.lab)}</text>` : '').join('');
  const lines = keys.map(k => { const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[k.k]).toFixed(1)}`).join('');
    return `<path d="${d}L${x(pts.length - 1)},${y(0)}L${x(0)},${y(0)}Z" fill="${k.c}" opacity=".10"/><path d="${d}" fill="none" stroke="${k.c}" stroke-width="2.2" stroke-linejoin="round"/>`
      + (pts.length <= 62 ? pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p[k.k])}" r="2.6" fill="${k.c}"/>`).join('') : ''); }).join('');
  const hit = pts.map((p, i) => `<rect x="${x(i) - iw / pts.length / 2}" y="${P.t}" width="${iw / pts.length}" height="${ih}" fill="transparent"><title>${esc(p.tip)}\n${keys.map(k => `${T(k.bg, k.en)}: ${nf(p[k.k])}`).join('\n')}</title></rect>`).join('');
  return `<div class="stLegend">${keys.map(k => `<span><i style="background:${k.c}"></i>${L(k.bg, k.en)}</span>`).join('')}</div><svg class="stLine" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${grid}${lines}${xl}${hit}</svg>`;
}
/* weekday × hour heat map */
function heat(week) {
  const max = Math.max(1, ...week.flat());
  return `<div class="stHeat"><span></span>${Array.from({ length: 24 }, (_, h) => `<span class="stHh">${h % 3 === 0 ? h : ''}</span>`).join('')}`
    + week.map((row, d) => `<span class="stHd">${L(...WD[d])}</span>` + row.map((n, h) => `<i style="--a:${(n / max).toFixed(3)}" title="${T(WD[d][0], WD[d][1])} ${h}:00–${h}:59 · ${nf(n)}"></i>`).join('')).join('') + '</div>';
}

/* ---------- section names: read from the public page itself (its sub-menu or the section heading), cached ---------- */
const SECN = {};
async function secNames(page) {
  if (SECN[page]) return SECN[page];
  const out = {};
  try {
    const html = await (await fetch(`${page}.html`, { credentials: 'same-origin' })).text(), doc = new DOMParser().parseFromString(html, 'text/html');
    const txt = (el, lg) => { const s = el.querySelector(`[lang="${lg}"]`); return (s ? s.textContent : el.textContent).trim().replace(/\s+/g, ' '); };
    doc.querySelectorAll('.subnav a[href^="#"]').forEach(a => { out[a.getAttribute('href').slice(1)] = [txt(a, 'bg'), txt(a, 'en')]; });
    doc.querySelectorAll('section[id]').forEach(s => { if (out[s.id]) return; const h = s.querySelector('h2, h3'); if (h) out[s.id] = [txt(h, 'bg'), txt(h, 'en')]; });
  } catch (e) {}
  return SECN[page] = out;
}

/* ---------- world map (d3 + world-atlas, loaded once) ---------- */
const need = src => new Promise((ok, no) => { if ([...document.scripts].some(s => s.src === src)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
let WORLD = null;
/* world-atlas names that differ from the English region names */
const MAPFIX = { 'United States of America': 'US', 'Dem. Rep. Congo': 'CD', 'Congo': 'CG', 'Central African Rep.': 'CF', 'Bosnia and Herz.': 'BA', 'Dominican Rep.': 'DO',
  'Eq. Guinea': 'GQ', 'S. Sudan': 'SS', "Côte d'Ivoire": 'CI', 'eSwatini': 'SZ', 'Solomon Is.': 'SB', 'Falkland Is.': 'FK', 'Fr. S. Antarctic Lands': 'TF', 'W. Sahara': 'EH',
  'Czechia': 'CZ', 'Macedonia': 'MK', 'North Macedonia': 'MK', 'Myanmar': 'MM', 'Timor-Leste': 'TL', 'Palestine': 'PS', 'Taiwan': 'TW', 'Russia': 'RU', 'South Korea': 'KR',
  'North Korea': 'KP', 'Laos': 'LA', 'Vietnam': 'VN', 'Kosovo': 'XK', 'Bahamas': 'BS', 'Gambia': 'GM', 'Brunei': 'BN', 'Turkey': 'TR', 'Iran': 'IR', 'Syria': 'SY',
  'Moldova': 'MD', 'Tanzania': 'TZ', 'Bolivia': 'BO', 'Venezuela': 'VE', 'Antarctica': 'AQ', 'N. Cyprus': 'CY', 'Somaliland': 'SO', 'Greenland': 'GL', 'Puerto Rico': 'PR', 'New Caledonia': 'NC' };
async function worldMap(el, cc) {
  try {
    await need('https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js'); await need('https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js');
    WORLD = WORLD || await (await fetch('https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json')).json();
  } catch (e) { el.innerHTML = `<p class="note">${L('Картата не можа да се зареди.', 'The map could not be loaded.')}</p>`; return; }
  const dn = new Intl.DisplayNames(['en'], { type: 'region' }), byName = {};
  for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) { const c = String.fromCharCode(a, b); try { const n = dn.of(c); if (n && n !== c) byName[n] = c; } catch (e) {} }
  const feats = topojson.feature(WORLD, WORLD.objects.countries).features;
  const W = 900, H = 440, proj = d3.geoNaturalEarth1().fitExtent([[4, 4], [W - 4, H - 4]], { type: 'Sphere' }), path = d3.geoPath(proj);
  const max = Math.max(1, ...Object.values(cc));
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="stMap">${feats.filter(f => f.properties.name !== 'Antarctica').map(f => {
    const c = MAPFIX[f.properties.name] || byName[f.properties.name] || '', n = cc[c] || 0;
    return `<path d="${path(f)}" class="${n ? 'on' : ''}" style="--a:${n ? (.25 + .75 * Math.sqrt(n / max)).toFixed(3) : 0}"><title>${esc(c ? ccName(c) : f.properties.name)}${n ? ' · ' + nf(n) : ''}</title></path>`; }).join('')}</svg>`;
}

/* ---------- "Сайт" ---------- */
const SRC = { direct: ['Директно (адрес, отметка)', 'Direct (address, bookmark)'], search: ['Търсачки', 'Search engines'], social: ['Социални мрежи', 'Social networks'], ref: ['Други сайтове', 'Other sites'], camp: ['Кампании (UTM)', 'Campaigns (UTM)'] };
const DEV = { desktop: ['Компютър', 'Desktop'], mobile: ['Телефон', 'Phone'], tablet: ['Таблет', 'Tablet'], other: ['Друго', 'Other'] };
const LANGN = { bg: ['български', 'Bulgarian'], en: ['английски', 'English'], de: ['немски', 'German'], ru: ['руски', 'Russian'], fr: ['френски', 'French'], ro: ['румънски', 'Romanian'], el: ['гръцки', 'Greek'], tr: ['турски', 'Turkish'], es: ['испански', 'Spanish'], it: ['италиански', 'Italian'], mk: ['македонски', 'Macedonian'], sr: ['сръбски', 'Serbian'] };
const langL = k => LANGN[k] ? L(...LANGN[k]) : esc(k);

async function loadSite() {
  const box = $('#stSite'); const [from, to] = periodRange();
  box.innerHTML = `<p class="note">${L('Зареждане…', 'Loading…')}</p>`;
  try { SITE = await api('site', { from, to }); } catch (x) { box.innerHTML = `<p class="mbErr">${L(x.bg, x.en)}</p>`; return; }
  archBanner(SITE.archives);
  drawSite();
}
function drawSite() {
  const d = SITE, k = d.kpi, p = d.prev, box = $('#stSite');
  if (!d) return;
  const views = k.views || 0;
  const kp = `<div class="stKpis">
    ${kpi(L('Прегледи на страници', 'Page views'), nf(k.views), delta(k.views, p.views), k.mviews ? L(`от тях сдружители: ${nf(k.mviews)} (${pct(k.mviews, views)})`, `members: ${nf(k.mviews)} (${pct(k.mviews, views)})`) : '')}
    ${kpi(L('Посетители', 'Visitors'), nf(k.visitors), delta(k.visitors, p.visitors), L('уникални за всеки ден', 'unique per day'))}
    ${kpi(L('Посещения', 'Visits'), nf(k.visits), delta(k.visits, p.visits), k.visits ? L(`${nf(views / k.visits, 1)} страници на посещение`, `${nf(views / k.visits, 1)} pages per visit`) : '')}
    ${kpi(L('Средно време на посещение', 'Average visit time'), durL(k.avg), delta(k.avg, p.avg))}
    ${kpi(L('Отпадане', 'Bounce rate'), nf(k.bounce, 1) + ' %', delta(k.bounce, p.bounce, true), L('посещения само с една страница', 'visits with one page only'))}
    ${kpi(L('Сега на сайта', 'On the site now'), nf(d.now), '', L('последните 5 минути', 'last 5 minutes'))}
  </div>`;
  /* time series: by hour for one day, otherwise by day */
  const series = d.hourly ? d.hours.map((n, h) => ({ lab: String(h), tip: `${h}:00–${h}:59`, v: n, u: null })) :
    d.series.map(s => ({ lab: s.d.slice(8) + '.' + s.d.slice(5, 7), tip: dmy(s.d), v: s.v, u: s.u }));
  const lc = d.hourly ? lineChart(series, [{ k: 'v', c: RN.C.cy, bg: 'Прегледи', en: 'Page views' }]) :
    lineChart(series, [{ k: 'v', c: RN.C.cy, bg: 'Прегледи', en: 'Page views' }, { k: 'u', c: RN.C.vi, bg: 'Посетители', en: 'Visitors' }]);
  /* pages */
  const pages = Object.entries(d.pages).sort((a, b) => (b[1].v || 0) - (a[1].v || 0));
  const ptab = pages.length ? `<div class="mbTblWrap"><table class="dtable mbTable stTbl"><thead><tr><th>${L('Страница', 'Page')}</th><th>${L('Прегледи', 'Views')}</th><th>${L('Посетители', 'Visitors')}</th><th>${L('Ср. време', 'Avg. time')}</th><th>${L('Докъде четат', 'Read depth')}</th><th>${L('Входна', 'Entry')}</th><th>${L('Изходна', 'Exit')}</th></tr></thead><tbody>`
    + pages.map(([id, x]) => `<tr><td>${pageL(id)}</td><td>${nf(x.v || 0)}</td><td>${nf(x.u || 0)}</td><td>${x.n ? durL(x.d / x.n / 1000) : '—'}</td><td>${x.sn ? nf(x.s / x.sn) + ' %' : '—'}</td><td>${nf(x.en || 0)}</td><td>${nf(x.ex || 0)}</td></tr>`).join('') + '</tbody></table></div>' : empty();
  /* sections */
  const secPages = Object.keys(d.secs).filter(id => Object.keys(d.secs[id]).length).sort((a, b) => (d.pages[b]?.v || 0) - (d.pages[a]?.v || 0));
  if (!secPages.includes(SECPAGE)) SECPAGE = secPages[0] || '';
  const secSel = secPages.length ? `<label class="mbField stSecSel"><span>${L('Страница', 'Page')}</span><select id="stSecPage">${secPages.map(id => `<option value="${id}"${id === SECPAGE ? ' selected' : ''}>${esc(pageT(id))}</option>`).join('')}</select></label><div id="stSecBars"></div>
    <p class="note mbSmall">${L('Какъв дял от прегледите на страницата са стигнали до всяка секция (или са отворили таба ѝ).', 'The share of the page’s views that reached each section (or opened its tab).')}</p>` : empty();
  /* countries */
  const ccTot = Object.values(d.cc).reduce((s, n) => s + n, 0);
  const ccRows = barRows(d.cc, c => esc(ccName(c)), ccTot, 12);
  /* technology */
  const devL = k => DEV[k] ? L(...DEV[k]) : esc(k);
  /* language and theme */
  const sl = { bg: d.lang.bg || 0, en: d.lang.en || 0 }, langT = sl.bg + sl.en;
  const lang = bars(barRows(sl, k => k === 'bg' ? L('Български', 'Bulgarian') : k === 'en' ? L('Английски', 'English') : esc(k), langT, 3, k => k === 'bg' ? RN.C.cy : RN.C.vi))
    + `<p class="note mbSmall">${L(`Превключили езика: <b>${nf(d.lsw)}</b> (${pct(d.lsw, views, 1)} от прегледите) · Тема: тъмна ${pct(d.th.dark || 0, views)}, светла ${pct(d.th.light || 0, views)}`, `Switched the language: <b>${nf(d.lsw)}</b> (${pct(d.lsw, views, 1)} of views) · Theme: dark ${pct(d.th.dark || 0, views)}, light ${pct(d.th.light || 0, views)}`)}</p>`
    + `<h4>${L('Език на браузъра (посетители)', 'Browser language (visitors)')}</h4>` + bars(barRows(d.bl, langL, d.kpi.visitors, 8, () => RN.C.am));
  /* sources */
  const srcT = Object.values(d.src).reduce((s, n) => s + n, 0);
  const src = bars(barRows(d.src, k => SRC[k] ? L(...SRC[k]) : esc(k), srcT, 6, (k, i) => COLS[i]))
    + (Object.keys(d.ref).length ? `<h4>${L('Сайтове и търсачки', 'Sites and search engines')}</h4>` + bars(barRows(d.ref, esc, srcT, 10, () => RN.C.bl)) : '')
    + (Object.keys(d.camp).length ? `<h4>${L('Кампании', 'Campaigns')}</h4>` + bars(barRows(d.camp, esc, srcT, 8, () => RN.C.pk)) : '');
  /* outside links */
  const outE = Object.entries(d.out);
  const out = outE.length ? `<div class="mbTblWrap"><table class="dtable mbTable stTbl"><thead><tr><th>${L('Връзка', 'Link')}</th><th>${L('Кликвания', 'Clicks')}</th></tr></thead><tbody>${outE.slice(0, 20).map(([u, n]) => `<tr><td><a href="https://${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a></td><td>${nf(n)}</td></tr>`).join('')}</tbody></table></div>` : empty();
  const nr = donut([{ v: k.visitors - k.returning, color: RN.C.cy, label: L('Само веднъж за деня', 'Once that day'), t: T('еднократни', 'once') }, { v: k.returning, color: RN.C.pk, label: L('Върнали се същия ден', 'Came back the same day'), t: T('върнали се', 'returning') }], [nf(k.visitors), T('посетители', 'visitors')]);
  box.innerHTML = kp
    + card(d.hourly ? L(`Прегледи по часове · ${dmy(d.from)}`, `Page views by hour · ${dmy(d.from)}`) : L(`Посещения по дни · ${perLabel()}`, `Visits by day · ${perLabel()}`), lc, 'stWide')
    + card(L('Страници', 'Pages'), ptab, 'stWide')
    + `<div class="stGrid">`
    + card(L('Докъде стигат в страницата', 'How far they get in a page'), secSel)
    + card(L('Държави', 'Countries'), `<div id="stMapBox" class="stMapBox"></div>${bars(ccRows)}<p class="note mbSmall stSrc"><a href="https://db-ip.com" target="_blank" rel="noopener">IP Geolocation by DB-IP</a></p>`)
    + card(L('Браузъри', 'Browsers'), donut(donutOf(d.br, esc), [nf(k.visitors), T('посетители', 'visitors')]))
    + card(L('Операционни системи', 'Operating systems'), donut(donutOf(d.os, esc), [nf(k.visitors), T('посетители', 'visitors')]))
    + card(L('Устройства', 'Devices'), donut(donutOf(d.dv, devL), [nf(k.visitors), T('посетители', 'visitors')]))
    + card(L('Нови и върнали се', 'New and returning'), nr + `<p class="note mbSmall">${L('Приблизително: посетителите се разпознават само в рамките на деня.', 'Approximate: visitors are recognised only within one day.')}</p>`)
    + card(L('Език', 'Language'), lang)
    + card(L('Откъде идват', 'Where they come from'), src)
    + card(L('Кога идват (ден × час)', 'When they come (day × hour)'), heat(d.week))
    + card(L('Външни връзки', 'Outside links'), out)
    + `</div>`
    + (d.test ? `<p class="note mbSmall">${L(`Тестови посетители (utm_source=test), изключени от числата: ${nf(d.test)}.`, `Test visitors (utm_source=test) left out of the figures: ${nf(d.test)}.`)}</p>` : '')
    + `<p class="note mbSmall">${L(`Данни от ${dmy(d.since)}. Посетителите са анонимни и се разпознават само в рамките на деня, затова за период от няколко дни са сбор от дневните. Посещение е поредица от прегледи с паузи под 30 минути. Прегледи под 1 секунда не се броят.`, `Data since ${dmy(d.since)}. Visitors are anonymous and recognised only within one day, so over several days the figure is the sum of the daily ones. A visit is a series of page views less than 30 minutes apart. Views under 1 second are not counted.`)}</p>`;
  if (secPages.length) { drawSecs(); $('#stSecPage').addEventListener('change', e => { SECPAGE = e.target.value; drawSecs(); }); }
  worldMap($('#stMapBox'), d.cc);
}
async function drawSecs() {
  const el = $('#stSecBars'); if (!el) return;
  const page = SECPAGE, names = await secNames(page), s = SITE.secs[page] || {}, v = SITE.pages[page]?.v || 1;
  const order = Object.keys(names).filter(id => s[id]).concat(Object.keys(s).filter(id => !names[id]));
  el.innerHTML = bars(order.map(id => ({ label: names[id] ? L(esc(names[id][0]), esc(names[id][1])) : esc(id), w: Math.min(100, s[id] / v * 100), txt: pct(Math.min(s[id], v), v) })));
}

/* ---------- "Сдружители" ---------- */
const VIEWS = { profile: ['Профил', 'Profile'], invoices: ['Фактури и вноски', 'Invoices & fees'], monitoring: ['Мониторинг и трафик', 'Monitoring & traffic'], techcare: ['NRN TechCare', 'NRN TechCare'], resources: ['Ресурси', 'Resources'], _pub: ['Публични страници', 'Public pages'] };
const VCOL = { profile: RN.C.vi, invoices: RN.C.cy, monitoring: RN.C.gr, techcare: RN.C.am, resources: RN.C.bl, _pub: RN.C.pk };
const viewL = v => VIEWS[v] ? L(...VIEWS[v]) : esc(v);
const ACTS = { profile: ['Промени профила си', 'Changed the profile'], org_data: ['Промени данните на организацията', 'Changed the organisation data'], password: ['Смени паролата си', 'Changed the password'] };
const TYPES = { connectivity: ['проблем със свързаност', 'connectivity problem'], ddos: ['DDoS атака', 'DDoS attack'], unreachable: ['недостъпен адрес', 'unreachable address'], other: ['друго', 'other'] };
const actL = a => {
  if (a.act === 'invoice') { const [y, m] = (a.inv || '').split('-'), M = MONTHS[+m - 1] || [m, m]; return L(`Отвори фактура за ${M[0]} ${y}`, `Opened the invoice for ${M[1]} ${y}`); }
  if (a.act === 'ticket') { const t = TYPES[a.type] || ['', '']; return L(`Изпрати заявка TechCare (${t[0]})`, `Sent a TechCare request (${t[1]})`); }
  return ACTS[a.act] ? L(...ACTS[a.act]) : esc(a.act);
};
async function loadMem() {
  const box = $('#stMemBody'); const [from, to] = periodRange();
  box.innerHTML = `<p class="note">${L('Зареждане…', 'Loading…')}</p>`;
  try { MEM = await api('members', { from, to }); } catch (x) { box.innerHTML = `<p class="mbErr">${L(x.bg, x.en)}</p>`; return; }
  drawMem();
  loadMlog();
}
function drawMem() {
  const d = MEM, box = $('#stMemBody'); if (!d) return;
  const orgs = d.orgs.slice().sort((a, b) => b.time - a.time || b.logins - a.logins || a.name.localeCompare(b.name, 'bg'));
  const act = orgs.filter(o => o.sessions), tot = k => orgs.reduce((s, o) => s + (o[k] || 0), 0), sess = tot('sessions');
  const kp = `<div class="stKpis">
    ${kpi(L('Активни сдружители', 'Active members'), `${nf(act.length)} <small>/ ${nf(orgs.length)}</small>`, '', L('с поне едно влизане за периода', 'with at least one sign-in in the period'))}
    ${kpi(L('Влизания', 'Sign-ins'), nf(tot('logins')))}
    ${kpi(L('Общо време', 'Total time'), durL(tot('time')))}
    ${kpi(L('Средна сесия', 'Average session'), durL(sess ? tot('time') / sess : 0))}
    ${kpi(L('Отворени фактури', 'Invoices opened'), nf(tot('inv')))}
    ${kpi(L('Неуспешни входове', 'Failed sign-ins'), nf(d.fails.length))}
  </div>`;
  const alerts = d.alerts.length ? `<div class="stAlert" role="alert">${d.alerts.map(a => L(`⚠ ${dmy(a.day)}: <b>${nf(a.n)}</b> неуспешни опита за вход с <b>${esc(a.em)}</b>`, `⚠ ${dmy(a.day)}: <b>${nf(a.n)}</b> failed sign-ins with <b>${esc(a.em)}</b>`)).join('<br>')}</div>` : '';
  const lastT = ts => ts ? `${tsDay(ts)} ${tsHm(ts)}` : `<span class="note">${L('няма', 'none')}</span>`;
  const table = `<div class="mbTblWrap"><table class="dtable mbTable stTbl stOrgs"><thead><tr><th>${L('Сдружител', 'Member')}</th><th>${L('Влизания', 'Sign-ins')}</th><th>${L('Последно влизане', 'Last sign-in')}</th><th>${L('Общо време', 'Total time')}</th><th>${L('Ср. сесия', 'Avg. session')}</th><th>${L('Фактури', 'Invoices')}</th><th>${L('Заявки', 'Requests')}</th><th>${L('Публични стр.', 'Public pages')}</th><th>${L('Грешни входове', 'Failed sign-ins')}</th></tr></thead><tbody>`
    + orgs.map(o => `<tr data-org="${o.id}" class="${o.id === ORG ? 'on' : ''}${o.sessions ? '' : ' stIdle'}" tabindex="0"><td>${esc(o.name)}${o.locked ? ` <small class="note" title="${T('Достъпът е заключен', 'Access is locked')}">🔒</small>` : ''}</td><td>${nf(o.logins)}</td><td>${lastT(o.last)}</td><td>${o.time ? durL(o.time) : '—'}</td><td>${o.sessions ? durL(o.time / o.sessions) : '—'}</td><td>${nf(o.inv)}</td><td>${nf(o.tickets)}</td><td>${nf(o.pub)}</td><td${o.fails ? ' class="stFailN"' : ''}>${nf(o.fails)}</td></tr>`).join('') + '</tbody></table></div>';
  const now = Date.now() / 1000, idle = orgs.filter(o => !o.last || now - o.last > 90 * 86400);
  const idleC = card(L('Не са влизали над 90 дни', 'Not signed in for over 90 days'), idle.length ? `<p class="stChips">${idle.map(o => `<span class="stChip">${esc(o.name)}</span>`).join('')}</p><p class="note mbSmall">${L(`Влизанията се записват от ${dmy(d.since)}; дотогава няма данни.`, `Sign-ins are recorded since ${dmy(d.since)}; there is no data before that.`)}</p>` : `<p class="note">${L('Всички са влизали през последните 90 дни.', 'All have signed in within the last 90 days.')}</p>`);
  box.innerHTML = alerts + kp + card(L(`Сдружители · ${perLabel()}`, `Members · ${perLabel()}`), table + `<p class="note mbSmall">${L('Щракнете върху ред за подробностите на сдружителя.', 'Click a row for the member’s details.')}</p>`, 'stWide')
    + `<div id="stOrgCard"></div>` + idleC;
  $$('.stOrgs tr[data-org]', box).forEach(tr => { const go = () => { ORG = ORG === tr.dataset.org ? null : tr.dataset.org; drawMem(); if (ORG) $('#stOrgCard').scrollIntoView({ behavior: RN.RM ? 'auto' : 'smooth', block: 'start' }); };
    tr.addEventListener('click', go); tr.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }); });
  if (ORG) drawOrg();
}
function drawOrg() {
  const d = MEM, o = d.orgs.find(x => x.id === ORG), el = $('#stOrgCard'); if (!o) { el.innerHTML = ''; return; }
  const ss = d.sessions.filter(s => s.m === ORG), fails = d.fails.filter(f => f.m === ORG);
  /* time by view (stacked strip) */
  const parts = Object.entries(o.views).map(([k, v]) => [k, v]); if (o.pubt) parts.push(['_pub', o.pubt]);
  const tt = parts.reduce((s, p) => s + p[1], 0);
  const strip = tt ? `<div class="stStrip">${parts.sort((a, b) => b[1] - a[1]).map(([k, v]) => `<i style="width:${(v / tt * 100).toFixed(2)}%;background:${VCOL[k] || RN.C.gy}" title="${esc(T(...(VIEWS[k] || [k, k])))}: ${durT(v)}"></i>`).join('')}</div>
    <ul class="stStripL">${parts.map(([k, v]) => `<li><i style="background:${VCOL[k] || RN.C.gy}"></i>${viewL(k)} <b>${durL(v)}</b> <small>${pct(v, tt)}</small></li>`).join('')}</ul>` : empty();
  /* sign-ins per week */
  const [from, to] = periodRange(), wk = {};
  const monday = ymd => { const d = new Date(ymd + 'T12:00:00Z'), n = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  for (let w = monday(from); w <= to; w = addDays(w, 7)) wk[w] = 0;
  ss.forEach(s => { const w = monday(sofia(new Date(s.start * 1000))); if (w in wk) wk[w]++; });
  const wmax = Math.max(1, ...Object.values(wk));
  const weeks = Object.keys(wk).length > 1 ? `<div class="stCols">${Object.entries(wk).map(([w, n]) => `<div title="${T('седмица от', 'week of')} ${dmy(w)}: ${n}"><i style="height:${(n / wmax * 100).toFixed(1)}%"></i><span>${w.slice(8)}.${w.slice(5, 7)}</span></div>`).join('')}</div>` : '';
  /* sessions */
  const sl = ss.length ? `<div class="stSess">${ss.slice(0, 60).map(s => `<div class="stSes"><div class="stSesH"><b>${tsDay(s.start)}</b> ${tsHm(s.start)}–${tsHm(s.end)} · ${durL(s.time)}</div>
      <div class="stChips">${Object.entries(s.views).map(([k, v]) => `<span class="stChip" style="--c:${VCOL[k] || RN.C.gy}">${viewL(k)} · ${durL(v)}</span>`).join('')}${s.pages.map(p => `<span class="stChip" style="--c:${RN.C.pk}">${pageL(p.p)}${p.dur != null ? ' · ' + durL(p.dur) : ''}</span>`).join('')}</div>
      ${s.acts.length ? `<ul class="stActs">${s.acts.map(a => `<li>${tsHm(a.ts)} ${actL(a)}</li>`).join('')}</ul>` : ''}</div>`).join('')}</div>` : empty();
  const fl = fails.length ? `<h4>${L('Неуспешни опити за вход', 'Failed sign-ins')}</h4><ul class="stActs stFailList">${fails.map(f => `<li>${tsDay(f.ts)} ${tsHm(f.ts)} · ${esc(f.em)}</li>`).join('')}</ul>` : '';
  el.innerHTML = `<section class="card stCard stWide stOrgCard"><div class="stOrgHead"><h3>${esc(o.name)}</h3><button class="btn" type="button" id="stOrgClose">${L('Затвори', 'Close')}</button></div>
    <div class="stKpis">${kpi(L('Влизания', 'Sign-ins'), nf(o.logins))}${kpi(L('Общо време', 'Total time'), durL(o.time))}${kpi(L('Средна сесия', 'Average session'), durL(o.sessions ? o.time / o.sessions : 0))}${kpi(L('Последно влизане', 'Last sign-in'), o.last ? `${tsDay(o.last)}` : '—', '', o.last ? tsHm(o.last) : '')}</div>
    <h4>${L('Време по раздели', 'Time by section')}</h4>${strip}
    ${weeks ? `<h4>${L('Влизания по седмици', 'Sign-ins by week')}</h4>${weeks}` : ''}
    <h4>${L('Сесии', 'Sessions')} <small class="note">(${nf(ss.length)})</small></h4>${sl}${fl}</section>`;
  $('#stOrgClose').addEventListener('click', () => { ORG = null; drawMem(); });
}

/* timeline: every member event of a day (or all days), filtered by member */
let LDAY = '', LORG = '';
function lWhat(x) {
  switch (x.e) {
    case 'login': return L('Влезе в членската зона', 'Signed in');
    case 'logout': return L('Излезе', 'Signed out');
    case 'fail': return L('Неуспешен опит за вход', 'Failed sign-in') + (x.em ? ` <small class="stSrc">(${esc(x.em)})</small>` : '');
    case 'mv': { const v = VIEWS[x.mv] || [x.mv, x.mv]; return L(`Отвори „${esc(v[0])}“`, `Opened “${esc(v[1])}”`); }
    case 'start': { const p = PG()[x.p] || [x.p, x.p]; return L(`Гледа публичната страница „${esc(p[0])}“`, `Viewed the public page “${esc(p[1])}”`) + (x.dur != null ? ` <small class="stSrc">(${durL(x.dur / 1000)})</small>` : ''); }
    case 'act': return actL(x);
  }
  return esc(x.e);
}
async function loadMlog() {
  const tb = $('#stLog'); let d;
  try { d = await api('mlog', Object.assign(LDAY ? { day: LDAY } : {}, LORG ? { org: LORG } : {})); } catch (x) { tb.innerHTML = `<tr><td>${L(x.bg, x.en)}</td></tr>`; return; }
  LDAY = d.day; LORG = d.org;
  $('#stOrg').innerHTML = `<option value="">${T('Всички сдружители', 'All members')}</option>` + d.members.slice().sort((a, b) => a.name.localeCompare(b.name, 'bg')).map(m => `<option value="${m.id}"${m.id === d.org ? ' selected' : ''}>${esc(m.name)}</option>`).join('');
  $('#stDay').innerHTML = `<option value="all"${d.day === 'all' ? ' selected' : ''}>${T('Всички дни', 'All days')}</option>`
    + (d.days.length ? d.days : [d.day]).filter(x => x !== 'all').map(x => `<option value="${x}"${x === d.day ? ' selected' : ''}>${dmy(x)}</option>`).join('');
  const many = d.day === 'all';
  tb.innerHTML = `<thead><tr><th>${many ? L('Ден и час', 'Day and time') : L('Час', 'Time')}</th><th>${L('Сдружител', 'Member')}</th><th>${L('Какво', 'What')}</th></tr></thead><tbody>`
    + (d.events.length ? d.events.slice().reverse().map(x => `<tr${x.e === 'fail' ? ' class="stFail"' : ''}><td>${many ? tsDay(x.ts).slice(0, 5) + ' ' : ''}${tsHm(x.ts)}</td><td>${esc(x.org || '—')}</td><td>${lWhat(x)}</td></tr>`).join('')
      : `<tr><td colspan="3" class="note">${many ? L('Няма записана активност.', 'No activity recorded.') : L('Няма активност за този ден.', 'No activity on this day.')}</td></tr>`) + '</tbody>';
}

/* ---------- "Събиране" (status) ---------- */
async function loadCol() {
  const sums = $('#stSums'), info = $('#stInfo'); let d;
  try { d = await api('status'); } catch (x) { info.innerHTML = `<p class="mbErr">${L(x.bg, x.en)}</p>`; return; }
  const t = d.today;
  sums.innerHTML = kpi(L('Прегледи на страници днес', 'Page views today'), nf(t.views)) + kpi(L('Посетители днес', 'Visitors today'), nf(t.visitors)) + kpi(L('Сдружители днес', 'Members today'), nf(t.members));
  const list = (o, f) => Object.entries(o).slice(0, 10).map(([k, n]) => `${f(k)} – ${nf(n)}`).join(', ') || '—';
  info.innerHTML = `<dl class="stDl">
    <dt>${L('Събиране от', 'Collecting since')}</dt><dd>${dmy(d.since)} · ${L('дни със записи', 'days with data')}: ${nf(d.days)} · ${nf(d.bytes / 1048576, 2)} MB</dd>
    <dt>${L('Страници днес', 'Pages today')}</dt><dd>${list(t.pages, pageL)}</dd>
    <dt>${L('Държави днес', 'Countries today')}</dt><dd>${d.geo ? list(t.countries, k => esc(ccName(k))) + ` <small class="stSrc">· <a href="https://db-ip.com" target="_blank" rel="noopener">IP Geolocation by DB-IP</a></small>` : L('таблицата с държавите още не е качена', 'the country table is not uploaded yet')}</dd>
    <dt>${L('Събития от сдружители днес', 'Member events today')}</dt><dd>${nf(t.member_events)}</dd>
    <dt>${L('Неуспешни опити за вход днес', 'Failed sign-ins today')}</dt><dd>${nf(t.failed)}</dd></dl>`;
}

const size = b => b < 1048576 ? nf(Math.max(1, b / 1024)) + ' KB' : nf(b / 1048576, 1) + ' MB';
/* ---------- archive banner (raw data older than 12 months) ---------- */
function archBanner(list) {
  const el = $('#stArch');
  el.innerHTML = (list || []).map(a => { const [y, m] = a.m.split('-'), M = MONTHS[+m - 1];
    return `<div class="stArch"><span>${L(`📦 Има архив на статистиката за <b>${M[0]} ${y}</b> (${size(a.size)}). Данните за този месец вече не са в таблата – свалете архива и го пазете.`, `📦 There is a statistics archive for <b>${M[1]} ${y}</b> (${size(a.size)}). This month is no longer in the dashboards – download the archive and keep it.`)}</span>
      <a class="btn pri" href="${API}?a=archive_get&m=${a.m}" download>${L('Свали', 'Download')}</a><button class="btn" type="button" data-arch-del="${a.m}">${L('Свалих го – изтрий от сървъра', 'Downloaded – delete from the server')}</button></div>`; }).join('');
  $$('[data-arch-del]', el).forEach(b => b.addEventListener('click', async () => {
    if (!confirm(T(`Архивът за ${b.dataset.archDel} ще бъде изтрит от сървъра завинаги. Свалихте ли го и запазихте ли го?`, `The archive for ${b.dataset.archDel} will be deleted from the server for good. Have you downloaded and saved it?`))) return;
    try { const d = await api('archive_del', null, { m: b.dataset.archDel }); archBanner(d.archives); } catch (x) { alert(T(x.bg, x.en)); }
  }));
}

/* ---------- Excel ---------- */
async function excel() {
  const btn = $('#stXls'); btn.disabled = true;
  try {
    const H = a => a.map(v => ({ v, s: 1 })), [from, to] = periodRange(), lg = RN.lang;
    let sheets, name;
    if (MODE === 'mem' && MEM) {
      const ON = Object.fromEntries(MEM.orgs.map(o => [o.id, o.name]));
      sheets = [
        { name: T('Сдружители', 'Members'), cols: [46, 10, 18, 12, 12, 10, 10, 12, 12], rows: [H(T('Сдружител|Влизания|Последно влизане|Общо време (мин)|Ср. сесия (мин)|Фактури|Заявки|Публични стр.|Грешни входове', 'Member|Sign-ins|Last sign-in|Total time (min)|Avg. session (min)|Invoices|Requests|Public pages|Failed sign-ins').split('|')),
          ...MEM.orgs.map(o => [o.name, o.logins, o.last ? `${tsDay(o.last)} ${tsHm(o.last)}` : '', Math.round(o.time / 6) / 10, o.sessions ? Math.round(o.time / o.sessions / 6) / 10 : 0, o.inv, o.tickets, o.pub, o.fails])] },
        { name: T('Сесии', 'Sessions'), cols: [46, 12, 8, 8, 10, 60, 50], rows: [H(T('Сдружител|Ден|От|До|Минути|Раздели|Действия', 'Member|Day|From|To|Minutes|Sections|Actions').split('|')),
          ...MEM.sessions.map(s => [ON[s.m] || s.m, tsDay(s.start), tsHm(s.start), tsHm(s.end), Math.round(s.time / 6) / 10,
            Object.entries(s.views).map(([k, v]) => `${T(...(VIEWS[k] || [k, k]))} ${durT(v, lg)}`).concat(s.pages.map(p => pageT(p.p))).join('; '),
            s.acts.map(a => actL(a).replace(/<span lang="(bg|en)">(.*?)<\/span>/g, (m0, l, t) => l === lg ? t : '')).join('; ')])] },
        { name: T('Грешни входове', 'Failed sign-ins'), cols: [18, 36, 46], rows: [H(T('Ден и час|Имейл|Сдружител', 'Day and time|E-mail|Member').split('|')), ...MEM.fails.map(f => [`${tsDay(f.ts)} ${tsHm(f.ts)}`, f.em, f.m ? ON[f.m] || '' : ''])] }];
      name = `Statistika_Sdruzhiteli_${from}_${to}.xlsx`;
    } else if (SITE) {
      const d = SITE, k = d.kpi, secRows = [];
      for (const [p, ss] of Object.entries(d.secs)) { const nm = await secNames(p), v = d.pages[p]?.v || 1; for (const [id, n] of Object.entries(ss)) secRows.push([pageT(p), nm[id] ? nm[id][lg === 'en' ? 1 : 0] : id, n, Math.round(Math.min(n, v) / v * 1000) / 10]); }
      const kv = (o, f) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([x, n]) => [f ? f(x) : x, n]);
      sheets = [
        { name: T('Обобщение', 'Summary'), cols: [34, 16], rows: [H([T('Показател', 'Measure'), T('Стойност', 'Value')]), [T('Период', 'Period'), `${dmy(from)} – ${dmy(to)}`], [T('Прегледи на страници', 'Page views'), k.views], [T('Посетители (сбор по дни)', 'Visitors (sum of days)'), k.visitors], [T('Посещения', 'Visits'), k.visits], [T('Ср. време на посещение (с)', 'Avg. visit time (s)'), k.avg], [T('Отпадане %', 'Bounce rate %'), k.bounce], [T('Върнали се същия ден', 'Returned the same day'), k.returning], [T('Прегледи от сдружители', 'Views by members'), k.mviews]] },
        { name: d.hourly ? T('По часове', 'By hour') : T('По дни', 'By day'), cols: [14, 12, 12, 12], rows: d.hourly ? [H([T('Час', 'Hour'), T('Прегледи', 'Views')]), ...d.hours.map((n, h) => [`${h}:00`, n])] : [H([T('Ден', 'Day'), T('Прегледи', 'Views'), T('Посетители', 'Visitors'), T('Посещения', 'Visits')]), ...d.series.map(s => [dmy(s.d), s.v, s.u, s.vi])] },
        { name: T('Страници', 'Pages'), cols: [26, 11, 12, 14, 16, 10, 10], rows: [H(T('Страница|Прегледи|Посетители|Ср. време (с)|Докъде четат %|Входна|Изходна', 'Page|Views|Visitors|Avg. time (s)|Read depth %|Entry|Exit').split('|')), ...Object.entries(d.pages).sort((a, b) => (b[1].v || 0) - (a[1].v || 0)).map(([p, x]) => [pageT(p), x.v || 0, x.u || 0, x.n ? Math.round(x.d / x.n / 1000) : 0, x.sn ? Math.round(x.s / x.sn) : 0, x.en || 0, x.ex || 0])] },
        { name: T('Секции', 'Sections'), cols: [22, 36, 12, 10], rows: [H(T('Страница|Секция|Стигнали|%', 'Page|Section|Reached|%').split('|')), ...secRows] },
        { name: T('Държави', 'Countries'), cols: [30, 12, 12], rows: [H([T('Държава', 'Country'), T('Прегледи', 'Views'), T('Посетители', 'Visitors')]), ...Object.entries(d.cc).map(([c, n]) => [ccName(c), n, d.ccu[c] || 0])] },
        { name: T('Технологии', 'Technology'), cols: [22, 20, 12], rows: [H([T('Вид', 'Type'), T('Име', 'Name'), T('Посетители', 'Visitors')]), ...kv(d.br).map(r => [T('Браузър', 'Browser'), ...r]), ...kv(d.os).map(r => [T('Система', 'OS'), ...r]), ...kv(d.dv, x => DEV[x] ? T(...DEV[x]) : x).map(r => [T('Устройство', 'Device'), ...r]), ...kv(d.bl, x => LANGN[x] ? T(...LANGN[x]) : x).map(r => [T('Език на браузъра', 'Browser language'), ...r])] },
        { name: T('Източници', 'Sources'), cols: [22, 36, 12], rows: [H([T('Вид', 'Type'), T('Име', 'Name'), T('Посещения', 'Visits')]), ...kv(d.src, x => SRC[x] ? T(...SRC[x]) : x).map(r => [T('Канал', 'Channel'), ...r]), ...kv(d.ref).map(r => [T('Сайт', 'Site'), ...r]), ...kv(d.camp).map(r => [T('Кампания', 'Campaign'), ...r])] },
        { name: T('Външни връзки', 'Outside links'), cols: [70, 12], rows: [H([T('Връзка', 'Link'), T('Кликвания', 'Clicks')]), ...Object.entries(d.out)] }];
      name = `Statistika_Sait_${from}_${to}.xlsx`;
    } else return;
    const blob = await RN.xlsxBlob(sheets), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (x) { alert(T(x.bg || 'Excel файлът не можа да се направи.', x.en || 'The Excel file could not be made.')); }
  btn.disabled = false;
}

/* ---------- wiring ---------- */
function setMode(m) {
  MODE = m;
  $$('#stModes .chip').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  $('#stSite').hidden = m !== 'site'; $('#stMem').hidden = m !== 'mem'; $('#stCol').hidden = m !== 'col';
  $('#stBar').hidden = m === 'col';
  load();
}
function load() { if (MODE === 'site') loadSite(); else if (MODE === 'mem') loadMem(); else loadCol(); }
function syncPer() {
  $$('#stPer .chip').forEach(b => b.classList.toggle('on', b.dataset.p === PER));
  const [f, t] = periodRange(); $('#stFrom').value = f; $('#stTo').value = t; $('#stFrom').max = $('#stTo').max = sofia();
}
$$('#stModes .chip').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
$$('#stPer .chip').forEach(b => b.addEventListener('click', () => { PER = b.dataset.p; syncPer(); load(); }));
['#stFrom', '#stTo'].forEach(s => $(s).addEventListener('change', () => { FROM = $('#stFrom').value; TO = $('#stTo').value; if (FROM && TO) { PER = 'custom'; syncPer(); load(); } }));
$('#stXls').addEventListener('click', excel);
$('#stDay').addEventListener('change', e => { LDAY = e.target.value; loadMlog(); });
$('#stOrg').addEventListener('change', e => { LORG = e.target.value; loadMlog(); });
document.addEventListener('rn:lang', () => {
  if ($('[data-v=stats].mbView')?.hidden !== false) return;
  if (MODE === 'site' && SITE) drawSite(); else if (MODE === 'mem' && MEM) { drawMem(); loadMlog(); } else if (MODE === 'col') loadCol();
  archBanner(SITE && SITE.archives);
});
RN.stats = { show: () => { syncPer(); setMode(MODE); } };
})();
