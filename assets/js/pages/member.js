/* NRN BG member area: login, profile, invoices, TechCare; operator menus for invoices, member data, balance and requests.
   Talks to member/api.php (PHP, session cookie). All texts are bilingual through RN.L / lang spans. */
(() => {
const { $, $$, L } = RN;
const API = 'member/api.php';
const MONTHS = [['Януари', 'January'], ['Февруари', 'February'], ['Март', 'March'], ['Април', 'April'], ['Май', 'May'], ['Юни', 'June'],
  ['Юли', 'July'], ['Август', 'August'], ['Септември', 'September'], ['Октомври', 'October'], ['Ноември', 'November'], ['Декември', 'December']];
const TYPES = { connectivity: ['Проблем със свързаност', 'Connectivity problem'], ddos: ['DDoS атака', 'DDoS attack'], unreachable: ['Недостъпен адрес', 'Unreachable address'], other: ['Друго', 'Other'] };
/* billing periods: 1 month, a calendar quarter, a calendar half-year */
const PERIODS = { 1: ['Месечно', 'Monthly'], 3: ['Тримесечно', 'Quarterly'], 6: ['Шестмесечно', 'Half-yearly'] };
const ROMAN = ['I', 'II', 'III', 'IV'];
const nOf = v => +v.months || 1;
const mName = (m, en) => MONTHS[m - 1][en ? 1 : 0];
/* "Януари 2027" or "Януари – Март 2027" */
const perLabel = (v, en) => nOf(v) === 1 ? `${mName(v.month, en)} ${v.year}` : `${mName(v.month, en)} – ${mName(v.month + nOf(v) - 1, en)} ${v.year}`;
const perL = v => L(perLabel(v, false), perLabel(v, true));
/* choices for the upload form: "I тримесечие (януари – март)" */
function periodChoices(n) {
  return Array.from({ length: 12 / n }, (_, k) => { const m = k * n + 1, span = [mName(m, false).toLowerCase() + ' – ' + mName(m + n - 1, false).toLowerCase(), mName(m, true) + ' – ' + mName(m + n - 1, true)];
    return { m, t: n === 1 ? [mName(m, false), mName(m, true)] : n === 3 ? [`${ROMAN[k]} тримесечие (${span[0]})`, `Q${k + 1} (${span[1]})`] : [`${ROMAN[k]} шестмесечие (${span[0]})`, `H${k + 1} (${span[1]})`] }; });
}
const TK_EXT = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'tif', 'tiff', 'webp', 'svg', 'pdf'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (Math.round(n * 100) / 100).toLocaleString(RN.lang === 'en' ? 'en-GB' : 'bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const mb = n => (n / 1048576).toFixed(n < 1048576 ? 2 : 1) + ' MB';
let ME = null, YEARS = [2026, 2027, 2028, 2029, 2030], ORGS = [];

/* ---------- API ---------- */
async function api(a, { body, json, get } = {}) {
  const url = `${API}?a=${a}${get ? '&' + new URLSearchParams(get) : ''}`;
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
function showLogin() { ME = null; $('#mbApp').hidden = true; $('#mbLogin').hidden = false; }
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('button'), err = $('#loginErr');
  if (!f.email.value.trim() || !f.pass.value) { flash(err, { bg: 'Въведете имейл и парола.', en: 'Enter your e-mail and password.' }); return; }
  busy(btn, true);
  try { const d = await api('login', { json: { email: f.email.value, pass: f.pass.value } }); f.pass.value = ''; flash(err); await enter(d.me); }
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
  ({ invoices: loadInvoices, upload: fillUpload, orgs: renderOrgs, balance: () => setBalMode(balMode), tickets: loadTickets, mail: loadMail }[v] || (() => {}))();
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
  const f = $('#profileForm'); f.name.value = ME.name || ''; f.email.value = ME.email || ''; f.org.value = ME.org || '';
  $('#profOrgRow').hidden = ME.kind === 'op';
}
$('#profileForm').photo.addEventListener('change', e => {
  const file = e.target.files[0]; if (!file) return;
  if (file.size > 5 * 1048576) { msg($('#profileForm'), { bg: 'Снимката е по-голяма от 5 MB.', en: 'The photo is larger than 5 MB.' }); e.target.value = ''; return; }
  $('#profAvatar').innerHTML = `<img src="${URL.createObjectURL(file)}" alt="">`;
  msg($('#profileForm'), null, ['Натиснете „Запази“, за да запазите снимката.', 'Press “Save” to keep the photo.']);
});
$('#profileForm').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('button[type=submit]');
  const fd = new FormData(); fd.append('name', f.name.value); if (f.photo.files[0]) fd.append('photo', f.photo.files[0]);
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
  if (!invYear) { const withInv = YEARS.filter(y => INV.some(v => v.year === y)); invYear = withInv.length ? withInv[withInv.length - 1] : YEARS[0]; }
  const COL = ['var(--am)', 'var(--g2)', 'var(--pk)', 'var(--gr)', 'var(--cy)']; // 2026 orange, 2027 violet, 2028 pink, 2029 green, 2030 cyan
  $('#invYears').innerHTML = YEARS.map((y, i) => `<button class="chip${y === invYear ? ' on' : ''}" data-y="${y}" style="--c:${COL[i % COL.length]}"><span class="sk">${y}</span></button>`).join('');
  renderInvGrid();
}
$('#invYears').addEventListener('click', e => { const b = e.target.closest('[data-y]'); if (!b) return; invYear = +b.dataset.y; $$('#invYears .chip').forEach(c => c.classList.toggle('on', c === b)); renderInvGrid(); });
function renderInvGrid() {
  /* one tile per invoice; free slots follow the member's billing period (month, quarter or half-year) */
  const cells = [], n = +(ME && ME.period) || 1, at = m => INV.find(x => x.year === invYear && m >= x.month && m < x.month + nOf(x));
  for (let m = 1; m <= 12; m++) {
    const v = at(m);
    if (v) { if (v.month === m) cells.push({ m, v }); continue; }
    if (n > 1 && (m - 1) % n === 0 && ![...Array(n).keys()].some(k => at(m + k))) { cells.push({ m, free: { month: m, months: n, year: invYear } }); m += n - 1; continue; }
    cells.push({ m, free: { month: m, months: 1, year: invYear } });
  }
  $('#invGrid').innerHTML = cells.map(({ v, free }) => {
    const cap = `<div class="mbInvCap">${perL(v || free)}${v ? `<span>${money(v.amount)}</span>` : ''}</div>`;
    return v ? `<a class="mbInv has${v.paid ? ' paid' : ''}" href="${fileUrl('invoice', { id: v.id })}" target="_blank" rel="noopener" title="${esc(v.name)}"><div class="mbThumb"><canvas data-u="${fileUrl('invoice', { id: v.id })}"></canvas>${v.paid ? `<em>${L('Платена', 'Paid')}</em>` : ''}</div>${cap}</a>`
      : `<div class="mbInv"><div class="mbThumb empty"></div>${cap}</div>`;
  }).join('');
  $$('#invGrid canvas[data-u]').forEach(c => thumb(c, c.dataset.u));
}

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

function fillUpload() {
  const f = $('#uploadForm'), keep = f.org.value;
  f.org.innerHTML = orgOpts(keep, RN.lang === 'en' ? '— choose a member —' : '— изберете сдружител —');
  const y = f.year.value;
  f.year.innerHTML = `<option value="">—</option>` + YEARS.map(v => `<option${String(v) === y ? ' selected' : ''}>${v}</option>`).join('');
  upFee();
}
const upPeriod = () => { const o = ORGS.find(x => x.id === $('#uploadForm').org.value); return o ? (+o.period || 1) : 1; };
function fillMonths() {
  const f = $('#uploadForm'), n = upPeriod(), m = f.month.value, en = RN.lang === 'en';
  f.months.value = n;
  $('#upMonthLbl').innerHTML = n === 1 ? L('Месец', 'Month') : n === 3 ? L('Тримесечие', 'Quarter') : L('Шестмесечие', 'Half-year');
  f.month.innerHTML = `<option value="">—</option>` + periodChoices(n).map(c => `<option value="${c.m}"${String(c.m) === m ? ' selected' : ''}>${en ? c.t[1] : c.t[0]}</option>`).join('');
}
function upFee() {
  fillMonths();
  const o = ORGS.find(x => x.id === $('#uploadForm').org.value), n = upPeriod();
  const per = o ? L(`Фактуриране: <b>${PERIODS[n][0].toLowerCase()}</b>. `, `Billing: <b>${PERIODS[n][1].toLowerCase()}</b>. `) : '';
  $('#upFee').innerHTML = o && !(o.fee > 0) ? `<span class="mbWarn">${L('За този сдружител не е зададена месечна вноска — задайте я в „Данни за сдружителите“.', 'No monthly fee is set for this member — set it in “Member data”.')}</span>`
    : !o ? '' : n === 1 ? per + L(`Месечна вноска: <b>${money(o.fee)}</b> — тя ще бъде сумата по фактурата (може да се поправи в „Баланс“).`, `Monthly fee: <b>${money(o.fee)}</b> — it becomes the invoice amount (can be corrected in “Balance”).`)
    : per + L(`Сума по фактурата: ${money(o.fee)} × ${n} месеца = <b>${money(o.fee * n)}</b> (може да се поправи в „Баланс“).`, `Invoice amount: ${money(o.fee)} × ${n} months = <b>${money(o.fee * n)}</b> (can be corrected in “Balance”).`);
}
$('#uploadForm').org.addEventListener('change', upFee);
$('#uploadForm').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('button'), file = f.file.files[0];
  const miss = [];
  if (!f.org.value) miss.push(['сдружител', 'member organisation']);
  if (!f.year.value) miss.push(['година', 'year']);
  if (!f.month.value) miss.push(upPeriod() === 1 ? ['месец', 'month'] : upPeriod() === 3 ? ['тримесечие', 'quarter'] : ['шестмесечие', 'half-year']);
  if (!file) miss.push(['файл с фактурата', 'invoice file']);
  if (miss.length) return msg(f, { bg: 'Не сте избрали: ' + miss.map(m => m[0]).join(', ') + '.', en: 'Not selected: ' + miss.map(m => m[1]).join(', ') + '.' });
  if (!/\.pdf$/i.test(file.name)) return msg(f, { bg: 'Файлът трябва да е PDF.', en: 'The file must be a PDF.' });
  if (file.size > 20 * 1048576) return msg(f, { bg: 'Файлът е по-голям от 20 MB.', en: 'The file is larger than 20 MB.' });
  const fd = new FormData(f);
  busy(btn, true);
  try { await api('invoice_add', { body: fd }); const o = ORGS.find(x => x.id === f.org.value), v = { month: +f.month.value, months: +f.months.value, year: f.year.value };
    msg(f, null, [`Фактурата за ${perLabel(v, false).toLowerCase()} е запазена за ${esc(o ? o.name : '')}.`, `The invoice for ${perLabel(v, true)} is saved for ${esc(o ? o.name : '')}.`]);
    f.file.value = ''; loadOrgs(); }
  catch (x) { msg(f, x); }
  busy(btn, false);
});

