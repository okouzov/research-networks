/* NRN BG member area: login, profile, invoices, TechCare; operator menus for invoices, member data, balance and requests.
   Talks to member/api.php (PHP, session cookie). All texts are bilingual through RN.L / lang spans. */
(() => {
const { $, $$, L } = RN;
const API = 'member/api.php';
const MONTHS = [['Януари', 'January'], ['Февруари', 'February'], ['Март', 'March'], ['Април', 'April'], ['Май', 'May'], ['Юни', 'June'],
  ['Юли', 'July'], ['Август', 'August'], ['Септември', 'September'], ['Октомври', 'October'], ['Ноември', 'November'], ['Декември', 'December']];
const TYPES = { connectivity: ['Проблем със свързаност', 'Connectivity problem'], ddos: ['DDoS атака', 'DDoS attack'], unreachable: ['Недостъпен адрес', 'Unreachable address'], other: ['Друго', 'Other'] };
/* billing periods: 1 month, a calendar quarter, a calendar half-year */
const PERIODS = { 1: ['Месечно', 'Monthly'], 3: ['Тримесечно', 'Quarterly'], 6: ['Шестмесечно', 'Half-yearly'], 12: ['Годишно', 'Yearly'] };
const nOf = v => +v.months || 1;
const atOf = v => +v.at || v.month;                    /* the month whose tile shows the invoice itself */
const mName = (m, en) => MONTHS[m - 1][en ? 1 : 0];
/* "Януари 2027" or "Януари – Март 2027" */
const perLabel = (v, en) => nOf(v) === 1 ? `${mName(v.month, en)} ${v.year}` : `${mName(v.month, en)} – ${mName(v.month + nOf(v) - 1, en)} ${v.year}`;
const perL = v => L(perLabel(v, false), perLabel(v, true));
const TK_EXT = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'tif', 'tiff', 'webp', 'svg', 'pdf'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (Math.round(n * 100) / 100).toLocaleString(RN.lang === 'en' ? 'en-GB' : 'bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const mb = n => (n / 1048576).toFixed(n < 1048576 ? 2 : 1) + ' MB';
let ME = null, YEARS = [2026, 2027, 2028, 2029, 2030], ORGS = [];

/* ---------- API ---------- */
async function api(a, { body, json, get, url: base } = {}) {
  const url = `${base || API}?a=${a}${get ? '&' + new URLSearchParams(get) : ''}`;
  const opt = { credentials: 'same-origin', headers: {} };
  if (body || json) { opt.method = 'POST'; opt.headers['X-NRN'] = '1';
    if (json) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(json); } else opt.body = body; }
  let r, d;
  try { r = await fetch(url, opt); d = await r.json(); }
  catch (e) { throw { bg: 'Няма връзка със сървъра.', en: 'No connection to the server.' }; }
  if (r.status === 401 && a !== 'login') { showLogin(); }
  if (!d.ok) throw d.error || { bg: 'Грешка.', en: 'Error.' };
  return d;
}
const fileUrl = (kind, q) => `${API}?a=file&kind=${kind}&${new URLSearchParams(q)}`;

/* messages inside a form or block */
function msg(scope, err, ok) {
  const e = scope.querySelector('.mbErr') || scope, o = scope.querySelector('.mbOk');
  if (e.classList.contains('mbErr')) { e.hidden = !err; if (err) e.innerHTML = L(err.bg, err.en); }
  if (o) { o.hidden = !ok; if (ok) o.innerHTML = L(...ok); }
}
const flash = (el, err, ok) => { el.hidden = !(err || ok); el.innerHTML = err ? L(err.bg, err.en) : ok ? L(...ok) : ''; };
const busy = (btn, on) => { if (btn) { btn.disabled = on; btn.classList.toggle('busy', on); } };

/* ---------- login / session ---------- */
function showLogin() { ME = null; stTimer(); $('#mbApp').hidden = true; $('#mbLogin').hidden = false; }
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('button'), err = $('#loginErr');
  if (!f.email.value.trim() || !f.pass.value) { flash(err, { bg: 'Въведете имейл и парола.', en: 'Enter your e-mail and password.' }); return; }
  busy(btn, true);
  try { const d = await api('login', { json: { email: f.email.value, pass: f.pass.value } }); f.pass.value = ''; flash(err); await enter(d.me); if (d.me.kind === 'op') lastLogin(d.prev_login); }
  catch (x) { flash(err, x); }
  busy(btn, false);
});
$('#logoutBtn').addEventListener('click', async () => { try { await api('logout', { json: {} }); } catch (e) {} showLogin(); history.replaceState(null, '', location.pathname); });

async function enter(me) {
  ME = me; const op = me.kind === 'op';
  $('#mbLogin').hidden = true; $('#mbApp').hidden = false;
  $$('[data-op]').forEach(el => el.hidden = !op);
  $$('[data-member]').forEach(el => el.hidden = op);
  fillProfile();
  if (op) { await loadOrgs(); }
  const want = location.hash.slice(1), allowed = $$('#mbNav a').filter(a => !a.hidden).map(a => a.dataset.v);
  show(allowed.includes(want) ? want : (op ? 'balance' : 'invoices'));
}

/* ---------- navigation ---------- */
function show(v) {
  $$('#mbNav a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
  $$('.mbView').forEach(s => s.hidden = s.dataset.v !== v);
  if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v);
  if (ME && ME.kind === 'member' && RN.stat) { RN.stat('mv', { mv: v }); stTimer(v); }
  ({ invoices: loadInvoices, upload: () => { UP_ORG = ''; upMsg(); fillUpload(); }, orgs: renderOrgs, balance: () => setBalMode(balMode), tickets: loadTickets, mail: loadMail, stats: loadStats, monitoring: () => RN.netmon && RN.netmon.show(), payments: () => RN.payments && RN.payments.show() }[v] || (() => {}))();
}
$('#mbNav').addEventListener('click', e => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); show(a.dataset.v); });

/* ---------- profile ---------- */
function avatar(el) {
  el.innerHTML = ME.photo ? `<img src="${fileUrl('photo', { t: Date.now() })}" alt="">` : `<span>${esc((ME.name || ME.email || '?').trim().charAt(0).toUpperCase())}</span>`;
}
function fillProfile() {
  $('#sideName').textContent = ME.name || ME.email;
  $('#sideOrg').innerHTML = ME.kind === 'op' ? L('Оператор', 'Operator') : esc(ME.org || '');
  avatar($('#sideAvatar')); avatar($('#profAvatar'));
  const f = $('#profileForm'); f.name.value = ME.name || ''; f.phone.value = ME.phone || ''; f.email.value = ME.email || ''; f.org.value = ME.org || '';
  $('#profOrgRow').hidden = ME.kind === 'op';
  if (ME.kind === 'member') { const o = $('#orgForm'); o.org.value = ME.org || ''; fillDetails(o, ME.details || {}); }
}

