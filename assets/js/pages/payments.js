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

/* ---------- groups: bank transfers, card payments, staff & taxes ----------
   A supplier's group is saved in "grp"; while it is empty the group is guessed from the name and the notes. */
const GROUPS = [
  { id: 'bank', name: ['Банкови плащания', 'Bank payments'], short: ['по банка', 'bank'], opt: ['Банково', 'Bank'] },
  { id: 'card', name: ['Плащания с карта', 'Card payments'], short: ['с карта', 'card'], opt: ['С карта', 'Card'] },
  { id: 'staff', name: ['Заплати, осигуровки и данъци (НАП), граждански договори', 'Salaries, social security and taxes (NRA), civil contracts'], short: ['заплати и НАП', 'salaries & NRA'], opt: ['Заплати / НАП / ГД', 'Salaries / NRA / contracts'] }];
const STAFF_RE = /^(заплат|осигуров|данъ|нап([^а-я]|$)|гд([^а-я]|$)|граждански)|граждански договор|\(нап\)/i;
const CARD_RE = /(^|[^а-я])(с|чрез|по)\s+([^\s]+\s+)?карта([^а-я]|$)|^карта$|картов[оаи]\s+плащан|(^|[^a-z])(visa|mastercard|by card)([^a-z]|$)/i;
function groupOf(s) {
  if (GROUPS.some(g => g.id === s.grp)) return s.grp;
  if (STAFF_RE.test(s.name) || STAFF_RE.test(s.note || '')) return 'staff';
  if ([s.name, s.num, s.note].some(t => CARD_RE.test(t || ''))) return 'card';
  const rs = Object.keys(REC).filter(k => k.startsWith(s.id + '|')).map(k => REC[k]);
  return rs.length && rs.every(r => CARD_RE.test(r.note || '')) ? 'card' : 'bank';
}
const grpIx = s => GROUPS.findIndex(g => g.id === groupOf(s));

let SUP = [], REC = {}, YEARS = [2026, 2027, 2028, 2029, 2030], year = null;

async function api(a, json, form) {
  const opt = { credentials: 'same-origin', headers: {} };
  if (json || form) { opt.method = 'POST'; opt.headers['X-NRN'] = '1'; }
  if (json) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(json); } else if (form) opt.body = form;
  let r, d;
  try { r = await fetch(`${API}?a=${a}`, opt); d = await r.json(); } catch (e) { throw { bg: 'Няма връзка със сървъра.', en: 'No connection to the server.' }; }
  if (!d.ok) throw d.error || { bg: 'Грешка.', en: 'Error.' };
  if (d.suppliers) { REC = d.records || {}; SUP = d.suppliers.slice().sort((x, y) => grpIx(x) - grpIx(y) || x.order - y.order); YEARS = d.years || YEARS; }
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
/* ---------- "Експорт за счетоводството": one ZIP for a year or part of it, built in the browser ----------
   Plashtania_<from>_<to>/  Plashtania_<from>_<to>.xlsx (all records + a sheet of invoices still missing)
                            <Supplier>/<Supplier>_<YYYY-MM>_<Month>_<invoice no>[_2].<ext>   (Latin names)
   Copies of the files of a paid month get a red stamp "Платена на: <date>"; the stored originals are not touched. */
const LIBS = { JSZip: 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js', PDFLib: 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js' };
const need = g => window[g] ? Promise.resolve() : new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = LIBS[g]; s.onload = ok; s.onerror = () => no({ bg: 'Не можах да заредя нужната библиотека – проверете връзката.', en: 'Could not load a required library – check the connection.' });
  document.head.appendChild(s);
});
const LAT = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u',
  ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht', ъ: 'a', ь: 'y', ю: 'yu', я: 'ya' };
const latin = s => String(s || '').replace(/[а-яА-Я]/g, c => { const l = LAT[c.toLowerCase()] || ''; return c === c.toLowerCase() ? l : l.charAt(0).toUpperCase() + l.slice(1); });
const slug = (s, max = 60) => latin(s).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max) || 'x';
const MONTH_LAT = ['Yanuari', 'Fevruari', 'Mart', 'April', 'May', 'Yuni', 'Yuli', 'Avgust', 'Septemvri', 'Oktomvri', 'Noemvri', 'Dekemvri'];

