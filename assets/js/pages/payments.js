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
const whole = n => (Math.round(n * 100) / 100).toLocaleString(loc(), { maximumFractionDigits: 2 });   /* cells and totals: cents only when there are any */
const mon = (m, short) => { const s = MONTHS[m - 1][en() ? 1 : 0]; return short ? s.slice(0, 3) : s; };
const ymOf = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const dmy = d => d ? d.split('-').reverse().join('.') : '';
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const store = { get: k => { try { return sessionStorage.getItem('nrn.' + k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem('nrn.' + k, v); } catch (e) {} } };

let SUP = [], REC = {}, YEARS = [2026, 2027, 2028, 2029, 2030], year = null;

async function api(a, json) {
  const opt = { credentials: 'same-origin', headers: {} };
  if (json) { opt.method = 'POST'; opt.headers['X-NRN'] = '1'; opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(json); }
  let r, d;
  try { r = await fetch(`${API}?a=${a}`, opt); d = await r.json(); } catch (e) { throw { bg: 'Няма връзка със сървъра.', en: 'No connection to the server.' }; }
  if (!d.ok) throw d.error || { bg: 'Грешка.', en: 'Error.' };
  SUP = d.suppliers.slice().sort((x, y) => x.order - y.order); REC = d.records || {}; YEARS = d.years || YEARS;
  return d;
}
const flash = (el, err, ok) => { el.hidden = !(err || ok); el.className = err ? 'mbErr' : 'mbOk'; el.innerHTML = err ? L(err.bg, err.en) : ok ? L(...ok) : ''; };

/* ---------- status of one cell ---------- */
const active = (s, ym) => ym >= s.from && (!s.to || ym <= s.to);
const required = (s, m) => +s.period !== 3 || m % 3 === 0;          /* a quarterly supplier owes in Mar, Jun, Sep, Dec */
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
  draw();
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
      tds += `<td class="pyC"><button type="button" class="pyCell ${c.st}${c.expected ? ' exp' : ''}${c.cover ? ' cov' : ''}" data-s="${s.id}" data-m="${m}"${c.st === 'off' ? ' disabled' : ''} title="${esc(tip)}">${txt}</button></td>`;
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
  if (r && r.note) p.push(r.note);
  return p.join('\n');
}

/* ---------- the dialog of one cell ---------- */
let CUR = null;
function openCell(sid, m) {
  const s = SUP.find(x => x.id === sid); if (!s) return;
  CUR = { s, m }; flash($('#pyCellMsg'));
  renderCell(); $('#pyCellDlg').showModal();
}
function renderCell() {
  const { s, m } = CUR, ym = ymOf(year, m), r = REC[`${s.id}|${ym}`] || { amount: null, inv_no: '', inv_date: '', paid: false, paid_on: '', note: '' };
  const c = cell(s, year, m), stName = { paid: T('платено', 'paid'), open: T('има сума, не е платено, в срок', 'amount entered, not paid, on time'), due: T('просрочено', 'overdue'), none: T('няма запис', 'no record'), off: T('доставчикът не е активен', 'supplier not active') }[c.st];
  const others = r.paid ? MONTHS.map((_, i) => i + 1).filter(k => k !== m && !(REC[`${s.id}|${ymOf(year, k)}`] || {}).paid && (cell(s, year, k).st === 'due' || cell(s, year, k).st === 'open')) : [];
  const f = $('#pyCellForm');
  $('#pyCellTitle').innerHTML = `${esc(s.name)} <span>· ${mon(m)} ${year}</span>`;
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
  $('#pyCellHint').innerHTML = +s.period === 3 ? L('Тримесечно плащане: записът е в последния месец на тримесечието. Когато е платен, двата месеца преди него стават зелени.', 'Quarterly payment: the record sits in the last month of the quarter. Once it is paid, the two months before it turn green.') : '';
}
async function saveField(json) {
  const { s, m } = CUR; flash($('#pyCellMsg'));
  try { await api('record_save', { sup: s.id, ym: ymOf(year, m), ...json }); renderCell(); draw(); $('#pyCellSaved').classList.remove('on'); void $('#pyCellSaved').offsetWidth; $('#pyCellSaved').classList.add('on'); }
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
      return `<tr class="${on ? '' : 'off'}"><td><b>${esc(s.name)}</b>${s.note ? `<small>${esc(s.note)}</small>` : ''}</td><td>${esc(s.num) || '—'}</td><td>${+s.period === 3 ? L('тримесечно', 'quarterly') : L('месечно', 'monthly')}</td>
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
  $('#pyYears').addEventListener('click', e => { const b = e.target.closest('[data-y]'); if (!b) return; year = +b.dataset.y; store.set('pyYear', year); $$('#pyYears .chip').forEach(c => c.classList.toggle('on', c === b)); draw(); });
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
    const { s, m } = CUR, r = REC[`${s.id}|${ymOf(year, m)}`];
    try { await api('paid_many', { sup: s.id, yms: ks.map(k => ymOf(year, k)), paid_on: r.paid_on }); renderCell(); draw();
      flash($('#pyCellMsg'), null, [`Отбелязани като платени на ${dmy(r.paid_on)}: ${ks.map(k => MONTHS[k - 1][0].toLowerCase()).join(', ')}.`, `Marked as paid on ${dmy(r.paid_on)}: ${ks.map(k => MONTHS[k - 1][1]).join(', ')}.`]); }
    catch (x) { flash($('#pyCellMsg'), x); }
  });

  /* directory */
  $('#pySupBtn').addEventListener('click', () => { supList(); $('#pySupDlg').showModal(); });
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
      supList(); draw(); flash($('#pySupMsg'), null, [`„${esc(sf.sname.value.trim())}“ е запазен.`, `“${esc(sf.sname.value.trim())}” has been saved.`]);
    } catch (x) { flash($('#pySupMsg'), x); }
    btn.disabled = false;
  });
  document.addEventListener('rn:lang', () => {
    if ($('[data-v=payments].mbView')?.hidden !== false || !SUP.length) return;
    draw(); if ($('#pyCellDlg').open) renderCell(); if ($('#pySupDlg').open && sf.hidden) supList();
  });
}
})();
