/* NRN BG member area — "Плащания" (operators only): what the association owes its suppliers month by month and whether it is paid.
   Data: member/payments.php. Every change is saved at once, without a "Запази" button.
   Colours (computed, never stored): green = paid; grey = amount entered, not paid, month not over yet;
   red = not paid and the month is over (from the 1st of the next month) — also when a monthly supplier has no amount at all;
   empty = nothing entered. A quarterly supplier's record sits in the quarter's last month; when it is paid, the two months
   before it turn green too. */
(() => {
const { $, $$, L } = RN;
const API = 'member/payments.php';
const MONTHS = [['Януари', 'January'], ['Февруари', 'February'], ['Март', 'March'], ['Април', 'April'], ['Май', 'May'], ['Юни', 'June'],
  ['Юли', 'July'], ['Август', 'August'], ['Септември', 'September'], ['Октомври', 'October'], ['Ноември', 'November'], ['Декември', 'December']];
const YCOL = ['var(--am)', 'var(--g2)', 'var(--pk)', 'var(--gr)', 'var(--cy)'];   /* the same year colours as in "Баланс" */
const en = () => RN.lang === 'en';
const T = (bg, e) => en() ? e : bg;                     /* plain text (titles, attributes) */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loc = () => en() ? 'en-GB' : 'bg-BG';
const money = n => (Math.round(n * 100) / 100).toLocaleString(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const whole = n => { const v = Math.round(n * 100) / 100, d = v % 1 ? 2 : 0; return v.toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d }); };   /* cells and totals: cents only when there are any */
const mon = (m, short) => { const s = MONTHS[m - 1][en() ? 1 : 0]; return short ? s.slice(0, 3) : s; };
const ymOf = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const dmy = d => d ? d.split('-').reverse().join('.') : '';
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const store = { get: k => { try { return sessionStorage.getItem('nrn.' + k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem('nrn.' + k, v); } catch (e) {} } };

let SUP = [], REC = {}, YEARS = [2026, 2027, 2028, 2029, 2030], year = null;

async function api(a, json, form) {
  const opt = { credentials: 'same-origin', headers: {} };
  if (json || form) { opt.method = 'POST'; opt.headers['X-NRN'] = '1'; }
  if (json) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(json); } else if (form) opt.body = form;
  let r, d;
  try { r = await fetch(`${API}?a=${a}`, opt); d = await r.json(); } catch (e) { throw { bg: 'Няма връзка със сървъра.', en: 'No connection to the server.' }; }
  if (!d.ok) throw d.error || { bg: 'Грешка.', en: 'Error.' };
  if (d.suppliers) { SUP = d.suppliers.slice().sort((x, y) => x.order - y.order); REC = d.records || {}; YEARS = d.years || YEARS; }
  return d;
}
const fileUrl = f => `${API}?a=file&id=${encodeURIComponent(f.id)}`;
const files = r => (r && r.files) || [];
/* an invoice is expected (but missing) when the supplier bills with one and an amount is entered */
const missing = (s, r) => !!(s.invoice && r && r.amount != null && !files(r).length);
const CLIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.5 6.5v10a4.5 4.5 0 0 1-9 0V5a3 3 0 0 1 6 0v10.5a1.5 1.5 0 0 1-3 0V6.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const NODOC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M3 21 21 3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const flash = (el, err, ok) => { el.hidden = !(err || ok); el.className = err ? 'mbErr' : 'mbOk'; el.innerHTML = err ? L(err.bg, err.en) : ok ? L(...ok) : ''; };

/* ---------- status of one cell ---------- */
const active = (s, ym) => ym >= s.from && (!s.to || ym <= s.to);
const required = (s, m) => +s.period === 1 || (+s.period === 3 && m % 3 === 0);   /* quarterly: Mar, Jun, Sep, Dec; irregular (0): never */
const curYm = () => today().slice(0, 7);
function cell(s, y, m) {
  const ym = ymOf(y, m), r = REC[`${s.id}|${ym}`], over = ym < curYm();
  if (r && r.paid) return { st: 'paid', r, amt: r.amount, shown: r.amount };
  /* the first two months of a paid quarter */
  if (+s.period === 3 && m % 3 && !(r && r.amount != null)) {
    const q = REC[`${s.id}|${ymOf(y, m + 3 - m % 3)}`];
    if (q && q.paid) return { st: 'paid', r, cover: q, amt: null, shown: null };
  }
  if (r && r.amount != null) return { st: over ? 'due' : 'open', r, amt: r.amount, shown: r.amount };
  if (r && over) return { st: 'due', r, amt: null, shown: null };
  if (!active(s, ym)) return { st: 'off', r };
  if (over && required(s, m)) { const e = s.kind === 'fixed' ? +s.expected : null; return { st: 'due', r, amt: e, shown: e, expected: e != null }; }
  return { st: 'none', r };
}
/* a supplier shows in a year when it is active in some month of it, or has a record there (history stays) */
const visible = (s, y) => MONTHS.some((_, i) => active(s, ymOf(y, i + 1))) || Object.keys(REC).some(k => k.startsWith(`${s.id}|${y}-`));

/* ---------- view ---------- */
RN.payments = { show };
let wired = false;
async function show() {
  if (!wired) wire();
  try { await api('list'); } catch (x) { $('#pyTable').innerHTML = `<tbody><tr><td class="mbErr">${L(x.bg, x.en)}</td></tr></tbody>`; return; }
  if (!year) { const s = +store.get('pyYear'), c = new Date().getFullYear(); year = YEARS.includes(s) ? s : YEARS.includes(c) ? c : YEARS[0]; }
  $('#pyYears').innerHTML = YEARS.map((y, i) => `<button class="chip${y === year ? ' on' : ''}" type="button" data-y="${y}" style="--c:${YCOL[i % YCOL.length]}"><span class="sk">${y}</span></button>`).join('');
  setMode(mode);
}
let mode = ['month', 'sup', 'inv'].includes(store.get('pyMode')) ? store.get('pyMode') : 'month';
function setMode(m) {
  mode = m; store.set('pyMode', m);
  $$('#pyModes .chip').forEach(c => c.classList.toggle('on', c.dataset.mode === m));
  $('#pyMonth').hidden = m !== 'month'; $('#pySupView').hidden = m !== 'sup'; $('#pyInvView').hidden = m !== 'inv';
  $('#pyYears').hidden = m === 'inv';
  redraw();
}
function redraw() { ({ month: draw, sup: drawSup, inv: drawInv })[mode](); }

/* ---------- by supplier: one supplier, one year, a card per month ---------- */
function drawSup() {
  const sel = $('#pySupSel'), keep = sel.value || store.get('pySup') || '';
  sel.innerHTML = SUP.map(s => `<option value="${s.id}"${s.id === keep ? ' selected' : ''}>${esc(s.name)}${s.num ? ' · ' + esc(s.num) : ''}</option>`).join('');
  const s = SUP.find(x => x.id === sel.value); if (!s) { $('#pyCards').innerHTML = ''; $('#pySupSums').innerHTML = ''; return; }
  let acc = 0, paid = 0, h = '';
  for (let m = 1; m <= 12; m++) {
    const c = cell(s, year, m), r = c.r || {};
    if (c.shown != null) { acc += c.shown; if (c.st === 'paid') paid += c.shown; }
    const st = { paid: T('платено', 'paid'), open: T('в срок', 'on time'), due: T('просрочено', 'overdue'), none: T('няма запис', 'no record'), off: T('неактивен', 'not active') }[c.st];
    const amt = c.amt != null ? money(c.amt) + (c.expected ? `<small>${T('очаквана', 'expected')}</small>` : '') : c.cover ? `<small>${T('с тримесечието', 'with the quarter')}</small>` : '—';
    const lines = [];
    if (r.inv_no || r.inv_date) lines.push(`${T('Фактура', 'Invoice')} ${r.inv_no ? T('№ ', 'no. ') + esc(r.inv_no) : ''}${r.inv_date ? T(' от ', ' of ') + dmy(r.inv_date) : ''}`);
    if (c.st === 'paid') lines.push(`${T('Платена на', 'Paid on')} ${dmy((c.cover || r).paid_on)}`);
    if (r.note) lines.push(`<em>${esc(r.note)}</em>`);
    const fl = files(r).map(f => `<a href="${fileUrl(f)}" target="_blank" rel="noopener">${CLIP}${esc(f.name)}</a>`).join('');
    const miss = missing(s, r) ? `<span class="pyMissTag">${NODOC}${T('липсва фактура', 'invoice missing')}</span>` : '';
    h += `<article class="pyCard ${c.st}"${c.st === 'off' ? '' : ` data-m="${m}" tabindex="0"`}><header><b>${mon(m)}</b><span class="pyState ${c.st}">${st}</span></header>
      <div class="pyAmt">${amt}</div>${lines.map(l => `<p>${l}</p>`).join('')}${fl ? `<div class="pyFiles">${fl}</div>` : ''}${miss}</article>`;
  }
  $('#pySupSums').innerHTML = `<div class="mbSum"><span>${L('Начислени', 'Charged')}</span><b>${money(acc)}</b></div>
    <div class="mbSum ok"><span>${L('Платени', 'Paid')}</span><b>${money(paid)}</b></div>
    <div class="mbSum pyDue${acc - paid > .004 ? ' on' : ''}"><span>${L('Дължима сума', 'Amount due')}</span><b>${money(acc - paid)}</b></div>`;
  $('#pyCards').innerHTML = h;
}

/* ---------- invoices: every month with an invoice, a file or a missing invoice, filtered ---------- */
function drawInv() {
  const fy = $('#pyFY'), fs = $('#pyFS'), ky = fy.value, ks = fs.value;
  fy.innerHTML = `<option value="">${T('Всички години', 'All years')}</option>` + YEARS.map(y => `<option${String(y) === ky ? ' selected' : ''}>${y}</option>`).join('');
  fs.innerHTML = `<option value="">${T('Всички доставчици', 'All suppliers')}</option>` + SUP.map(s => `<option value="${s.id}"${s.id === ks ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
  $$('#pyFSt option').forEach(o => o.textContent = { '': T('Всички', 'All'), file: T('С файл', 'With a file'), miss: T('Липсва фактура', 'Invoice missing'), paid: T('Платени', 'Paid'), unpaid: T('Неплатени', 'Unpaid') }[o.value]);
  const st = $('#pyFSt').value, q = $('#pyFQ').value.trim().toLowerCase(), ord = Object.fromEntries(SUP.map((s, i) => [s.id, i]));
  const rows = Object.entries(REC).map(([k, r]) => { const [sid, ym] = k.split('|'); return { k, sid, ym, r, s: SUP.find(x => x.id === sid) }; })
    .filter(x => x.s && (files(x.r).length || x.r.inv_no || x.r.inv_date || missing(x.s, x.r)))
    .filter(x => (!ky || x.ym.startsWith(ky + '-')) && (!ks || x.sid === ks))
    .filter(x => !st || (st === 'file' ? files(x.r).length : st === 'miss' ? missing(x.s, x.r) : st === 'paid' ? x.r.paid : !x.r.paid))
    .filter(x => !q || [x.s.name, x.r.inv_no, x.r.note, ...files(x.r).map(f => f.name)].join(' ').toLowerCase().includes(q))
    .sort((a, b) => b.ym.localeCompare(a.ym) || ord[a.sid] - ord[b.sid]);
  let sum = 0; rows.forEach(x => sum += +x.r.amount || 0);
  $('#pyInvTable').innerHTML = `<thead><tr><th>${L('Доставчик', 'Supplier')}</th><th>${L('Месец', 'Month')}</th><th>${L('Фактура №', 'Invoice no.')}</th><th>${L('Дата', 'Date')}</th><th class="num">${L('Сума', 'Amount')}</th><th>${L('Платена на', 'Paid on')}</th><th>${L('Файлове', 'Files')}</th></tr></thead><tbody>` +
    (rows.map(x => `<tr data-k="${x.k}" class="${x.r.paid ? 'paid' : ''}"><td><b>${esc(x.s.name)}</b></td><td>${mon(+x.ym.slice(5))} ${x.ym.slice(0, 4)}</td><td>${esc(x.r.inv_no) || '—'}</td><td>${dmy(x.r.inv_date) || '—'}</td>
      <td class="num">${x.r.amount != null ? money(x.r.amount) : '—'}</td><td>${x.r.paid ? dmy(x.r.paid_on) : `<span class="pyNo">${T('неплатена', 'unpaid')}</span>`}</td>
      <td>${files(x.r).length ? `<div class="pyFiles">${files(x.r).map(f => `<a href="${fileUrl(f)}" target="_blank" rel="noopener">${CLIP}${esc(f.name)}</a>`).join('')}</div>` : missing(x.s, x.r) ? `<span class="pyMissTag">${NODOC}${T('липсва фактура', 'invoice missing')}</span>` : '—'}</td></tr>`).join('')
      || `<tr><td colspan="7" class="note">${L('Няма записи по тези условия.', 'No records match these filters.')}</td></tr>`) +
    `</tbody><tfoot><tr><th colspan="4">${L(`Записи: ${rows.length}`, `Records: ${rows.length}`)}</th><th class="num">${money(sum)}</th><th colspan="2"></th></tr></tfoot>`;
}

/* ---------- uploading files to the open month ---------- */
const OK_EXT = ['pdf', 'jpg', 'jpeg', 'png'];
async function upload(list) {
  if (!list.length || !CUR) return;
  const { s, m, y } = CUR, box = $('#pyFileMsg'); flash(box);
  for (const f of list) {
    if (!OK_EXT.includes(f.name.split('.').pop().toLowerCase())) return flash(box, { bg: `Разрешени са само PDF, JPG и PNG („${esc(f.name)}“).`, en: `Only PDF, JPG and PNG are allowed (“${esc(f.name)}”).` });
    if (f.size > 20 * 1048576) return flash(box, { bg: `Файлът „${esc(f.name)}“ е по-голям от 20 MB.`, en: `The file “${esc(f.name)}” is larger than 20 MB.` });
  }
  const pdf = list.find(f => /\.pdf$/i.test(f.name)), r0 = REC[`${s.id}|${ymOf(y, m)}`] || {};
  const read = pdf && (!r0.inv_no || !r0.inv_date) ? readInvoice(pdf) : Promise.resolve(null);
  const fd = new FormData(); fd.append('sup', s.id); fd.append('ym', ymOf(y, m)); list.forEach(f => fd.append('files[]', f));
  $('#pyDrop').classList.add('busy');
  try {
    await api('file_add', null, fd);
    const got = await read.catch(() => null), fill = {};
    if (got && got.no && !r0.inv_no) fill.inv_no = got.no;
    if (got && got.date && !r0.inv_date) fill.inv_date = got.date;
    if (Object.keys(fill).length) await api('record_save', { sup: s.id, ym: ymOf(y, m), ...fill });
    renderCell(); redraw();
    const what = [fill.inv_no && `${T('№', 'no.')} ${esc(fill.inv_no)}`, fill.inv_date && dmy(fill.inv_date)].filter(Boolean).join(', ');
    flash(box, null, what ? [`Файлът е прикачен. От PDF-а са попълнени: ${what} — проверете ги.`, `The file is attached. Filled in from the PDF: ${what} — please check them.`]
      : pdf && got === null && (!r0.inv_no || !r0.inv_date) ? ['Файлът е прикачен. В PDF-а няма разпознаваем текст — попълнете номера и датата ръчно.', 'The file is attached. The PDF has no readable text — enter the number and date by hand.']
      : ['Файлът е прикачен.', 'The file is attached.']);
  } catch (x) { flash(box, x); }
  $('#pyDrop').classList.remove('busy');
}
/* invoice number and date from the text of a (non-scanned) PDF, with pdf.js; null when it has no text */
async function readInvoice(file) {
  if (!window.pdfjsLib) return null;
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  let txt = '';
  for (let i = 1; i <= Math.min(2, doc.numPages); i++) txt += ' ' + (await (await doc.getPage(i)).getTextContent()).items.map(t => t.str).join(' ');
  doc.destroy(); txt = txt.replace(/\s+/g, ' ');
  if (!txt.trim()) return null;
  const no = (txt.match(/(?:фактура|invoice)\s*(?:№|No\.?|N[°º]|номер|number|#)?\s*[:\-]?\s*(\d{4,12})/i) || txt.match(/(?:№|No\.|Номер на фактура|Invoice number)\s*[:\-]?\s*(\d{4,12})/i) || [])[1] || '';
  const dm = txt.match(/(?:дата на издаване|дата на фактура|дата|date of issue|issue date|invoice date|date)\s*[:\-]?\s*(\d{1,2})[.\/\-](\d{1,2})[.\/\-](\d{4})/i) || txt.match(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/);
  const date = dm && +dm[2] >= 1 && +dm[2] <= 12 && +dm[1] >= 1 && +dm[1] <= 31 ? `${dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}` : '';
  return { no, date };
}
function draw() {
  const rows = SUP.filter(s => visible(s, year));
  const mTot = Array(13).fill(0), mPaid = Array(13).fill(0); let gTot = 0, gPaid = 0;
  const body = rows.map(s => {
    let tot = 0, any = false, tds = '';
    for (let m = 1; m <= 12; m++) {
      const c = cell(s, year, m);
      if (c.shown != null) { tot += c.shown; any = true; mTot[m] += c.shown; if (c.st === 'paid') mPaid[m] += c.shown; }
      const txt = c.st === 'off' ? '' : c.amt != null ? whole(c.amt) : c.st === 'paid' ? (c.cover ? '' : '✓') : c.st === 'due' ? '—' : '';
      const tip = cellTip(s, m, c);
      const ico = files(c.r).length ? `<i class="pyIco clip">${CLIP}</i>` : missing(s, c.r) ? `<i class="pyIco miss">${NODOC}</i>` : '';
      tds += `<td class="pyC"><button type="button" class="pyCell ${c.st}${c.expected ? ' exp' : ''}${c.cover ? ' cov' : ''}" data-s="${s.id}" data-m="${m}"${c.st === 'off' ? ' disabled' : ''} title="${esc(tip)}">${txt}${ico}</button></td>`;
    }
    gTot += tot;
    return `<tr><th scope="row"><span class="pyName">${esc(s.name)}</span>${s.num ? `<small>${esc(s.num)}</small>` : ''}</th>${tds}<td class="pyT">${any ? whole(tot) : '—'}</td></tr>`;
  }).join('');
  for (let m = 1; m <= 12; m++) gPaid += mPaid[m];
  const head = `<thead><tr><th>${L('Доставчик', 'Supplier')}</th>${MONTHS.map((_, i) => `<th title="${mon(i + 1)}">${mon(i + 1, true)}</th>`).join('')}<th class="pyT">${L('Общо', 'Total')}</th></tr></thead>`;
  const foot = `<tfoot><tr class="pyTot"><th scope="row">${L('Общо', 'Total')}</th>${mTot.slice(1).map(v => `<td>${v ? whole(v) : ''}</td>`).join('')}<td class="pyT">${whole(gTot)}</td></tr>
    <tr class="pyPaid"><th scope="row">${L('Платено', 'Paid')}</th>${mPaid.slice(1).map(v => `<td>${v ? whole(v) : ''}</td>`).join('')}<td class="pyT">${whole(gPaid)}</td></tr></tfoot>`;
  $('#pyTable').innerHTML = `<colgroup><col class="cN">${'<col class="cM">'.repeat(12)}<col class="cT"></colgroup>` + head +
    `<tbody>${body || `<tr><td colspan="14" class="note">${L('Няма доставчици за тази година. Добавете ги от „Доставчици“.', 'There are no suppliers for this year. Add them under “Suppliers”.')}</td></tr>`}</tbody>` + foot;
}
function cellTip(s, m, c) {
  const p = [`${s.name} · ${mon(m)} ${year}`];
  const r = c.r;
  if (r && r.inv_no) p.push(T('Фактура № ', 'Invoice no. ') + r.inv_no + (r.inv_date ? T(' от ', ' of ') + dmy(r.inv_date) : ''));
  if (c.cover) p.push(T(`Платено с тримесечието (${dmy(c.cover.paid_on)})`, `Paid with the quarter (${dmy(c.cover.paid_on)})`));
  else if (c.st === 'paid') p.push(T('Платена', 'Paid') + (r.paid_on ? T(' на ', ' on ') + dmy(r.paid_on) : ''));
  else if (c.st === 'due') p.push(c.expected ? T('Просрочено · очаквана сума ', 'Overdue · expected amount ') + money(c.amt) : T('Просрочено', 'Overdue'));
  else if (c.st === 'open') p.push(T('Неплатена, в срок', 'Not paid yet, on time'));
  if (files(r).length) p.push(T('Файлове: ', 'Files: ') + files(r).map(f => f.name).join(', '));
  else if (missing(s, r)) p.push(T('Липсва фактура', 'Invoice missing'));
  if (r && r.note) p.push(r.note);
  return p.join('\n');
}

/* ---------- the dialog of one cell ---------- */
let CUR = null;
function openCell(sid, m, y = year) {
  const s = SUP.find(x => x.id === sid); if (!s) return;
  CUR = { s, m, y }; flash($('#pyCellMsg')); $('#pyFileMsg').hidden = true;
  renderCell(); $('#pyCellDlg').showModal();
}
function renderCell() {
  const { s, m, y } = CUR, ym = ymOf(y, m), r = REC[`${s.id}|${ym}`] || { amount: null, inv_no: '', inv_date: '', paid: false, paid_on: '', note: '', files: [] };
  const c = cell(s, y, m), stName = { paid: T('платено', 'paid'), open: T('има сума, не е платено, в срок', 'amount entered, not paid, on time'), due: T('просрочено', 'overdue'), none: T('няма запис', 'no record'), off: T('доставчикът не е активен', 'supplier not active') }[c.st];
  const others = r.paid ? MONTHS.map((_, i) => i + 1).filter(k => k !== m && !(REC[`${s.id}|${ymOf(y, k)}`] || {}).paid && (cell(s, y, k).st === 'due' || cell(s, y, k).st === 'open')) : [];
  const f = $('#pyCellForm');
  $('#pyCellTitle').innerHTML = `${esc(s.name)} <span>· ${mon(m)} ${y}</span>`;
  $('#pyCellState').className = 'pyState ' + c.st; $('#pyCellState').textContent = stName + (c.cover ? T(' (с тримесечието)', ' (with the quarter)') : '');
  f.amount.value = r.amount == null ? '' : String(r.amount).replace('.', en() ? '.' : ',');
  f.amount.placeholder = s.kind === 'fixed' && s.expected != null ? T('очаквано ', 'expected ') + money(+s.expected) : '';
  $('#pyUseExp').hidden = !(s.kind === 'fixed' && s.expected != null && r.amount == null);
  $('#pyUseExp').textContent = T('Попълни ', 'Use ') + money(+s.expected || 0);
  f.inv_no.value = r.inv_no || ''; f.inv_date.value = r.inv_date || '';
  $('#pyInvRow').hidden = !s.invoice && !r.inv_no && !r.inv_date;
  f.paid.checked = !!r.paid; f.paid_on.value = r.paid_on || ''; f.paid_on.disabled = !r.paid;
  f.note.value = r.note || '';
  $('#pyMany').hidden = !others.length;
  $('#pyManyList').innerHTML = others.map(k => `<label class="mbCheck"><input type="checkbox" value="${k}"><span></span>${mon(k)}</label>`).join('');
  $('#pyFileList').innerHTML = files(r).map(fl => `<li><a href="${fileUrl(fl)}" target="_blank" rel="noopener">${CLIP}${esc(fl.name)}</a> <small>${fl.size < 1048576 ? Math.max(1, Math.round(fl.size / 1024)) + ' KB' : (fl.size / 1048576).toFixed(1) + ' MB'}</small><button class="mbX" type="button" data-fdel="${fl.id}" title="${T('Премахни файла', 'Remove the file')}">✕</button></li>`).join('');
  $('#pyFileMiss').hidden = !missing(s, r);
  $('#pyCellHint').innerHTML = +s.period === 3 ? L('Тримесечно плащане: записът е в последния месец на тримесечието. Когато е платен, двата месеца преди него стават зелени.', 'Quarterly payment: the record sits in the last month of the quarter. Once it is paid, the two months before it turn green.') : '';
}
async function saveField(json) {
  const { s, m, y } = CUR; flash($('#pyCellMsg'));
  try { await api('record_save', { sup: s.id, ym: ymOf(y, m), ...json }); renderCell(); redraw(); $('#pyCellSaved').classList.remove('on'); void $('#pyCellSaved').offsetWidth; $('#pyCellSaved').classList.add('on'); }
  catch (x) { flash($('#pyCellMsg'), x); renderCell(); }
}

/* ---------- suppliers ---------- */
function monthOpts(sel, empty) {
  let h = empty ? `<option value="">${T('— няма —', '— none —')}</option>` : '';
  YEARS.forEach(y => MONTHS.forEach((_, i) => { const v = ymOf(y, i + 1); h += `<option value="${v}"${v === sel ? ' selected' : ''}>${mon(i + 1)} ${y}</option>`; }));
  return h;
}
function supList() {
  $('#pySupForm').hidden = true; $('#pySupListBox').hidden = false; flash($('#pySupMsg'));
  const now = curYm();
  $('#pySupList').innerHTML = `<thead><tr><th>${L('Наименование', 'Name')}</th><th>${L('Номер', 'Number')}</th><th>${L('Периодичност', 'Frequency')}</th><th>${L('Сума', 'Amount')}</th><th>${L('Срок', 'Due')}</th><th>${L('Фактура', 'Invoice')}</th><th>${L('Активен', 'Active')}</th><th></th></tr></thead><tbody>` +
    SUP.map(s => { const on = active(s, now) || s.from > now;
      return `<tr class="${on ? '' : 'off'}"><td><b>${esc(s.name)}</b>${s.note ? `<small>${esc(s.note)}</small>` : ''}</td><td>${esc(s.num) || '—'}</td><td>${+s.period === 3 ? L('тримесечно', 'quarterly') : +s.period === 0 ? L('нерегулярно', 'irregular') : L('месечно', 'monthly')}</td>
        <td>${s.kind === 'fixed' ? money(+s.expected) : L('променлива', 'variable')}</td><td>${s.due_day ? s.due_day + L('-о число', '') : '—'}</td><td>${s.invoice ? L('с фактура', 'with invoice') : L('без фактура', 'no invoice')}</td>
        <td>${mon(+s.from.slice(5))} ${s.from.slice(0, 4)}${s.to ? ` – ${mon(+s.to.slice(5))} ${s.to.slice(0, 4)}` : L(' →', ' →')}</td><td><button class="btn sm" type="button" data-edit="${s.id}">${L('Редактирай', 'Edit')}</button></td></tr>`; }).join('') + '</tbody>';
}
function supEdit(s) {
  const f = $('#pySupForm'); flash($('#pySupMsg'));
  $('#pySupListBox').hidden = true; f.hidden = false;
  s = s || { id: '', name: '', num: '', period: 1, kind: 'var', expected: '', due_day: '', invoice: true, note: '', from: ymOf(year, 1), to: '' };
  f.id.value = s.id; f.sname.value = s.name; f.num.value = s.num || ''; f.period.value = String(s.period); f.kind.value = s.kind;
  f.expected.value = s.expected == null ? '' : String(s.expected).replace('.', en() ? '.' : ',');
  f.due_day.value = s.due_day || ''; f.invoice.checked = !!s.invoice; f.note.value = s.note || '';
  f.from.innerHTML = monthOpts(s.from); f.to.innerHTML = monthOpts(s.to || '', true);
  $('#pySupFormTitle').textContent = s.id ? s.name : T('Нов доставчик', 'New supplier');
  $('#pyExpRow').hidden = f.kind.value !== 'fixed';
  f.sname.focus();
}

function wire() {
  wired = true;
  $('#pyYears').addEventListener('click', e => { const b = e.target.closest('[data-y]'); if (!b) return; year = +b.dataset.y; store.set('pyYear', year); $$('#pyYears .chip').forEach(c => c.classList.toggle('on', c === b)); redraw(); });
  $('#pyModes').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); });
  $('#pySupSel').addEventListener('change', () => { store.set('pySup', $('#pySupSel').value); drawSup(); });
  $('#pyCards').addEventListener('click', e => { if (e.target.closest('a')) return; const c = e.target.closest('[data-m]'); if (c) openCell($('#pySupSel').value, +c.dataset.m); });
  $('#pyCards').addEventListener('keydown', e => { const c = e.target.closest('[data-m]'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openCell($('#pySupSel').value, +c.dataset.m); } });
  ['pyFY', 'pyFS', 'pyFSt'].forEach(id => $('#' + id).addEventListener('change', drawInv));
  $('#pyFQ').addEventListener('input', drawInv);
  $('#pyInvTable').addEventListener('click', e => { if (e.target.closest('a')) return; const tr = e.target.closest('[data-k]'); if (!tr) return; const [sid, ym] = tr.dataset.k.split('|'); openCell(sid, +ym.slice(5), +ym.slice(0, 4)); });
  /* files of a month: choose or drop them */
  $('#pyFileIn').addEventListener('change', e => { upload([...e.target.files]); e.target.value = ''; });
  const dz = $('#pyDrop');
  ['dragenter', 'dragover'].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.add('on'); }));
  ['dragleave', 'drop'].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.remove('on'); }));
  dz.addEventListener('drop', e => upload([...e.dataTransfer.files]));
  $('#pyFileList').addEventListener('click', async e => {
    const b = e.target.closest('[data-fdel]'); if (!b) return;
    const { s, m, y } = CUR, fl = files(REC[`${s.id}|${ymOf(y, m)}`]).find(x => x.id === b.dataset.fdel); if (!fl) return;
    if (!confirm(en() ? `Remove “${fl.name}”? The file will be deleted.` : `Да премахна ли „${fl.name}“? Файлът ще бъде изтрит.`)) return;
    try { await api('file_del', { sup: s.id, ym: ymOf(y, m), fid: fl.id }); renderCell(); redraw(); } catch (x) { flash($('#pyCellMsg'), x); }
  });
  $('#pyTable').addEventListener('click', e => { const b = e.target.closest('.pyCell'); if (b && !b.disabled) openCell(b.dataset.s, +b.dataset.m); });
  const cf = $('#pyCellForm');
  $('#pyCellDlg').addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === $('#pyCellDlg')) $('#pyCellDlg').close(); });
  cf.addEventListener('submit', e => e.preventDefault());
  cf.amount.addEventListener('change', () => saveField({ amount: cf.amount.value }));
  $('#pyUseExp').addEventListener('click', () => saveField({ amount: String(CUR.s.expected) }));
  cf.inv_no.addEventListener('change', () => saveField({ inv_no: cf.inv_no.value }));
  cf.inv_date.addEventListener('change', () => saveField({ inv_date: cf.inv_date.value }));
  cf.paid.addEventListener('change', () => saveField(cf.paid.checked ? { paid: true, paid_on: cf.paid_on.value || today() } : { paid: false }));
  cf.paid_on.addEventListener('change', () => saveField({ paid_on: cf.paid_on.value || today() }));
  cf.note.addEventListener('change', () => saveField({ note: cf.note.value }));
  $('#pyManyBtn').addEventListener('click', async () => {
    const ks = $$('#pyManyList input:checked').map(i => +i.value); if (!ks.length) return;
    const { s, m, y } = CUR, r = REC[`${s.id}|${ymOf(y, m)}`];
    try { await api('paid_many', { sup: s.id, yms: ks.map(k => ymOf(y, k)), paid_on: r.paid_on }); renderCell(); redraw();
      flash($('#pyCellMsg'), null, [`Отбелязани като платени на ${dmy(r.paid_on)}: ${ks.map(k => MONTHS[k - 1][0].toLowerCase()).join(', ')}.`, `Marked as paid on ${dmy(r.paid_on)}: ${ks.map(k => MONTHS[k - 1][1]).join(', ')}.`]); }
    catch (x) { flash($('#pyCellMsg'), x); }
  });

  /* directory */
  $('#pySupBtn').addEventListener('click', () => { supList(); $('#pySupDlg').showModal(); });
  /* import: a JSON file prepared from a bank statement; first the counts, then (after OK) the real import */
  $('#pyImpBtn').addEventListener('click', () => $('#pyImpIn').click());
  $('#pyImpIn').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    const box = $('#pyImpMsg'); flash(box);
    let data; try { data = JSON.parse(await file.text()); } catch (x) { return flash(box, { bg: `„${esc(file.name)}“ не е файл за внос (очаква се .json).`, en: `“${esc(file.name)}” is not an import file (a .json is expected).` }); }
    try {
      const p = (await api('import', { data, preview: true })).preview;
      const q = en() ? `Import “${file.name}”?\n\nNew suppliers: ${p.sup_new}\nSuppliers updated: ${p.sup_upd}\nNew months: ${p.rec_new}\nMonths overwritten: ${p.rec_upd}\n\nAttached files are kept.`
        : `Да внеса ли „${file.name}“?\n\nНови доставчици: ${p.sup_new}\nПроменени доставчици: ${p.sup_upd}\nНови месеци: ${p.rec_new}\nПрезаписани месеци: ${p.rec_upd}\n\nПрикачените файлове се запазват.`;
      if (!confirm(q)) return;
      const d = (await api('import', { data })).done; redraw();
      flash(box, null, [`Внесени месеци: ${d.rec_new + d.rec_upd}; нови доставчици: ${d.sup_new}.`, `Months imported: ${d.rec_new + d.rec_upd}; new suppliers: ${d.sup_new}.`]);
    } catch (x) { flash(box, x); }
  });
  $('#pySupDlg').addEventListener('click', e => {
    if (e.target.closest('[data-close]') || e.target === $('#pySupDlg')) { $('#pySupDlg').close(); return; }
    const ed = e.target.closest('[data-edit]'); if (ed) supEdit(SUP.find(s => s.id === ed.dataset.edit));
    if (e.target.closest('#pySupAdd')) supEdit(null);
    if (e.target.closest('#pySupBack')) supList();
  });
  const sf = $('#pySupForm');
  sf.kind.addEventListener('change', () => { $('#pyExpRow').hidden = sf.kind.value !== 'fixed'; });
  sf.addEventListener('submit', async e => {
    e.preventDefault(); const btn = sf.querySelector('[type=submit]'); btn.disabled = true;
    try {
      await api('supplier_save', { id: sf.id.value, name: sf.sname.value, num: sf.num.value, period: +sf.period.value, kind: sf.kind.value, expected: sf.expected.value,
        due_day: sf.due_day.value, invoice: sf.invoice.checked, note: sf.note.value, from: sf.from.value, to: sf.to.value });
      supList(); redraw(); flash($('#pySupMsg'), null, [`„${esc(sf.sname.value.trim())}“ е запазен.`, `“${esc(sf.sname.value.trim())}” has been saved.`]);
    } catch (x) { flash($('#pySupMsg'), x); }
    btn.disabled = false;
  });
  document.addEventListener('rn:lang', () => {
    if ($('[data-v=payments].mbView')?.hidden !== false || !SUP.length) return;
    redraw(); if ($('#pyCellDlg').open) renderCell(); if ($('#pySupDlg').open && sf.hidden) supList();
  });
}
})();