let ORG_ROWS = [];
function renderOrgs() {
  ORG_ROWS = ORGS.map(o => ({ ...o, pass: '', dirty: false }));
  drawOrgs();
}
function drawOrgs() {
  const t = $('#orgTable');
  t.innerHTML = `<thead><tr><th>${L('Сдружител', 'Member organisation')}</th><th>${L('Вноска, €', 'Fee, €')}</th><th>${L('Фактуриране', 'Billing')}</th><th>${L('Представител', 'Representative')}</th><th>${L('Имейл', 'E-mail')}</th><th>${L('Нова парола', 'New password')}</th><th>${L('Дължими', 'Outstanding')}</th><th></th></tr></thead><tbody>` +
    ORG_ROWS.map((o, i) => `<tr data-i="${i}" class="${o.dirty ? 'dirty' : ''}">
      <td><input data-k="name" value="${esc(o.name)}" placeholder="${RN.lang === 'en' ? 'Name' : 'Име'}"></td>
      <td><input data-k="fee" type="number" min="0" step="500" value="${o.fee}" class="num${feeOk(o.fee) ? '' : ' bad'}"></td>
      <td><select data-k="period">${Object.entries(PERIODS).map(([k, t]) => `<option value="${k}"${+k === (+o.period || 1) ? ' selected' : ''}>${RN.lang === 'en' ? t[1] : t[0]}</option>`).join('')}</select></td>
      <td><input data-k="rep_name" value="${esc(o.rep_name)}"></td>
      <td><input data-k="rep_email" type="email" value="${esc(o.rep_email)}"></td>
      <td><input data-k="pass" type="text" value="${esc(o.pass)}" placeholder="${o.has_pass ? '••••••' : ''}" autocomplete="off"></td>
      <td class="num">${o.id ? money(o.due || 0) : '—'}</td>
      <td><button class="mbX" type="button" data-del="${i}" title="${RN.lang === 'en' ? 'Delete' : 'Изтрий'}">✕</button></td></tr>`).join('') + '</tbody>';
}
const feeOk = v => /^\d+$/.test(String(v).trim()) && +v % 500 === 0;
$('#orgTable').addEventListener('input', e => { const inp = e.target.closest('input,select'); if (!inp) return; const tr = inp.closest('tr'), r = ORG_ROWS[+tr.dataset.i]; r[inp.dataset.k] = inp.value; r.dirty = true; tr.classList.add('dirty');
  if (inp.dataset.k === 'fee') inp.classList.toggle('bad', !feeOk(inp.value)); });