/* organisation data (profile block of a member, and the operator's dialog) */
const finRow = f => `<div class="mbFinRow"><input data-f="name" maxlength="120" placeholder="${RN.lang === 'en' ? 'Full name' : 'Име и фамилия'}" value="${esc(f.name || '')}"><input data-f="email" type="email" maxlength="160" placeholder="${RN.lang === 'en' ? 'E-mail' : 'Имейл'}" value="${esc(f.email || '')}"><button class="mbX" type="button" data-fin-del title="${RN.lang === 'en' ? 'Remove' : 'Премахни'}">✕</button></div>`;
function fillDetails(form, d) {
  ['bulstat', 'mol', 'address'].forEach(k => form[k].value = d[k] || '');
  form.iban.value = (d.iban || '').replace(/(.{4})(?=.)/g, '$1 ');   /* shown in groups of four, stored without spaces */
  const list = d.finance && d.finance.length ? d.finance : [{}];
  form.querySelector('.mbFinList').innerHTML = list.map(finRow).join('');
}
function readDetails(form) {
  const fin = [...form.querySelectorAll('.mbFinRow')].map(r => ({ name: r.querySelector('[data-f=name]').value.trim(), email: r.querySelector('[data-f=email]').value.trim() })).filter(x => x.name || x.email);
  return { bulstat: form.bulstat.value.trim(), mol: form.mol.value.trim(), address: form.address.value.trim(), iban: form.iban.value.trim(), finance: fin };
}
document.addEventListener('click', e => {
  const add = e.target.closest('[data-fin-add]');
  if (add) { const box = add.closest('form').querySelector('.mbFinList'); if (box.children.length < 6) { box.insertAdjacentHTML('beforeend', finRow({})); box.lastElementChild.querySelector('input').focus(); } return; }
  const del = e.target.closest('[data-fin-del]');
  if (del) { const row = del.closest('.mbFinRow'), box = row.parentNode; if (box.children.length > 1) row.remove(); else row.querySelectorAll('input').forEach(i => i.value = ''); }
});
$('#orgForm').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('button[type=submit]'); msg(f); busy(btn, true);
  try { const d = await api('my_org', { json: { details: readDetails(f) } }); ME = { ...ME, ...d.me }; fillDetails(f, ME.details || {}); msg(f, null, ['Данните за организацията са запазени.', 'The organisation details have been saved.']); }
  catch (x) { msg(f, x); }
  busy(btn, false);
});
$('#profileForm').photo.addEventListener('change', e => {
  const file = e.target.files[0]; if (!file) return;
  if (file.size > 5 * 1048576) { msg($('#profileForm'), { bg: 'Снимката е по-голяма от 5 MB.', en: 'The photo is larger than 5 MB.' }); e.target.value = ''; return; }
  $('#profAvatar').innerHTML = `<img src="${URL.createObjectURL(file)}" alt="">`;
  msg($('#profileForm'), null, ['Натиснете „Запази“, за да запазите снимката.', 'Press “Save” to keep the photo.']);
});
$('#profileForm').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('button[type=submit]');
  const fd = new FormData(); fd.append('name', f.name.value); fd.append('phone', f.phone.value); if (f.photo.files[0]) fd.append('photo', f.photo.files[0]);
  busy(btn, true);
  try { const d = await api('profile', { body: fd }); ME = { ...ME, ...d.me }; f.photo.value = ''; fillProfile(); msg(f, null, ['Профилът е запазен.', 'Profile saved.']); }
  catch (x) { msg(f, x); }
  busy(btn, false);
});
$('#passForm').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('button');
  if (!f.current.value || !f.next.value) return msg(f, { bg: 'Попълнете текущата и новата парола.', en: 'Fill in the current and the new password.' });
  if (f.next.value.length < 6) return msg(f, { bg: 'Новата парола трябва да е поне 6 знака.', en: 'The new password must be at least 6 characters.' });
  if (f.next.value !== f.again.value) return msg(f, { bg: 'Двете нови пароли не съвпадат.', en: 'The two new passwords do not match.' });
  busy(btn, true);
  try { await api('password', { json: { current: f.current.value, next: f.next.value } }); f.reset(); msg(f, null, ['Паролата е сменена.', 'Password changed.']); }
  catch (x) { msg(f, x); }
  busy(btn, false);
});

/* ---------- PDF thumbnails (first page, pdf.js) ---------- */
if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const thumbQ = []; let thumbBusy = false;
function thumb(canvas, url) { thumbQ.push([canvas, url]); pump(); }
async function pump() {
  if (thumbBusy || !thumbQ.length || !window.pdfjsLib) return; thumbBusy = true;
  const [cv, url] = thumbQ.shift();
  try {
    const pdf = await pdfjsLib.getDocument({ url, withCredentials: true }).promise, page = await pdf.getPage(1);
    const w = cv.clientWidth || 160, v1 = page.getViewport({ scale: 1 }), s = (w * (window.devicePixelRatio || 1)) / v1.width, vp = page.getViewport({ scale: s });
    cv.width = vp.width; cv.height = vp.height;
    await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    cv.classList.add('ready'); pdf.destroy();
  } catch (e) { cv.classList.add('fail'); }
  thumbBusy = false; pump();
}