/* a minimal .xlsx (inline strings, 4 styles: plain, header, money, bold money) */
const xml = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
function xlsx(zip, sheets) {
  const put = (n, d) => zip.file(n, d, { createFolders: false });   /* no folder entries inside an .xlsx */
  const fr = sh => sh.rows.length - (sh.total ? 1 : 0);   /* the filter leaves out a total row */
  const col = i => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26);
  const sheet = sh => {
    const rows = sh.rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((c, ci) => {
      if (c == null || c === '') return '';
      const o = typeof c === 'object' ? c : { v: c }, ref = col(ci) + (ri + 1), st = o.s ? ` s="${o.s}"` : '';
      return typeof o.v === 'number' ? `<c r="${ref}"${st}><v>${o.v}</v></c>` : `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${xml(o.v)}</t></is></c>`;
    }).join('') + '</row>').join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${sh.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData>${fr(sh) > 1 ? `<autoFilter ref="A1:${col(sh.cols.length - 1)}${fr(sh)}"/>` : ''}</worksheet>`;
  };
  put('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  put('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  put('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${sheets.some(s => fr(s) > 1) ? `<definedNames>${sheets.map((s, i) => fr(s) > 1 ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xml(s.name)}'!$A$1:$${col(s.cols.length - 1)}$${fr(s)}</definedName>` : '').join('')}</definedNames>` : ''}</workbook>`);
  put('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  put('xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDEBF7"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
  sheets.forEach((s, i) => put(`xl/worksheets/sheet${i + 1}.xml`, sheet(s)));
}

/* shared with the statistics: RN.xlsxBlob([{name, cols, rows, total?}]) -> Promise of an .xlsx Blob */
RN.xlsxBlob = async sheets => { await need('JSZip'); const z = new JSZip(); xlsx(z, sheets);
  return z.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); };

/* the red "Платена на" stamp as a PNG, already tilted */
function stampPng(date) {
  const W = 760, H = 230, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.translate(W / 2, H / 2); g.rotate(-6 * Math.PI / 180);
  const w = 660, h = 150; g.strokeStyle = 'rgba(200,20,30,.9)'; g.fillStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 9;
  g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, 22); g.fill(); g.stroke();
  g.lineWidth = 3; g.beginPath(); g.roundRect(-w / 2 + 12, -h / 2 + 12, w - 24, h - 24, 14); g.stroke();
  g.fillStyle = 'rgba(200,20,30,.95)'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 50px Arial, "Segoe UI", sans-serif'; g.fillText('ПЛАТЕНА НА: ' + dmy(date), 0, 2);
  return c;
}
const canvasBlob = (c, type, q) => new Promise(ok => c.toBlob(ok, type, q));
async function stampPdf(bytes, date, png) {
  const { PDFDocument } = PDFLib, doc = await PDFDocument.load(bytes, { ignoreEncryption: true }), img = await doc.embedPng(png);
  const page = doc.getPage(0), box = page.getCropBox(), w = Math.min(230, box.width * .42), h = w * 230 / 760, rot = (page.getRotation().angle % 360 + 360) % 360;
  /* top right of the page as it is shown, also on pages saved rotated */
  const pos = { 0: [box.x + box.width - w - 18, box.y + box.height - h - 18], 90: [box.x + h + 18, box.y + box.height - w - 18],
    180: [box.x + w + 18, box.y + h + 18], 270: [box.x + box.width - h - 18, box.y + w + 18] }[rot] || [box.x + box.width - w - 18, box.y + box.height - h - 18];
  page.drawImage(img, { x: pos[0], y: pos[1], width: w, height: h, rotate: PDFLib.degrees(rot) });
  return doc.save();
}
async function stampImage(blob, date, type) {
  const url = URL.createObjectURL(blob);
  try {
    const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0);
    const st = stampPng(date), w = Math.max(160, c.width * .34), h = w * st.height / st.width, m = c.width * .025;
    g.drawImage(st, c.width - w - m, m, w, h);
    return await canvasBlob(c, type, .92);
  } finally { URL.revokeObjectURL(url); }
}