$('#orgAdd').addEventListener('click', () => { ORG_ROWS.unshift({ id: '', name: '', fee: 0, period: 1, rep_name: '', rep_email: '', pass: '', has_pass: false, due: 0, dirty: true }); drawOrgs(); $('#orgTable tbody input').focus(); });
$('#orgTable').addEventListener('click', async e => {
  const b = e.target.closest('[data-del]'); if (!b) return; const r = ORG_ROWS[+b.dataset.del];
  if (!r.id) { ORG_ROWS.splice(+b.dataset.del, 1); drawOrgs(); return; }
  if (!confirm(RN.lang === 'en' ? `Delete “${r.name}” together with all of its invoices? This cannot be undone.` : `Да изтрия ли „${r.name}“ заедно с всичките му фактури? Това не може да се отмени.`)) return;
  try { await api('org_delete', { json: { id: r.id } }); await loadOrgs(); renderOrgs(); flash($('#orgOk'), null, ['Сдружителят е изтрит.', 'Member deleted.']); flash($('#orgErr')); }
  catch (x) { flash($('#orgErr'), x); }
});
$('#orgSave').addEventListener('click', async e => {
  const btn = e.currentTarget, rows = ORG_ROWS.filter(r => r.dirty);
  flash($('#orgErr')); flash($('#orgOk'));
  if (!rows.length) return flash($('#orgOk'), null, ['Няма промени за запазване.', 'There are no changes to save.']);
  const badFee = rows.find(r => !feeOk(r.fee));
  if (badFee) return flash($('#orgErr'), { bg: `Месечната вноска на „${badFee.name || '(без име)'}“ трябва да е цяло число в евро, кратно на 500 (например 500, 1000, 1500).`, en: `The monthly fee of “${badFee.name || '(no name)'}” must be a whole number of euros, a multiple of 500 (e.g. 500, 1000, 1500).` });
  busy(btn, true); let n = 0;
  for (const r of rows) {
    try { await api('org_save', { json: { id: r.id, name: r.name, fee: r.fee, period: +r.period || 1, rep_name: r.rep_name, rep_email: r.rep_email, pass: r.pass } }); n++; }
    catch (x) { flash($('#orgErr'), { bg: `„${r.name || '(без име)'}“: ${x.bg}`, en: `“${r.name || '(no name)'}”: ${x.en}` }); break; }
  }
  await loadOrgs(); const failed = rows.length - n;
  if (failed) { const keep = ORG_ROWS.filter(r => r.dirty).slice(n); renderOrgs(); keep.forEach(k => { const i = ORG_ROWS.findIndex(o => o.id && o.id === k.id); if (i >= 0) ORG_ROWS[i] = k; else ORG_ROWS.unshift(k); }); drawOrgs(); }
  else renderOrgs();
  if (n) flash($('#orgOk'), null, [`Запазени редове: ${n}.`, `Rows saved: ${n}.`]);
  busy(btn, false);
});