/* ---------- invoice tiles by month (member view and the operator's balance by member) ---------- */
const YCOL = ['var(--am)', 'var(--g2)', 'var(--pk)', 'var(--gr)', 'var(--cy)']; // 2026 orange, 2027 violet, 2028 pink, 2029 green, 2030 cyan
/* remembered for the tab, so Back from an opened invoice returns to the same year / member / view */
const store = { get: k => { try { return sessionStorage.getItem('nrn.' + k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem('nrn.' + k, v); } catch (e) {} } };
function yearTabs(el, cur) { el.innerHTML = YEARS.map((y, i) => `<button class="chip${y === cur ? ' on' : ''}" data-y="${y}" style="--c:${YCOL[i % YCOL.length]}"><span class="sk">${y}</span></button>`).join(''); }
function pickYear(list, saved) {
  if (YEARS.includes(+saved)) return +saved;
  const withInv = YEARS.filter(y => list.some(v => v.year === y));
  return withInv.length ? withInv[withInv.length - 1] : (YEARS.includes(new Date().getFullYear()) ? new Date().getFullYear() : YEARS[0]);
}
const RUN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.49 5.48c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm-3.6 13.9l1-4.4 2.1 2v6h2v-7.5l-2.1-2 .6-3c1.3 1.5 3.3 2.5 5.5 2.5v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1l-5.2 2.2v4.7h2v-3.4l1.8-.7-1.6 8.1-4.9-1-.4 2 7 1.4z"/></svg>';
function drawTiles(el, list, year, op) {
  let h = '';
  for (let m = 1; m <= 12; m++) {
    const v = list.find(x => x.year === year && m >= x.month && m < x.month + nOf(x));
    const mon = L(`${MONTHS[m - 1][0]} ${year}`, `${MONTHS[m - 1][1]} ${year}`);
    if (!v) { h += `<div class="mbInv"><div class="mbThumb empty"></div><div class="mbInvCap">${mon}</div></div>`; continue; }
    if (atOf(v) !== m) {   /* another month of a quarter / half-year / year: no picture, only whether it is paid */
      h += `<div class="mbInv cov ${v.paid ? 'paid' : 'unpaid'}"${op ? ` data-of="${v.id}" data-m="${m}"` : ''}><div class="mbThumb cov"><b>${v.paid ? L('Платена', 'Paid') : L('Неплатена', 'Unpaid')}</b><small>${L('по фактурата за', 'invoiced with')}<br>${perL(v)}</small></div><div class="mbInvCap">${mon}</div></div>`;
      continue;
    }
    const url = fileUrl('invoice', { id: v.id });
    const title = nOf(v) > 1 ? perL(v) : mon;
    /* operator: ✎ / ✕ in the corner of the picture, the "Paid" tick to the right of the amount */
    const nx = op && list.find(x => x.year === year && x.month === v.month + nOf(v));
    const mvT = RN.lang === 'en' ? 'Move within the period' : 'Премести в рамките на периода';
    const mv = op && nOf(v) > 1 ? `<button class="mbIco" type="button" data-move="${v.id}" title="${mvT}" aria-label="${mvT}" aria-pressed="false">${RUN_SVG}</button>` : '';
    const tools = op ? `<div class="mbThumbTools">${mv}${nx ? `<button class="mbIco" type="button" data-merge="${v.id}" title="${RN.lang === 'en' ? `Merge with the next invoice (${perLabel(nx, true)})` : `Обедини със следващата фактура (${perLabel(nx, false).toLowerCase()})`}">⇥</button>` : ''}<button class="mbIco" type="button" data-amt="${v.id}" title="${RN.lang === 'en' ? 'Correct the amount' : 'Поправи сумата'}">✎</button><button class="mbIco" type="button" data-del="${v.id}" title="${RN.lang === 'en' ? 'Delete the invoice' : 'Изтрий фактурата'}">✕</button></div>` : '';
    const cap = op ? `<div class="mbInvCap">${title}<div class="mbCapRow"><b>${money(v.amount)}</b><label class="mbCheck"><input type="checkbox" data-paid="${v.id}"${v.paid ? ' checked' : ''}><span></span>${L('Платена', 'Paid')}</label></div></div>`
      : `<div class="mbInvCap">${title}<span>${money(v.amount)}</span></div>`;
    h += `<div class="mbInv has${v.paid ? ' paid' : ''}"><div class="mbThumbWrap"><a class="mbThumb" href="${url}&open=1" title="${esc(v.name)}"><canvas data-u="${url}"></canvas>${v.paid ? `<em>${L('Платена', 'Paid')}</em>` : ''}</a>${tools}</div>${cap}</div>`;
  }
  el.innerHTML = h;
  el.querySelectorAll('canvas[data-u]').forEach(c => thumb(c, c.dataset.u));
}

/* ---------- member: invoices ---------- */
let invYear = null, INV = [];
function sums(el, t) {
  el.innerHTML = `<div class="mbSum"><span>${L('Издадени', 'Issued')}</span><b>${money(t.issued)}</b></div>
    <div class="mbSum ok"><span>${L('Платени', 'Paid')}</span><b>${money(t.paid)}</b></div>
    <div class="mbSum due"><span>${L('Дължима сума', 'Amount due')}</span><b>${money(t.due)}</b></div>`;
}
async function loadInvoices() {
  try { const d = await api('invoices'); INV = d.invoices; YEARS = d.years; sums($('#invSums'), d.totals); }
  catch (x) { $('#invGrid').innerHTML = `<p class="mbErr">${L(x.bg, x.en)}</p>`; return; }
  invYear = invYear || pickYear(INV, store.get('invYear'));
  yearTabs($('#invYears'), invYear);
  renderInvGrid();
}
$('#invYears').addEventListener('click', e => { const b = e.target.closest('[data-y]'); if (!b) return; invYear = +b.dataset.y; store.set('invYear', invYear); $$('#invYears .chip').forEach(c => c.classList.toggle('on', c === b)); renderInvGrid(); });
function renderInvGrid() { drawTiles($('#invGrid'), INV, invYear, false); }

/* ---------- TechCare (member) ---------- */
const tkForm = $('#ticketForm');
function fillTypes() { tkForm.type.querySelectorAll('option').forEach(o => o.textContent = o.value ? (RN.lang === 'en' ? TYPES[o.value][1] : TYPES[o.value][0]) : (RN.lang === 'en' ? '— choose —' : '— изберете —')); }
fillTypes();
tkForm.text.addEventListener('input', () => $('#tkCount').textContent = `${tkForm.text.value.length} / 2048`);
function tkCheck() {
  const files = [...tkForm.files.files];
  $('#tkFiles').innerHTML = files.map(f => { const ext = f.name.split('.').pop().toLowerCase(), bad = !TK_EXT.includes(ext) || f.size > 10 * 1048576;
    return `<li class="${bad ? 'bad' : ''}">${esc(f.name)} <small>${mb(f.size)}</small></li>`; }).join('');
  if (files.length > 10) return { bg: 'Можете да прикачите най-много 10 файла.', en: 'You can attach at most 10 files.' };
  for (const f of files) {
    if (!TK_EXT.includes(f.name.split('.').pop().toLowerCase())) return { bg: `Неразрешен формат: „${f.name}“.`, en: `Format not allowed: “${f.name}”.` };
    if (f.size > 10 * 1048576) return { bg: `Файлът „${f.name}“ е по-голям от 10 MB.`, en: `The file “${f.name}” is larger than 10 MB.` };
  }
  return null;
}
tkForm.files.addEventListener('change', () => msg(tkForm, tkCheck()));
tkForm.addEventListener('submit', async e => {
  e.preventDefault(); const btn = tkForm.querySelector('button');
  const miss = [];
  if (!tkForm.type.value) miss.push(['типа на проблема', 'the problem type']);
  if (!tkForm.text.value.trim()) miss.push(['описание', 'a description']);
  if (miss.length) return msg(tkForm, { bg: 'Моля, попълнете ' + miss.map(m => m[0]).join(' и ') + '.', en: 'Please fill in ' + miss.map(m => m[1]).join(' and ') + '.' });
  const bad = tkCheck(); if (bad) return msg(tkForm, bad);
  const fd = new FormData(); fd.append('type', tkForm.type.value); fd.append('text', tkForm.text.value);
  [...tkForm.files.files].forEach(f => fd.append('files[]', f));
  busy(btn, true);
  try { await api('ticket', { body: fd }); tkForm.reset(); $('#tkFiles').innerHTML = ''; $('#tkCount').textContent = '0 / 2048'; fillTypes();
    msg(tkForm, null, ['Заявката е изпратена. Ще се свържем с Вас, след като проучим проблема.', 'Your request has been sent. We will get back to you once we have looked into the problem.']); }
  catch (x) { msg(tkForm, x); }
  busy(btn, false);
});

/* ---------- operator: organisations ---------- */
async function loadOrgs() { const d = await api('orgs'); ORGS = d.orgs; }
const orgOpts = (sel, first) => `<option value="">${first}</option>` + ORGS.map(o => `<option value="${o.id}"${o.id === sel ? ' selected' : ''}>${esc(o.name)}</option>`).join('');

let UP_INV = [], UP_ORG = '';
function fillUpload() {
  const f = $('#uploadForm'), keep = f.org.value;
  f.org.innerHTML = orgOpts(keep, RN.lang === 'en' ? '— choose a member —' : '— изберете сдружител —');
  const y = f.year.value || String(YEARS.includes(new Date().getFullYear()) ? new Date().getFullYear() : '');
  f.year.innerHTML = `<option value="">—</option>` + YEARS.map(v => `<option${String(v) === y ? ' selected' : ''}>${v}</option>`).join('');
  upRefresh();
}
const upPeriod = () => { const o = ORGS.find(x => x.id === $('#uploadForm').org.value); return o ? (+o.period || 1) : 1; };
const upChecked = () => $$('#upMonths input:checked').map(i => +i.value).sort((a, b) => a - b);
/* months of the chosen year that already have an invoice */
function upTaken(year) { const t = new Set(); UP_INV.filter(v => v.year === year).forEach(v => { for (let k = 0; k < nOf(v); k++) t.add(v.month + k); }); return t; }
async function upRefresh() {
  const org = $('#uploadForm').org.value, changed = org !== UP_ORG;
  if (changed) { UP_ORG = org; UP_INV = []; if (org) { try { UP_INV = (await api('invoices', { get: { org } })).invoices; } catch (x) { UP_INV = []; } } }
  drawMonths(changed);
}
/* preset: tick the next period after the months invoiced so far (3, 6 or 12 boxes); the operator may change it */
function drawMonths(preset) {
  const f = $('#uploadForm'), year = +f.year.value, t = year ? upTaken(year) : new Set(), n = upPeriod(), en = RN.lang === 'en';
  let sel = new Set(upChecked());
  if (preset) {
    sel = new Set();
    if (year && f.org.value) { const start = Math.max(0, ...t) + 1; for (let m = start; m < start + n && m <= 12; m++) if (!t.has(m)) sel.add(m); }
  }
  $('#upMonths').innerHTML = MONTHS.map((mm, i) => { const m = i + 1, dis = t.has(m);
    return `<label class="mbMon${dis ? ' taken' : ''}"><input type="checkbox" value="${m}"${sel.has(m) && !dis ? ' checked' : ''}${dis || !year || !f.org.value ? ' disabled' : ''}><span>${en ? mm[1] : mm[0]}</span>${dis ? `<small>${L('фактуриран', 'invoiced')}</small>` : ''}</label>`; }).join('');
  upFee();
}
function upFee() {
  const f = $('#uploadForm'), o = ORGS.find(x => x.id === f.org.value), n = upPeriod(), c = upChecked().length;
  if (!o) { $('#upFee').innerHTML = L('Изберете сдружител и година — месеците на следващия период ще се отбележат сами.', 'Choose a member and a year — the months of the next period are ticked for you.'); return; }
  if (!(o.fee > 0)) { $('#upFee').innerHTML = `<span class="mbWarn">${L('За този сдружител не е зададена месечна вноска — задайте я в „Данни за сдружителите“.', 'No monthly fee is set for this member — set it in “Member data”.')}</span>`; return; }
  const per = L(`Фактуриране: <b>${PERIODS[n][0].toLowerCase()}</b>. `, `Billing: <b>${PERIODS[n][1].toLowerCase()}</b>. `);
  $('#upFee').innerHTML = per + (!c ? L('Не е отбелязан нито един месец.', 'No month is ticked.')
    : c === 1 ? L(`Сума по фактурата: <b>${money(o.fee)}</b> (може да се поправи в „Баланс“).`, `Invoice amount: <b>${money(o.fee)}</b> (can be corrected in “Balance”).`)
    : L(`Сума по фактурата: ${money(o.fee)} × ${c} месеца = <b>${money(o.fee * c)}</b> (може да се поправи в „Баланс“).`, `Invoice amount: ${money(o.fee)} × ${c} months = <b>${money(o.fee * c)}</b> (can be corrected in “Balance”).`));
}
/* the form's messages last only until the next change (or a few seconds), so they never describe an older upload */
let upMsgT = 0;
function upMsg(err, ok) { clearTimeout(upMsgT); msg($('#uploadForm'), err, ok); if (ok) upMsgT = setTimeout(() => msg($('#uploadForm')), 6000); }
$('#uploadForm').org.addEventListener('change', () => { upMsg(); upRefresh(); });
$('#uploadForm').year.addEventListener('change', () => { upMsg(); drawMonths(true); });
$('#upMonths').addEventListener('change', () => { upMsg(); upFee(); });
$('#uploadForm').file.addEventListener('change', () => upMsg());
$('#uploadForm').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('button[type=submit]'), file = f.file.files[0], ms = upChecked();
  const miss = [];
  if (!f.org.value) miss.push(['сдружител', 'member organisation']);
  if (!f.year.value) miss.push(['година', 'year']);
  if (!ms.length) miss.push(['период (поне един месец)', 'period (at least one month)']);
  if (!file) miss.push(['файл с фактурата', 'invoice file']);
  if (miss.length) return upMsg({ bg: 'Не сте избрали: ' + miss.map(m => m[0]).join(', ') + '.', en: 'Not selected: ' + miss.map(m => m[1]).join(', ') + '.' });
  if (ms[ms.length - 1] - ms[0] + 1 !== ms.length) return upMsg({ bg: 'Отбелязаните месеци трябва да са поредни (например април, май и юни).', en: 'The ticked months must be consecutive (for example April, May and June).' });
  if (!/\.pdf$/i.test(file.name)) return upMsg({ bg: 'Файлът трябва да е PDF.', en: 'The file must be a PDF.' });
  if (file.size > 20 * 1048576) return upMsg({ bg: 'Файлът е по-голям от 20 MB.', en: 'The file is larger than 20 MB.' });
  const fd = new FormData(); fd.append('org', f.org.value); fd.append('year', f.year.value); fd.append('month', ms[0]); fd.append('months', ms.length); fd.append('file', file);
  busy(btn, true);
  try { await api('invoice_add', { body: fd }); const o = ORGS.find(x => x.id === f.org.value), v = { month: ms[0], months: ms.length, year: f.year.value };
    upMsg(null, [`Фактурата за ${perLabel(v, false).toLowerCase()} е запазена за ${esc(o ? o.name : '')}.`, `The invoice for ${perLabel(v, true)} is saved for ${esc(o ? o.name : '')}.`]);
    f.file.value = ''; UP_ORG = ''; await upRefresh(); loadOrgs(); ALL = null; }
  catch (x) { upMsg(x); }
  busy(btn, false);
});