function expOpen() {
  const f = $('#pyExpForm'), opt = m => MONTHS.map((n, i) => `<option value="${i + 1}"${i + 1 === m ? ' selected' : ''}>${T(n[0], n[1])}</option>`).join('');
  $('#pyExpYear').textContent = year;
  f.preset.value = 'y'; f.mfrom.innerHTML = opt(1); f.mto.innerHTML = opt(12); f.stamp.checked = true;
  flash($('#pyExpMsg')); $('#pyExpGo').disabled = false; $('#pyExpDlg').showModal();
}
function expPreset() {
  const f = $('#pyExpForm'), p = f.preset.value;
  if (p === 'y') { f.mfrom.value = 1; f.mto.value = 12; } else if (p[0] === 'q') { const q = +p[1]; f.mfrom.value = q * 3 - 2; f.mto.value = q * 3; }
}
async function expRun() {
  const f = $('#pyExpForm'), box = $('#pyExpMsg'), btn = $('#pyExpGo');
  let m1 = +f.mfrom.value, m2 = +f.mto.value; if (m1 > m2) [m1, m2] = [m2, m1];
  const y1 = ymOf(year, m1), y2 = ymOf(year, m2), stamp = f.stamp.checked, base = `Plashtania_${y1}_${y2}`;
  const say = (bg, e) => flash(box, null, [bg, e]);
  btn.disabled = true;
  try {
    say('Зареждам…', 'Loading…');
    await need('JSZip'); if (stamp) await need('PDFLib');
    await api('list');                                     /* the latest data, also what the other operator entered */
    const rows = [];
    SUP.forEach(s => { for (let m = m1; m <= m2; m++) { const ym = ymOf(year, m), r = REC[`${s.id}|${ym}`]; if (r) rows.push({ s, m, ym, r }); } });
    const nFiles = rows.reduce((n, x) => n + (x.r.files || []).length, 0);
    const zip = new JSZip(), top = zip.folder(base), used = new Set(), problems = [];
    let done = 0, added = 0;
    for (const x of rows) {
      x.names = [];
      const files = x.r.files || [];
      for (let i = 0; i < files.length; i++) {
        const fl = files[i], ext = fl.ext === 'jpeg' ? 'jpg' : fl.ext, dir = slug(x.s.name, 40);
        let name = `${dir}_${x.ym}_${MONTH_LAT[x.m - 1]}${x.r.inv_no ? '_' + slug(x.r.inv_no, 40) : ''}`, n = 1, full;
        do { full = `${dir}/${name}${n > 1 ? '_' + n : ''}.${ext}`; n++; } while (used.has(full.toLowerCase()));
        used.add(full.toLowerCase());
        say(`Подготвям файл ${done + 1} от ${nFiles}…`, `Preparing file ${done + 1} of ${nFiles}…`);
        const res = await fetch(fileUrl(fl), { credentials: 'same-origin' });
        if (!res.ok) { problems.push([x, fl.name, T('файлът не може да бъде изтеглен от сървъра', 'the file could not be downloaded from the server')]); done++; continue; }
        let data = await res.blob();
        if (stamp && x.r.paid && x.r.paid_on) {
          try { data = ext === 'pdf' ? await stampPdf(await data.arrayBuffer(), x.r.paid_on, await (await canvasBlob(stampPng(x.r.paid_on), 'image/png')).arrayBuffer()) : await stampImage(data, x.r.paid_on, ext === 'png' ? 'image/png' : 'image/jpeg'); }
          catch (e) { problems.push([x, fl.name, T('печатът не можа да се постави – в архива е оригиналът', 'the stamp could not be added – the archive has the original')]); }
        }
        top.file(full, data); x.names.push(full.split('/')[1]); done++; added++;
      }
    }
    say('Създавам таблицата…', 'Building the table…');
    const H = (...a) => a.map(v => ({ v, s: 1 }));
    const yes = T('да', 'yes'), no = T('не', 'no'), monthTxt = x => `${x.ym} ${T(MONTHS[x.m - 1][0], MONTHS[x.m - 1][1])}`;
    const main = [H(T('Доставчик', 'Supplier'), T('Клиентски №', 'Customer no.'), T('Месец', 'Month'), T('№ на фактура', 'Invoice no.'), T('Дата на фактура', 'Invoice date'),
      T('Сума, €', 'Amount, €'), T('Платена', 'Paid'), T('Дата на плащане', 'Payment date'), T('Бележка', 'Note'), T('Файлове в архива', 'Files in the archive'))];
    let sum = 0;
    rows.forEach(x => {
      const a = x.r.amount; if (a != null) sum += +a;
      main.push([x.s.name, x.s.num || '', monthTxt(x), x.r.inv_no || '', dmy(x.r.inv_date), a == null ? '' : { v: +a, s: 2 }, x.r.paid ? yes : no, dmy(x.r.paid_on), x.r.note || '', x.names.join(', ')]);
    });
    main.push([{ v: T('Общо', 'Total'), s: 1 }, '', '', '', '', { v: Math.round(sum * 100) / 100, s: 3 }]);
    const miss = rows.filter(x => x.s.invoice && x.r.amount != null && !(x.r.files || []).length);
    const missRows = [H(T('Доставчик', 'Supplier'), T('Месец', 'Month'), T('№ на фактура', 'Invoice no.'), T('Дата на фактура', 'Invoice date'), T('Сума, €', 'Amount, €'), T('Дата на плащане', 'Payment date'), T('Бележка', 'Note'))]
      .concat(miss.map(x => [x.s.name, monthTxt(x), x.r.inv_no || '', dmy(x.r.inv_date), { v: +x.r.amount, s: 2 }, dmy(x.r.paid_on), x.r.note || '']));
    const sheets = [{ name: T('Плащания', 'Payments'), total: true, cols: [30, 14, 18, 22, 14, 13, 9, 15, 60, 50], rows: main },
      { name: T('Липсващи фактури', 'Missing invoices'), cols: [30, 18, 22, 14, 13, 15, 60], rows: missRows }];
    if (problems.length) sheets.push({ name: T('Проблеми', 'Problems'), cols: [30, 18, 40, 60],
      rows: [H(T('Доставчик', 'Supplier'), T('Месец', 'Month'), T('Файл', 'File'), T('Проблем', 'Problem'))].concat(problems.map(([x, n, p]) => [x.s.name, monthTxt(x), n, p])) });
    const book = new JSZip(); xlsx(book, sheets);
    top.file(`${base}.xlsx`, await book.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    say('Компресирам…', 'Compressing…');
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${base}.zip`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    const mb = blob.size / 1048576, size = mb < 1 ? `${Math.max(1, Math.round(blob.size / 1024))} KB` : `${mb.toFixed(1).replace('.', en() ? '.' : ',')} MB`;
    say(`Готово: ${base}.zip (${size}) – ${rows.length} записа, ${added} файла, ${miss.length} без фактура${problems.length ? `, ${problems.length} с проблем (вижте листа „Проблеми“)` : ''}.`,
      `Done: ${base}.zip (${size}) – ${rows.length} records, ${added} files, ${miss.length} without an invoice${problems.length ? `, ${problems.length} with a problem (see the “Problems” sheet)` : ''}.`);
    redraw();
  } catch (e) { flash(box, e && e.bg ? e : { bg: 'Експортът не успя: ' + esc(e && e.message || e), en: 'The export failed: ' + esc(e && e.message || e) }); }
  btn.disabled = false;
}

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
  /* index 0 = the whole year, 1–12 = the months; the grand total is the sum of the group totals */
  const zero = () => ({ tot: Array(13).fill(0), paid: Array(13).fill(0) });
  const r2 = v => Math.round(v * 100) / 100, sums = GROUPS.map(zero);
  const line = (s, G) => {
    let tot = 0, any = false, tds = '';
    for (let m = 1; m <= 12; m++) {
      const c = cell(s, year, m);
      if (c.shown != null) { tot += c.shown; any = true; [m, 0].forEach(i => { G.tot[i] = r2(G.tot[i] + c.shown); if (c.st === 'paid') G.paid[i] = r2(G.paid[i] + c.shown); }); }
      const txt = c.st === 'off' ? '' : c.amt != null ? whole(c.amt) : c.st === 'paid' ? (c.cover ? '' : '✓') : c.st === 'due' ? '—' : '';
      const tip = cellTip(s, m, c);
      const ico = files(c.r).length ? `<i class="pyIco clip">${CLIP}</i>` : missing(s, c.r) ? `<i class="pyIco miss">${NODOC}</i>` : '';
      tds += `<td class="pyC"><button type="button" class="pyCell ${c.st}${c.expected ? ' exp' : ''}${c.cover ? ' cov' : ''}" data-s="${s.id}" data-m="${m}"${c.st === 'off' ? ' disabled' : ''} title="${esc(tip)}">${txt}${ico}</button></td>`;
    }
    return `<tr><th scope="row"><span class="pyName">${esc(s.name)}</span>${s.num ? `<small>${esc(s.num)}</small>` : ''}</th>${tds}<td class="pyT">${any ? whole(tot) : '—'}</td></tr>`;
  };
  const sumRow = (cls, label, a, attr = '') => `<tr class="${cls}"${attr}><th scope="row">${label}</th>${a.slice(1).map(v => `<td>${v ? whole(v) : ''}</td>`).join('')}<td class="pyT">${whole(a[0])}</td></tr>`;
  const body = GROUPS.map((g, i) => {
    const list = rows.filter(s => groupOf(s) === g.id); if (!list.length) return '';
    const open = store.get('pySub.' + g.id) === '1', hid = open ? '' : ' hidden';
    return `<tbody class="g-${g.id}">${list.map(s => line(s, sums[i])).join('')}
      <tr class="pySubT"><td colspan="14"><button type="button" class="pySubBtn" data-sub="${g.id}" aria-expanded="${open}" title="${T('Покажи или скрий междинната сума', 'Show or hide the subtotal')}"><i>Σ</i>${L(...g.name)}<b></b></button></td></tr>
      ${sumRow('pySub', `${L('Общо', 'Total')} <small>${L(...g.short)}</small>`, sums[i].tot, hid)}${sumRow('pySub pyPaid', `${L('Платено', 'Paid')} <small>${L(...g.short)}</small>`, sums[i].paid, hid)}</tbody>`;
  }).join('');
  const all = zero(); sums.forEach(x => ['tot', 'paid'].forEach(k => x[k].forEach((v, m) => { all[k][m] = r2(all[k][m] + v); })));
  const head = `<thead><tr><th>${L('Доставчик', 'Supplier')}</th>${MONTHS.map((_, i) => `<th title="${mon(i + 1)}">${mon(i + 1, true)}</th>`).join('')}<th class="pyT">${L('Общо', 'Total')}</th></tr></thead>`;
  const foot = `<tfoot>${sumRow('pyTot', L('Общо', 'Total'), all.tot)}${sumRow('pyPaid', L('Платено', 'Paid'), all.paid)}</tfoot>`;
  $('#pyTable').innerHTML = `<colgroup><col class="cN">${'<col class="cM">'.repeat(12)}<col class="cT"></colgroup>` + head +
    (body || `<tbody><tr><td colspan="14" class="note">${L('Няма доставчици за тази година. Добавете ги от „Доставчици“.', 'There are no suppliers for this year. Add them under “Suppliers”.')}</td></tr></tbody>`) + foot;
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
  $('#pySupList').innerHTML = `<thead><tr><th>${L('Наименование', 'Name')}</th><th>${L('Група', 'Group')}</th><th>${L('Номер', 'Number')}</th><th>${L('Периодичност', 'Frequency')}</th><th>${L('Сума', 'Amount')}</th><th>${L('Срок', 'Due')}</th><th>${L('Фактура', 'Invoice')}</th><th>${L('Активен', 'Active')}</th><th></th></tr></thead><tbody>` +
    SUP.map(s => { const on = active(s, now) || s.from > now;
      return `<tr class="g-${groupOf(s)}${on ? '' : ' off'}"><td><b>${esc(s.name)}</b>${s.note ? `<small>${esc(s.note)}</small>` : ''}</td>
        <td><select class="pyGrp" data-grp="${s.id}" aria-label="${esc(T('Група: ', 'Group: ') + s.name)}">${GROUPS.map(g => `<option value="${g.id}"${g.id === groupOf(s) ? ' selected' : ''}>${T(...g.opt)}</option>`).join('')}</select></td><td>${esc(s.num) || '—'}</td><td>${+s.period === 3 ? L('тримесечно', 'quarterly') : +s.period === 0 ? L('нерегулярно', 'irregular') : L('месечно', 'monthly')}</td>
        <td>${s.kind === 'fixed' ? money(+s.expected) : L('променлива', 'variable')}</td><td>${s.due_day ? s.due_day + L('-о число', '') : '—'}</td><td>${s.invoice ? L('с фактура', 'with invoice') : L('без фактура', 'no invoice')}</td>
        <td>${mon(+s.from.slice(5))} ${s.from.slice(0, 4)}${s.to ? ` – ${mon(+s.to.slice(5))} ${s.to.slice(0, 4)}` : L(' →', ' →')}</td><td><button class="btn sm" type="button" data-edit="${s.id}">${L('Редактирай', 'Edit')}</button></td></tr>`; }).join('') + '</tbody>';
}
function supEdit(s) {
  const f = $('#pySupForm'); flash($('#pySupMsg'));
  $('#pySupListBox').hidden = true; f.hidden = false;
  s = s || { id: '', name: '', num: '', period: 1, kind: 'var', expected: '', due_day: '', invoice: true, note: '', from: ymOf(year, 1), to: '' };
  f.id.value = s.id; f.sname.value = s.name; f.num.value = s.num || ''; f.period.value = String(s.period); f.kind.value = s.kind;
  f.expected.value = s.expected == null ? '' : String(s.expected).replace('.', en() ? '.' : ',');
  f.grp.innerHTML = `<option value="">${T('Автоматично (по името)', 'Automatic (by name)')}</option>` + GROUPS.map(g => `<option value="${g.id}">${T(...g.opt)}</option>`).join('');
  f.grp.value = s.grp || '';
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
  $('#pyTable').addEventListener('click', e => {
    const t = e.target.closest('[data-sub]'); if (!t) return;
    const open = t.getAttribute('aria-expanded') !== 'true';
    t.setAttribute('aria-expanded', open); store.set('pySub.' + t.dataset.sub, open ? '1' : '0');
    $$('.pySub', t.closest('tbody')).forEach(r => { r.hidden = !open; });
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
  $('#pyExpBtn').addEventListener('click', expOpen);
  $('#pyExpForm').preset.addEventListener('change', expPreset);
  ['mfrom', 'mto'].forEach(n => $('#pyExpForm')[n].addEventListener('change', () => { $('#pyExpForm').preset.value = 'c'; }));
  $('#pyExpForm').addEventListener('submit', e => { e.preventDefault(); expRun(); });
  $('#pyExpDlg').addEventListener('click', e => { if ((e.target.closest('[data-close]') || e.target === $('#pyExpDlg')) && !$('#pyExpGo').disabled) $('#pyExpDlg').close(); });
  $('#pyExpDlg').addEventListener('cancel', e => { if ($('#pyExpGo').disabled) e.preventDefault(); });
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
  $('#pySupList').addEventListener('change', async e => {
    const g = e.target.closest('[data-grp]'); if (!g) return;
    const s = SUP.find(x => x.id === g.dataset.grp), was = groupOf(s); g.disabled = true;
    try {
      await api('supplier_group', { id: s.id, grp: g.value }); supList(); redraw();
      const o = GROUPS.find(x => x.id === g.value).name;
      flash($('#pySupMsg'), null, [`„${esc(s.name)}“ е в група „${o[0]}“.`, `“${esc(s.name)}” is now in the group “${o[1]}”.`]);
    } catch (x) { g.value = was; g.disabled = false; flash($('#pySupMsg'), x); }
  });
  const sf = $('#pySupForm');
  sf.kind.addEventListener('change', () => { $('#pyExpRow').hidden = sf.kind.value !== 'fixed'; });
  sf.addEventListener('submit', async e => {
    e.preventDefault(); const btn = sf.querySelector('[type=submit]'); btn.disabled = true;
    try {
      await api('supplier_save', { id: sf.id.value, name: sf.sname.value, num: sf.num.value, grp: sf.grp.value, period: +sf.period.value, kind: sf.kind.value, expected: sf.expected.value,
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