/* ---------- operator: balance ---------- */
let BAL = [];
async function loadBalance() {
  const sel = $('#balOrg'), keep = sel.value;
  sel.innerHTML = orgOpts(keep, RN.lang === 'en' ? '— choose a member —' : '— изберете сдружител —');
  if (!sel.value) { $('#balTable').innerHTML = ''; $('#balSums').innerHTML = ''; $('#balSave').hidden = true; return; }
  try { const d = await api('invoices', { get: { org: sel.value } }); BAL = d.invoices.map(v => ({ ...v })); sums($('#balSums'), d.totals); drawBalance(); }
  catch (x) { flash($('#balErr'), x); }
}
$('#balOrg').addEventListener('change', () => { flash($('#balErr')); flash($('#balOk')); loadBalance(); });
function drawBalance() {
  $('#balSave').hidden = !BAL.length;
  if (!BAL.length) { $('#balTable').innerHTML = `<tbody><tr><td class="mbEmpty">${L('Няма качени фактури за този сдружител.', 'No invoices uploaded for this member.')}</td></tr></tbody>`; return; }
  $('#balTable').innerHTML = `<thead><tr><th>${L('Период', 'Period')}</th><th>${L('Сума, €', 'Amount, €')}</th><th>${L('Фактура', 'Invoice')}</th><th>${L('Платена', 'Paid')}</th><th></th></tr></thead><tbody>` +
    BAL.map((v, i) => `<tr data-i="${i}" class="${v.paid ? 'paid' : ''}"><td>${perL(v)}</td>
      <td><input data-k="amount" type="number" min="0" step="0.01" value="${v.amount}" class="num"></td>
      <td><a class="mbMini" href="${fileUrl('invoice', { id: v.id })}" target="_blank" rel="noopener" title="${esc(v.name)}"><canvas data-u="${fileUrl('invoice', { id: v.id })}"></canvas></a></td>
      <td><label class="mbCheck"><input data-k="paid" type="checkbox"${v.paid ? ' checked' : ''}><span></span></label></td>
      <td><button class="mbX" type="button" data-del="${i}" title="${RN.lang === 'en' ? 'Delete' : 'Изтрий'}">✕</button></td></tr>`).join('') + '</tbody>';
  $$('#balTable canvas[data-u]').forEach(c => thumb(c, c.dataset.u));
}
$('#balTable').addEventListener('input', e => { const inp = e.target.closest('input'); if (!inp) return; const tr = inp.closest('tr'), v = BAL[+tr.dataset.i];
  if (inp.dataset.k === 'paid') { v.paid = inp.checked; tr.classList.toggle('paid', v.paid); } else v.amount = inp.value; tr.classList.add('dirty'); });