let ORG_ROWS = [];
function renderOrgs() {
  ORG_ROWS = ORGS.map(o => ({ ...o, pass: '', dirty: false }));
  drawOrgs();
}
function drawOrgs() {
  const t = $('#orgTable');
  t.innerHTML = `<thead><tr><th>${L('Сдружител', 'Member organisation')}</th><th>${L('Вноска,€', 'Fee,€')}</th><th>${L('Фактуриране', 'Billing')}</th><th>${L('Представител', 'Representative')}</th><th>${L('Имейл', 'E-mail')}</th><th>${L('Нова парола', 'New password')}</th><th>${L('Дължими', 'Outstanding')}</th><th></th><th></th></tr></thead><tbody>` +
    ORG_ROWS.map((o, i) => `<tr data-i="${i}" class="${o.dirty ? 'dirty' : ''}">
      <td><input data-k="name" value="${esc(o.name)}" placeholder="${RN.lang === 'en' ? 'Name' : 'Име'}"></td>
      <td><input data-k="fee" type="number" min="0" step="500" value="${o.fee}" class="num${feeOk(o.fee) ? '' : ' bad'}"></td>
      <td><select data-k="period">${Object.entries(PERIODS).map(([k, t]) => `<option value="${k}"${+k === (+o.period || 1) ? ' selected' : ''}>${RN.lang === 'en' ? t[1] : t[0]}</option>`).join('')}</select></td>
      <td><input data-k="rep_name" value="${esc(o.rep_name)}"></td>
      <td><input data-k="rep_email" type="email" value="${esc(o.rep_email)}"></td>
      <td><div class="mbPassCell"><input data-k="pass" type="text" value="${esc(o.pass)}" placeholder="${o.has_pass ? '••••••' : ''}" autocomplete="off">${lockBtn(o, i)}</div></td>
      <td class="num">${o.id ? money(o.due || 0) : '—'}</td>
      <td><button class="mbMore${o.details && (o.details.bulstat || o.details.iban) ? ' has' : ''}" type="button" data-det="${i}"${o.id ? '' : ' disabled'} title="${o.id ? (RN.lang === 'en' ? 'BULSTAT, address, bank account, finance contacts' : 'БУЛСТАТ, адрес, банкова сметка, лица за финансова отчетност') : (RN.lang === 'en' ? 'Save the new member first' : 'Първо запазете новия сдружител')}">${L('Данни', 'Details')} ▸</button></td>
      <td><button class="mbX" type="button" data-del="${i}" title="${RN.lang === 'en' ? 'Delete' : 'Изтрий'}">✕</button></td></tr>`).join('') + '</tbody>';
}
/* padlock next to the password: closed = the representative cannot sign in yet, open = allowed */
const LOCK_SVG = open => `<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10.5" rx="2.2" fill="currentColor"/>` +
  `<path d="${open ? 'M8 10.5V7a4 4 0 0 1 7.6-1.7' : 'M8 10.5V7a4 4 0 0 1 8 0v3.5'}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="15.6" r="1.6" fill="var(--solid)"/></svg>`;
/* synthesized padlock sounds (Web Audio, no files): 'unlock' = key turning in two ticks, then the shackle
   springs up; 'lock' = the shackle pressed down and the latch snapping shut */
let PAD_AC = null;
function padSound(kind) {
  try {
    PAD_AC = PAD_AC || new (window.AudioContext || window.webkitAudioContext)();
    const ac = PAD_AC; if (ac.state === 'suspended') ac.resume();
    const t0 = ac.currentTime + .01, out = ac.createGain(); out.gain.value = .6; out.connect(ac.destination);
    const click = (at, freq, q, vol, dur = .03) => {      /* a short metallic click: filtered noise burst */
      const n = Math.floor(ac.sampleRate * dur), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 4);
      const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = vol;
      s.connect(f).connect(g).connect(out); s.start(at);
    };
    const ring = (at, f0, vol, dec) => [[1, 1], [2.76, .5], [5.4, .25]].forEach(([r, a]) => {   /* small steel body ringing */
      const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.value = f0 * r;
      g.gain.setValueAtTime(vol * a, at); g.gain.exponentialRampToValueAtTime(.0005, at + dec);
      o.connect(g).connect(out); o.start(at); o.stop(at + dec + .03);
    });
    const thud = (at, f, vol) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle';
      o.frequency.setValueAtTime(f, at); o.frequency.exponentialRampToValueAtTime(f * .5, at + .07);
      g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(.001, at + .08); o.connect(g).connect(out); o.start(at); o.stop(at + .1); };
    if (kind === 'unlock') {
      click(t0, 3800, 6, .55); click(t0 + .09, 4300, 6, .5);            /* key turns: tick, tick */
      click(t0 + .2, 2600, 3, .9, .05); thud(t0 + .2, 420, .35);         /* shackle springs up */
      ring(t0 + .2, 1850, .12, .35);
    } else {
      thud(t0, 300, .3); click(t0, 1900, 2.5, .5, .04);                  /* shackle pressed down */
      click(t0 + .055, 5200, 8, .95, .025); ring(t0 + .055, 2300, .14, .28);   /* latch snaps shut */
    }
  } catch (e) { /* no sound if audio is unavailable */ }
}
function lockBtn(o, i) {
  const lk = o.locked !== false, en = RN.lang === 'en';
  const tip = !o.id ? (en ? 'Save the new member first' : 'Първо запазете новия сдружител')
    : lk ? (en ? 'Locked: the representative cannot sign in. Click to allow access.' : 'Заключен: представителят не може да влиза. Щракнете, за да разрешите достъпа.')
         : (en ? 'Unlocked: the representative can sign in. Click to block access.' : 'Отключен: представителят може да влиза. Щракнете, за да спрете достъпа.');
  return `<button class="mbLock${lk ? ' on' : ''}" type="button" data-lock="${i}" aria-pressed="${lk}" title="${tip}" aria-label="${tip}"${o.id ? '' : ' disabled'}>${LOCK_SVG(!lk)}</button>`;
}
const feeOk = v => /^\d+$/.test(String(v).trim()) && +v % 500 === 0;
$('#orgTable').addEventListener('input', e => { const inp = e.target.closest('input,select'); if (!inp) return; const tr = inp.closest('tr'), r = ORG_ROWS[+tr.dataset.i]; r[inp.dataset.k] = inp.value; r.dirty = true; tr.classList.add('dirty');
  if (inp.dataset.k === 'fee') inp.classList.toggle('bad', !feeOk(inp.value)); });
$('#orgAdd').addEventListener('click', () => { ORG_ROWS.unshift({ id: '', name: '', fee: 0, period: 1, rep_name: '', rep_email: '', pass: '', has_pass: false, due: 0, dirty: true }); drawOrgs(); $('#orgTable tbody input').focus(); });
$('#orgTable').addEventListener('click', async e => {
  const det = e.target.closest('[data-det]'); if (det) { openOrgDlg(ORG_ROWS[+det.dataset.det]); return; }
  const lb = e.target.closest('[data-lock]');
  if (lb) {   /* saved at once, without the "Запази" button */
    const i = +lb.dataset.lock, r = ORG_ROWS[i]; if (!r.id) return;
    flash($('#orgErr')); flash($('#orgOk')); lb.disabled = true;
    try {
      const d = await api('org_lock', { json: { id: r.id, locked: r.locked === false } });
      padSound(d.locked ? 'lock' : 'unlock');
      r.locked = d.locked; const o = ORGS.find(x => x.id === r.id); if (o) o.locked = d.locked;
      lb.outerHTML = lockBtn(r, i);
      flash($('#orgOk'), null, d.locked
        ? [`„${esc(r.name)}“ е заключен — представителят не може да влиза.`, `“${esc(r.name)}” is locked — the representative cannot sign in.`]
        : [`„${esc(r.name)}“ е отключен — представителят вече може да влиза${r.rep_email ? ' с ' + esc(r.rep_email) : ''}.`, `“${esc(r.name)}” is unlocked — the representative can now sign in${r.rep_email ? ' with ' + esc(r.rep_email) : ''}.`]);
    } catch (x) { lb.disabled = false; flash($('#orgErr'), x); }
    return;
  }
  const b = e.target.closest('[data-del]'); if (!b) return; const r = ORG_ROWS[+b.dataset.del];
  if (!r.id) { ORG_ROWS.splice(+b.dataset.del, 1); drawOrgs(); return; }
  if (!confirm(RN.lang === 'en' ? `Delete “${r.name}” together with all of its invoices? This cannot be undone.` : `Да изтрия ли „${r.name}“ заедно с всичките му фактури? Това не може да се отмени.`)) return;
  try { await api('org_delete', { json: { id: r.id } }); await loadOrgs(); renderOrgs(); flash($('#orgOk'), null, ['Сдружителят е изтрит.', 'Member deleted.']); flash($('#orgErr')); }
  catch (x) { flash($('#orgErr'), x); }
});
/* two "Запази" buttons (top right and under the table) do the same; messages show next to the one clicked */
document.querySelectorAll('[data-org-save]').forEach(b => b.addEventListener('click', saveOrgs));
async function saveOrgs(e) {
  const btn = e.currentTarget, rows = ORG_ROWS.filter(r => r.dirty), top = btn.id === 'orgSaveTop';
  const errEl = $(top ? '#orgErrTop' : '#orgErr'), okEl = $(top ? '#orgOkTop' : '#orgOk');
  ['#orgErr', '#orgOk', '#orgErrTop', '#orgOkTop'].forEach(s => flash($(s)));
  if (!rows.length) return flash(okEl, null, ['Няма промени за запазване.', 'There are no changes to save.']);
  const badFee = rows.find(r => !feeOk(r.fee));
  if (badFee) return flash(errEl, { bg: `Месечната вноска на „${badFee.name || '(без име)'}“ трябва да е цяло число в евро, кратно на 500 (например 500, 1000, 1500).`, en: `The monthly fee of “${badFee.name || '(no name)'}” must be a whole number of euros, a multiple of 500 (e.g. 500, 1000, 1500).` });
  busy(btn, true); let n = 0;
  for (const r of rows) {
    try { await api('org_save', { json: { id: r.id, name: r.name, fee: r.fee, period: +r.period || 1, rep_name: r.rep_name, rep_email: r.rep_email, pass: r.pass } }); n++; }
    catch (x) { flash(errEl, { bg: `„${r.name || '(без име)'}“: ${x.bg}`, en: `“${r.name || '(no name)'}”: ${x.en}` }); break; }
  }
  await loadOrgs(); const failed = rows.length - n;
  if (failed) { const keep = ORG_ROWS.filter(r => r.dirty).slice(n); renderOrgs(); keep.forEach(k => { const i = ORG_ROWS.findIndex(o => o.id && o.id === k.id); if (i >= 0) ORG_ROWS[i] = k; else ORG_ROWS.unshift(k); }); drawOrgs(); }
  else renderOrgs();
  if (n) flash(okEl, null, [`Запазени редове: ${n}.`, `Rows saved: ${n}.`]);
  busy(btn, false);
}

/* extra data of a member, edited in a dialog */
let DLG_ROW = null;
function openOrgDlg(r) {
  if (!r || !r.id) return;
  DLG_ROW = r; const f = $('#orgDlgForm'); msg(f);
  $('#orgDlgTitle').textContent = r.name;
  f.phone.value = r.rep_phone || ''; fillDetails(f, r.details || {});
  $('#orgDlg').showModal();
}
$('#orgDlg').addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === $('#orgDlg')) $('#orgDlg').close(); });
$('#orgDlgForm').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('button[type=submit]'), r = DLG_ROW; msg(f); busy(btn, true);
  try {
    const details = readDetails(f), phone = f.phone.value.trim();
    await api('org_details', { json: { id: r.id, phone, details } });
    await loadOrgs(); const fresh = ORGS.find(o => o.id === r.id);
    if (fresh) { r.details = fresh.details; r.rep_phone = fresh.rep_phone; }
    drawOrgs(); $('#orgDlg').close();
    flash($('#orgErr')); flash($('#orgOk'), null, [`Данните на „${esc(r.name)}“ са запазени.`, `The details of “${esc(r.name)}” have been saved.`]);
  } catch (x) { msg(f, x); }
  busy(btn, false);
});