$('#balTable').addEventListener('click', async e => {
  const b = e.target.closest('[data-del]'); if (!b) return; const v = BAL[+b.dataset.del];
  if (!confirm(RN.lang === 'en' ? `Delete the invoice for ${perLabel(v, true)}? This cannot be undone.` : `Да изтрия ли фактурата за ${perLabel(v, false).toLowerCase()}? Това не може да се отмени.`)) return;
  try { await api('invoice_delete', { json: { id: v.id } }); flash($('#balOk'), null, ['Фактурата е изтрита.', 'Invoice deleted.']); await loadOrgs(); loadBalance(); }
  catch (x) { flash($('#balErr'), x); }
});
$('#balSave').addEventListener('click', async e => {
  const btn = e.currentTarget; flash($('#balErr')); flash($('#balOk'));
  if (BAL.some(v => v.amount === '' || isNaN(v.amount) || v.amount < 0)) return flash($('#balErr'), { bg: 'Сумите трябва да са числа (0 или повече).', en: 'Amounts must be numbers (0 or more).' });
  busy(btn, true);
  try { await api('balance_update', { json: { rows: BAL.map(v => ({ id: v.id, paid: v.paid, amount: v.amount })) } }); await loadOrgs(); await loadBalance(); flash($('#balOk'), null, ['Данните са актуализирани.', 'The data has been updated.']); }
  catch (x) { flash($('#balErr'), x); }
  busy(btn, false);
});