/* ---------- operator: balance by member (the same tiles as the member sees, with a "paid" tick) ---------- */
let BAL = [], balYear = null;
async function loadBalance() {
  const sel = $('#balOrg'), keep = sel.value || store.get('balOrg') || '';
  sel.innerHTML = orgOpts(keep, RN.lang === 'en' ? '— choose a member —' : '— изберете сдружител —');
  if (!sel.value) { BAL = []; $('#balGrid').innerHTML = ''; $('#balSums').innerHTML = ''; $('#balYearsOne').innerHTML = ''; return; }
  store.set('balOrg', sel.value);
  try { const d = await api('invoices', { get: { org: sel.value } }); BAL = d.invoices; sums($('#balSums'), d.totals); }
  catch (x) { flash($('#balErr'), x); return; }
  balYear = balYear || pickYear(BAL, store.get('balYear'));
  yearTabs($('#balYearsOne'), balYear);
  drawBalance();
}
function drawBalance() { drawTiles($('#balGrid'), BAL, balYear, true); }
$('#balOrg').addEventListener('change', () => { flash($('#balErr')); flash($('#balOk')); loadBalance(); });
$('#balYearsOne').addEventListener('click', e => { const b = e.target.closest('[data-y]'); if (!b) return; balYear = +b.dataset.y; store.set('balYear', balYear); $$('#balYearsOne .chip').forEach(c => c.classList.toggle('on', c === b)); drawBalance(); });
async function balChanged() { ALL = null; await loadBalance(); loadOrgs(); }
/* the tick is saved at once and the sums above follow */
$('#balGrid').addEventListener('change', async e => {
  const c = e.target.closest('[data-paid]'); if (!c) return; flash($('#balErr')); flash($('#balOk'));
  c.disabled = true;
  try { await api('balance_update', { json: { rows: [{ id: c.dataset.paid, paid: c.checked }] } }); await balChanged(); }
  catch (x) { c.checked = !c.checked; c.disabled = false; flash($('#balErr'), x); }
});
/* moving an invoice: the runner marks the other months of its period, a click on one of them moves it there */
function moveMode(id) {
  $$('#balGrid .mbMoveTo').forEach(b => b.remove());
  $$('#balGrid [data-move]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.move === id)));
  if (!id) return;
  $$('#balGrid .mbInv[data-of]').filter(t => t.dataset.of === id).forEach(t => t.querySelector('.mbThumb').insertAdjacentHTML('beforeend',
    `<button class="mbMoveTo" type="button" data-to="${t.dataset.m}" data-id="${id}">${RUN_SVG}<span>${L('Премести тук', 'Move here')}</span></button>`));
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') moveMode(null); });
$('#balGrid').addEventListener('click', async e => {
  const run = e.target.closest('[data-move]'), to = e.target.closest('[data-to]');
  if (run) { flash($('#balErr')); flash($('#balOk')); moveMode(run.getAttribute('aria-pressed') === 'true' ? null : run.dataset.move); return; }
  if (to) {
    const m = +to.dataset.to; to.disabled = true;
    try { await api('invoice_move', { json: { id: to.dataset.id, at: m } }); await balChanged(); flash($('#balOk'), null, [`Фактурата е преместена в ${MONTHS[m - 1][0].toLowerCase()}.`, `The invoice has been moved to ${MONTHS[m - 1][1]}.`]); }
    catch (x) { moveMode(null); flash($('#balErr'), x); }
    return;
  }
  const mg = e.target.closest('[data-merge]');
  if (mg) {
    flash($('#balErr')); flash($('#balOk'));
    const v = BAL.find(x => x.id === mg.dataset.merge), nx = v && BAL.find(x => x.year === v.year && x.month === v.month + nOf(v)); if (!nx) return;
    const both = { year: v.year, month: v.month, months: nOf(v) + nOf(nx) }, sum = money(+v.amount + +nx.amount);
    const q = RN.lang === 'en'
      ? `Merge the invoice for ${perLabel(v, true)} with the next one (${perLabel(nx, true)})?\n\nOne invoice will remain, for ${perLabel(both, true)}, amount ${sum}, with the file of the first one. The file of the second one will be deleted.${v.paid !== nx.paid ? '\n\nOnly one of them is marked as paid, so the merged invoice will be unpaid.' : ''}`
      : `Да обединя ли фактурата за ${perLabel(v, false).toLowerCase()} със следващата (${perLabel(nx, false).toLowerCase()})?\n\nЩе остане една фактура за ${perLabel(both, false).toLowerCase()} на стойност ${sum}, с файла на първата. Файлът на втората ще бъде изтрит.${v.paid !== nx.paid ? '\n\nСамо едната е отбелязана като платена, затова обединената ще е неплатена.' : ''}`;
    if (!confirm(q)) return;
    try { await api('invoice_merge', { json: { id: v.id } }); await balChanged(); flash($('#balOk'), null, [`Фактурите са обединени във фактура за ${perLabel(both, false).toLowerCase()}.`, `The invoices are merged into one for ${perLabel(both, true)}.`]); }
    catch (x) { flash($('#balErr'), x); }
    return;
  }
  const a = e.target.closest('[data-amt]'), d = e.target.closest('[data-del]');
  if (!a && !d) return; flash($('#balErr')); flash($('#balOk'));
  const v = BAL.find(x => x.id === (a || d).dataset[a ? 'amt' : 'del']); if (!v) return;
  if (a) {
    const ans = prompt(RN.lang === 'en' ? `Amount in euros for ${perLabel(v, true)}:` : `Сума в евро за ${perLabel(v, false).toLowerCase()}:`, String(v.amount));
    if (ans === null) return;
    const val = +String(ans).replace(',', '.').replace(/\s/g, '');
    if (!isFinite(val) || val < 0 || String(ans).trim() === '') return flash($('#balErr'), { bg: 'Сумата трябва да е число (0 или повече).', en: 'The amount must be a number (0 or more).' });
    try { await api('balance_update', { json: { rows: [{ id: v.id, paid: v.paid, amount: Math.round(val * 100) / 100 }] } }); await balChanged(); flash($('#balOk'), null, ['Сумата е поправена.', 'The amount has been corrected.']); }
    catch (x) { flash($('#balErr'), x); }
    return;
  }
  if (!confirm(RN.lang === 'en' ? `Delete the invoice for ${perLabel(v, true)}? This cannot be undone.` : `Да изтрия ли фактурата за ${perLabel(v, false).toLowerCase()}? Това не може да се отмени.`)) return;
  try { await api('invoice_delete', { json: { id: v.id } }); await balChanged(); flash($('#balOk'), null, ['Фактурата е изтрита.', 'Invoice deleted.']); }
  catch (x) { flash($('#balErr'), x); }
});

/* ---------- operator: summary balance, all members by year ---------- */
let balMode = store.get('balMode') === 'all' ? 'all' : 'one', ALL = null, allYear = +store.get('allYear') || null;
function setBalMode(m) {
  balMode = m; store.set('balMode', m);
  $$('#balModes .chip').forEach(c => c.classList.toggle('on', c.dataset.mode === m));
  $('#balOne').hidden = m !== 'one'; $('#balAll').hidden = m !== 'all';
  if (m === 'all') loadAll(); else loadBalance();
}
$('#balModes').addEventListener('click', e => { const c = e.target.closest('[data-mode]'); if (c) setBalMode(c.dataset.mode); });
async function loadAll() {
  try { ALL = await api('balance_all'); } catch (x) { $('#balAllTable').innerHTML = `<tbody><tr><td class="mbErr">${L(x.bg, x.en)}</td></tr></tbody>`; return; }
  if (!allYear || !ALL.years.includes(allYear)) { const cur = new Date().getFullYear(); allYear = ALL.years.includes(cur) ? cur : ALL.years[0]; }
  $('#balYears').innerHTML = ALL.years.map((y, i) => `<button class="chip${y === allYear ? ' on' : ''}" data-y="${y}" style="--c:${YCOL[i % YCOL.length]}"><span class="sk">${y}</span></button>`).join('');
  drawAll();
}
$('#balYears').addEventListener('click', e => { const b = e.target.closest('[data-y]'); if (!b) return; allYear = +b.dataset.y; store.set('allYear', allYear); $$('#balYears .chip').forEach(c => c.classList.toggle('on', c === b)); drawAll(); });
function drawAll() {
  const en = RN.lang === 'en', inv = ALL.invoices.filter(v => v.year === allYear);
  const num = n => (Math.round(n * 100) / 100).toLocaleString(en ? 'en-GB' : 'bg-BG', { maximumFractionDigits: 2 });
  let tPaid = 0, tDue = 0;
  const rows = ALL.orgs.map(o => {
    const mine = inv.filter(v => v.org === o.id); let paid = 0, due = 0, cells = '';
    for (let m = 1; m <= 12; m++) {
      const v = mine.find(x => m >= x.month && m < x.month + nOf(x));
      if (!v) { cells += '<td class="mbC"></td>'; continue; }
      if (v.month !== m) continue;                     /* covered by a quarter / half-year cell to the left */
      const n = Math.min(nOf(v), 13 - m);
      if (v.paid) paid += +v.amount; else due += +v.amount;
      cells += `<td class="mbC ${v.paid ? 'paid' : 'due'}"${n > 1 ? ` colspan="${n}" style="--n:${n}"` : ''}><a href="${fileUrl('invoice', { id: v.id })}" title="${esc(perLabel(v, en))} · ${v.paid ? (en ? 'paid' : 'платена') : (en ? 'unpaid' : 'неплатена')}">${num(v.amount)}</a></td>`;
    }
    tPaid += paid; tDue += due;
    return `<tr><th scope="row"><a href="#balance" data-org="${o.id}">${esc(o.name)}</a></th>${cells}<td class="mbT first mbTP${paid ? '' : ' zero'}">${money(paid)}</td><td class="mbT mbTD${due > 0 ? ' due' : ' zero'}">${money(due)}</td></tr>`;
  }).join('');
  $('#balAllTable').innerHTML = `<colgroup><col class="cN">${'<col class="cM">'.repeat(12)}<col class="cT"><col class="cT"></colgroup><thead><tr><th>${L('Сдружител', 'Member organisation')}</th>${MONTHS.map(m => `<th class="mbC" title="${en ? m[1] : m[0]}">${(en ? m[1] : m[0]).slice(0, 3)}</th>`).join('')}<th class="num mbT first">${L('Платени', 'Paid')}</th><th class="num mbT">${L('Дължими', 'Outstanding')}</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><th scope="row">${L(`Общо за ${allYear}`, `Total for ${allYear}`)}</th><td colspan="12"></td><td class="mbT first mbTP">${money(tPaid)}</td><td class="mbT mbTD${tDue > 0 ? ' due' : ''}">${money(tDue)}</td></tr></tfoot>`;
}
$('#balAllTable').addEventListener('click', e => { const a = e.target.closest('[data-org]'); if (!a) return; e.preventDefault(); $('#balOrg').innerHTML = orgOpts(a.dataset.org, ''); $('#balOrg').value = a.dataset.org; balYear = allYear; setBalMode('one'); });

/* ---------- operator: TechCare requests ---------- */
async function loadTickets() {
  let d; try { d = await api('tickets'); } catch (x) { $('#tkList').innerHTML = `<p class="mbErr">${L(x.bg, x.en)}</p>`; return; }
  if (!d.tickets.length) { $('#tkList').innerHTML = `<p class="note">${L('Няма заявки.', 'There are no requests.')}</p>`; return; }
  $('#tkList').innerHTML = d.tickets.map(t => `<article class="card mbTk${t.done ? ' done' : ''}" data-id="${t.id}">
    <header><b>${L(...TYPES[t.type])}</b><span>${new Date(t.created).toLocaleString(RN.lang === 'en' ? 'en-GB' : 'bg-BG')}</span></header>
    <div class="mbTkWho">${esc(t.name || '')} &lt;<a href="mailto:${esc(t.email)}">${esc(t.email)}</a>&gt;${t.org ? ' · ' + esc(t.org) : ''}</div>
    ${'mailed' in t ? (t.mailed ? `<div class="mbTkMail ok">✓ ${L('Известието е изпратено по имейл.', 'The notification was e-mailed.')}</div>` : `<div class="mbTkMail bad">✗ ${L('Известието не беше изпратено по имейл', 'The notification e-mail was not sent')}${t.mail_error ? ': ' + esc(t.mail_error) : ''}</div>`) : ''}
    <p class="mbTkText">${esc(t.text).replace(/\n/g, '<br>')}</p>
    ${t.files.length ? `<ul class="mbFiles">${t.files.map((f, n) => `<li><a href="${fileUrl('ticket', { id: t.id, n })}" target="_blank" rel="noopener">${esc(f.name)}</a> <small>${mb(f.size)}</small></li>`).join('')}</ul>` : ''}
    <footer><label class="mbCheck"><input type="checkbox" data-done${t.done ? ' checked' : ''}><span></span> ${L('Решена', 'Resolved')}</label><button class="btn" type="button" data-del>${L('Изтрий', 'Delete')}</button></footer></article>`).join('');
}
$('#tkList').addEventListener('change', async e => { const c = e.target.closest('[data-done]'); if (!c) return; const card = c.closest('[data-id]');
  try { await api('ticket_update', { json: { id: card.dataset.id, done: c.checked } }); card.classList.toggle('done', c.checked); } catch (x) { alert(L(x.bg, x.en).replace(/<[^>]+>/g, '')); } });
$('#tkList').addEventListener('click', async e => { const b = e.target.closest('[data-del]'); if (!b) return; const card = b.closest('[data-id]');
  if (!confirm(RN.lang === 'en' ? 'Delete this request and its attachments?' : 'Да изтрия ли заявката и прикачените файлове?')) return;
  try { await api('ticket_update', { json: { id: card.dataset.id, delete: true } }); card.remove(); } catch (x) { alert(RN.lang === 'en' ? x.en : x.bg); } });

/* ---------- operator: notification e-mail (SMTP) ---------- */
async function loadMail() {
  const f = $('#mailForm'); msg(f);
  let d; try { d = await api('mail_get'); } catch (x) { msg(f, x); return; }
  const m = d.mail;
  ['host', 'user', 'from', 'from_name', 'to'].forEach(k => f[k].value = m[k] || '');
  f.port.value = m.port || ''; f.secure.value = m.secure || 'ssl';
  f.pass.value = ''; f.clear_pass.checked = false;
  f.pass.placeholder = m.has_pass ? (RN.lang === 'en' ? '•••••••• (saved — leave empty to keep it)' : '•••••••• (запазена — оставете празно, за да не се сменя)') : '';
  $('#mailClearWrap').hidden = !m.has_pass;
}
$('#mailForm').secure.addEventListener('change', e => { const p = $('#mailForm').port; if (!p.value || p.value === '465' || p.value === '587') p.value = { ssl: '465', tls: '587' }[e.target.value] || p.value; });
async function saveMail() {
  const f = $('#mailForm');
  if (!f.to.value.trim()) throw { bg: 'Въведете получател на известията.', en: 'Enter who should receive the notifications.' };
  const json = { host: f.host.value.trim(), port: f.port.value.trim(), secure: f.secure.value, user: f.user.value.trim(), pass: f.pass.value,
    clear_pass: f.clear_pass.checked, from: f.from.value.trim(), from_name: f.from_name.value.trim(), to: f.to.value.trim() };
  await api('mail_save', { json });
}
$('#mailForm').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('[type=submit]'); msg(f); busy(btn, true);
  try { await saveMail(); await loadMail(); msg(f, null, ['Настройките са запазени.', 'The settings have been saved.']); }
  catch (x) { msg(f, x); }
  busy(btn, false);
});
$('#mailTest').addEventListener('click', async e => {
  const f = $('#mailForm'), btn = e.currentTarget; msg(f); busy(btn, true);
  try { await saveMail(); const d = await api('mail_test', { json: {} }); await loadMail();
    msg(f, null, [`Тестовият имейл е изпратен до ${esc(d.to)}. Проверете пощата (и папка „Спам“).`, `The test e-mail has been sent to ${esc(d.to)}. Check the inbox (and the Spam folder).`]); }
  catch (x) { msg(f, x); }
  busy(btn, false);
});

/* operators only: right after signing in, when they last signed in before */
function lastLogin(iso) {
  const t = iso && new Date(iso);
  if (!t || isNaN(t)) { RN.toast(L('Няма записано предишно влизане. От днес то ще се показва тук.', 'No earlier sign-in is on record. From now on it will be shown here.'), 9000); return; }
  const P = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t).map(x => [x.type, x.value]));
  const day = `${P.day}.${P.month}.${P.year}`, hm = `${P.hour}:${P.minute}`;
  RN.toast(L(`Последно влизане: <b>${day} в ${hm} ч.</b>`, `Last sign-in: <b>${day} at ${hm}</b>`), 9000);
}

/* ---------- statistics ---------- */
/* a member's open view is reported once a minute while the page is in front (session length in the "Members" dashboard) */
let ST_T = null;
function stTimer(v) { clearInterval(ST_T); ST_T = null; if (!v) return;
  ST_T = setInterval(() => { if (document.visibilityState === 'visible' && ME && ME.kind === 'member') RN.stat('beat', { mv: location.hash.slice(1) || v }); }, 60000); }
/* stage 1: what has been collected so far */
const CC_NAME = cc => { try { return new Intl.DisplayNames([RN.lang === 'en' ? 'en' : 'bg'], { type: 'region' }).of(cc); } catch (e) { return cc; } };
async function loadStats() {
  loadMlog();
  const sums = $('#stSums'), info = $('#stInfo'); let d;
  try { d = await api('status', { url: 'member/stats.php' }); } catch (x) { info.innerHTML = `<p class="mbErr">${L(x.bg, x.en)}</p>`; return; }
  const t = d.today, nf = n => RN.nf(n, 0, RN.lang);
  sums.innerHTML = `<div class="mbSum"><span>${L('Прегледи на страници днес', 'Page views today')}</span><b>${nf(t.views)}</b></div>
    <div class="mbSum"><span>${L('Посетители днес', 'Visitors today')}</span><b>${nf(t.visitors)}</b></div>
    <div class="mbSum"><span>${L('Сдружители днес', 'Members today')}</span><b>${nf(t.members)}</b></div>`;
  const PG = Object.fromEntries(RN.PAGES.map(p => [p.id, RN.L(p.bg, p.en)])); PG.member = L('Членска зона', 'Member area');
  const list = (o, f) => Object.entries(o).slice(0, 10).map(([k, n]) => `${f(k)} – ${nf(n)}`).join(', ') || '—';
  const day = s => s ? s.split('-').reverse().join('.') : '—';
  info.innerHTML = `<dl class="stDl">
    <dt>${L('Събиране от', 'Collecting since')}</dt><dd>${day(d.since)} · ${L('дни със записи', 'days with data')}: ${nf(d.days)} · ${(d.bytes / 1048576).toFixed(2).replace('.', RN.lang === 'en' ? '.' : ',')} MB</dd>
    <dt>${L('Страници днес', 'Pages today')}</dt><dd>${list(t.pages, k => PG[k] || esc(k))}</dd>
    <dt>${L('Държави днес', 'Countries today')}</dt><dd>${d.geo ? list(t.countries, k => esc(CC_NAME(k))) + ` <small class="stSrc">· <a href="https://db-ip.com" target="_blank" rel="noopener">IP Geolocation by DB-IP</a></small>` : L('таблицата с държавите още не е качена', 'the country table is not uploaded yet')}</dd>
    <dt>${L('Събития от сдружители днес', 'Member events today')}</dt><dd>${nf(t.member_events)}</dd>
    <dt>${L('Неуспешни опити за вход днес', 'Failed sign-ins today')}</dt><dd>${nf(t.failed)}</dd></dl>`;
}