/* ---------- operator: summary balance, all members by year ---------- */
let balMode = 'one', ALL = null, allYear = null;
const YCOL = ['var(--am)', 'var(--g2)', 'var(--pk)', 'var(--gr)', 'var(--cy)'];
function setBalMode(m) {
  balMode = m;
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
$('#balYears').addEventListener('click', e => { const b = e.target.closest('[data-y]'); if (!b) return; allYear = +b.dataset.y; $$('#balYears .chip').forEach(c => c.classList.toggle('on', c === b)); drawAll(); });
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
      cells += `<td class="mbC ${v.paid ? 'paid' : 'due'}"${n > 1 ? ` colspan="${n}" style="--n:${n}"` : ''}><a href="${fileUrl('invoice', { id: v.id })}" target="_blank" rel="noopener" title="${esc(perLabel(v, en))} · ${v.paid ? (en ? 'paid' : 'платена') : (en ? 'unpaid' : 'неплатена')}">${num(v.amount)}</a></td>`;
    }
    tPaid += paid; tDue += due;
    return `<tr><th scope="row"><a href="#balance" data-org="${o.id}">${esc(o.name)}</a></th>${cells}<td class="mbT first mbTP${paid ? '' : ' zero'}">${money(paid)}</td><td class="mbT mbTD${due > 0 ? ' due' : ' zero'}">${money(due)}</td></tr>`;
  }).join('');
  $('#balAllTable').innerHTML = `<colgroup><col class="cN">${'<col class="cM">'.repeat(12)}<col class="cT"><col class="cT"></colgroup><thead><tr><th>${L('Сдружител', 'Member organisation')}</th>${MONTHS.map(m => `<th class="mbC" title="${en ? m[1] : m[0]}">${(en ? m[1] : m[0]).slice(0, 3)}</th>`).join('')}<th class="num mbT first">${L('Платени', 'Paid')}</th><th class="num mbT">${L('Дължими', 'Outstanding')}</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><th scope="row">${L(`Общо за ${allYear}`, `Total for ${allYear}`)}</th><td colspan="12"></td><td class="mbT first mbTP">${money(tPaid)}</td><td class="mbT mbTD${tDue > 0 ? ' due' : ''}">${money(tDue)}</td></tr></tfoot>`;
}
$('#balAllTable').addEventListener('click', e => { const a = e.target.closest('[data-org]'); if (!a) return; e.preventDefault(); $('#balOrg').innerHTML = orgOpts(a.dataset.org, ''); $('#balOrg').value = a.dataset.org; setBalMode('one'); });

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

/* language switch: redraw the parts built in JS */
document.addEventListener('rn:lang', () => {
  fillTypes(); if (!ME) return;
  fillProfile(); const v = location.hash.slice(1);
  if (v === 'invoices') renderInvGrid(); if (v === 'upload') fillUpload(); if (v === 'orgs') drawOrgs(); if (v === 'balance') { if (balMode === 'all') { if (ALL) drawAll(); } else if (BAL.length) loadBalance(); } if (v === 'tickets') loadTickets(); if (v === 'mail') loadMail();
});

/* start */
api('me').then(d => { if (d.years) YEARS = d.years; d.me ? enter(d.me) : showLogin(); }).catch(() => showLogin());
})();