/* member activity of one day (simple list until the "Members" dashboard) */
const ST_VIEWS = { profile: ['Профил', 'Profile'], invoices: ['Фактури и вноски', 'Invoices & fees'], monitoring: ['Мониторинг и трафик', 'Monitoring & traffic'], techcare: ['NRN TechCare', 'NRN TechCare'] };
const ST_ACTS = { profile: ['Промени профила си', 'Changed the profile'], org_data: ['Промени данните на организацията', 'Changed the organisation data'], password: ['Смени паролата си', 'Changed the password'] };
let ST_DAY = '', ST_ORG = '';
const stDur = ms => { const s = Math.round(ms / 1000), m = Math.floor(s / 60);
  return m ? L(`${m} мин ${s % 60} с`, `${m} min ${s % 60} s`) : L(`${s} с`, `${s} s`); };
function stWhat(x) {
  const PG = Object.fromEntries(RN.PAGES.map(p => [p.id, [p.bg, p.en]]));
  switch (x.e) {
    case 'login': return L('Влезе в членската зона', 'Signed in');
    case 'logout': return L('Излезе', 'Signed out');
    case 'fail': return L('Неуспешен опит за вход', 'Failed sign-in') + (x.em ? ` <small class="stSrc">(${esc(x.em)})</small>` : '');
    case 'mv': { const v = ST_VIEWS[x.mv] || [x.mv, x.mv]; return L(`Отвори „${esc(v[0])}“`, `Opened “${esc(v[1])}”`); }
    case 'start': { const p = PG[x.p] || [x.p, x.p]; return L(`Гледа публичната страница „${esc(p[0])}“`, `Viewed the public page “${esc(p[1])}”`) + (x.dur != null ? ` <small class="stSrc">(${stDur(x.dur)})</small>` : ''); }
    case 'act':
      if (x.act === 'invoice') { const [y, m] = (x.inv || '').split('-'); return L(`Отвори фактура за ${MONTHS[+m - 1] ? MONTHS[+m - 1][0].toLowerCase() : m} ${y}`, `Opened the invoice for ${MONTHS[+m - 1] ? MONTHS[+m - 1][1] : m} ${y}`); }
      if (x.act === 'ticket') { const t = TYPES[x.type] || ['', '']; return L(`Изпрати заявка TechCare (${t[0].toLowerCase()})`, `Sent a TechCare request (${t[1].toLowerCase()})`); }
      return ST_ACTS[x.act] ? L(...ST_ACTS[x.act]) : esc(x.act);
  }
  return esc(x.e);
}
async function loadMlog() {
  const tb = $('#stLog'); let d;
  try { d = await api('mlog', { url: 'member/stats.php', get: Object.assign(ST_DAY ? { day: ST_DAY } : {}, ST_ORG ? { org: ST_ORG } : {}) }); } catch (x) { tb.innerHTML = `<tr><td>${L(x.bg, x.en)}</td></tr>`; return; }
  ST_DAY = d.day; ST_ORG = d.org;
  $('#stOrg').innerHTML = `<option value="">${RN.lang === 'en' ? 'All members' : 'Всички сдружители'}</option>` + d.members.slice().sort((a, b) => a.name.localeCompare(b.name, 'bg')).map(m => `<option value="${m.id}"${m.id === d.org ? ' selected' : ''}>${esc(m.name)}</option>`).join('');
  $('#stDay').innerHTML = `<option value="all"${d.day === 'all' ? ' selected' : ''}>${RN.lang === 'en' ? 'All days' : 'Всички дни'}</option>`
    + (d.days.length ? d.days : [d.day]).filter(x => x !== 'all').map(x => `<option value="${x}"${x === d.day ? ' selected' : ''}>${x.split('-').reverse().join('.')}</option>`).join('');
  const many = d.day === 'all';
  const hm = ts => { const P = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ts * 1000)).map(x => [x.type, x.value]));
    return (many ? `${P.day}.${P.month} ` : '') + `${P.hour}:${P.minute}`; };
  tb.innerHTML = `<thead><tr><th>${many ? L('Ден и час', 'Day and time') : L('Час', 'Time')}</th><th>${L('Сдружител', 'Member')}</th><th>${L('Какво', 'What')}</th></tr></thead><tbody>`
    + (d.events.length ? d.events.slice().reverse().map(x => `<tr${x.e === 'fail' ? ' class="stFail"' : ''}><td>${hm(x.ts)}</td><td>${esc(x.org || '—')}</td><td>${stWhat(x)}</td></tr>`).join('')
      : `<tr><td colspan="3" class="note">${many ? L('Няма записана активност.', 'No activity recorded.') : L('Няма активност за този ден.', 'No activity on this day.')}</td></tr>`) + '</tbody>';
}
$('#stDay').addEventListener('change', e => { ST_DAY = e.target.value; loadMlog(); });
$('#stOrg').addEventListener('change', e => { ST_ORG = e.target.value; loadMlog(); });

/* language switch: redraw the parts built in JS */
document.addEventListener('rn:lang', () => {
  fillTypes(); if (!ME) return;
  fillProfile(); const v = location.hash.slice(1);
  if (v === 'invoices') renderInvGrid(); if (v === 'upload') fillUpload(); if (v === 'orgs') drawOrgs(); if (v === 'balance') { if (balMode === 'all') { if (ALL) drawAll(); } else if (BAL.length) loadBalance(); } if (v === 'tickets') loadTickets(); if (v === 'mail') loadMail(); if (v === 'stats') loadStats();
});

/* start */
api('me').then(d => { if (d.years) YEARS = d.years; d.me ? enter(d.me) : showLogin(); }).catch(() => showLogin());
})();
