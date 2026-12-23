/* The assistant (chatbot) of the public pages. ON TRIAL: core.js loads this file only for a signed-in operator who opened
   the chat from the "Чатбот" view; member/chat.php refuses everybody else. The conversation stays in this browser tab. */
(() => {
  const lang = () => document.documentElement.dataset.lang === 'en' ? 'en' : 'bg', T = (b, e) => lang() === 'en' ? e : b;
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
  const ASK = [['Какво е eduroam и как да го ползвам?', 'What is eduroam and how do I use it?'], ['Как една институция става член?', 'How does an institution become a member?'],
    ['Колко е бърза българската научна мрежа?', 'How fast is the Bulgarian research network?'], ['Защо науката има собствен интернет?', 'Why does science have its own internet?']];
  const NAMES = { home: ['Начало', 'Home'], bulgaria: ['NRN BG', 'NRN BG'], networks: ['Мрежи по света', 'World networks'], europe: ['GÉANT в цифри', 'GÉANT in numbers'], science: ['Мега-наука', 'Mega-science'], services: ['GÉANT услуги', 'GÉANT services'], history: ['История', 'History'], data: ['Данни', 'Data'] };
  const PART = { faq: ['Въпроси и отговори', 'FAQ'], contacts: ['Контакти', 'Contacts'], network: ['Мрежата', 'The network'], numbers: ['В числа', 'In numbers'], services: ['Услуги', 'Services'], goals: ['Цели', 'Goals'], history: ['Хронология', 'Timeline'], identity: ['eduroam и eduGAIN', 'eduroam and eduGAIN'],
    cloud: ['Облак', 'Cloud'], bigdata: ['Големи данни', 'Big data'], lhc: ['ЦЕРН', 'CERN'], copernicus: ['Copernicus', 'Copernicus'], eht: ['Телескопи', 'Telescopes'], uplinks: ['Свързаност', 'Connectivity'], growth: ['Развитие', 'Growth'], facts: ['Ключови числа', 'Key figures'], why: ['Защо отделна мрежа', 'Why a separate network'], europe: ['Европа', 'Europe'], directory: ['Официални сайтове', 'Official sites'] };
  const label = u => { const [, p, h] = u.match(/^(\w+)\.html(?:#([\w-]+))?$/), i = lang() === 'en' ? 1 : 0; return NAMES[p][i] + (PART[h] && PART[h][i] !== NAMES[p][i] ? ' · ' + PART[h][i] : ''); };
  let hist = [], busy = false;
  try { hist = JSON.parse(sessionStorage.getItem('nrn.chat') || '[]'); } catch (e) {}

  const btn = el('button', 'cbBtn'); btn.type = 'button';
  const box = el('div', 'cb'); box.hidden = true; box.setAttribute('role', 'dialog');
  const log = el('div', 'cbLog'), form = el('form', 'cbForm'), ta = el('textarea'), go = el('button', '', '➤'), note = el('div', 'cbNote'), head = el('div', 'cbHead'), title = el('b'), clr = el('button', '', '↺'), x = el('button', '', '×'), lab = el('div', 'cbLab');
  log.setAttribute('aria-live', 'polite'); clr.type = x.type = 'button'; ta.maxLength = 500;
  head.append(title, clr, x); form.append(ta, go); box.append(head, lab, log, form, note); document.body.append(btn, box);

  // "LINKS: a.html#b, c.html" at the end of an answer becomes buttons; only pages of this site are accepted
  const parse = t => { const i = t.search(/\n?\s*\**LINKS\b/); const urls = i < 0 ? [] : [...new Set((t.slice(i).match(/\b[a-z]+\.html(?:#[\w-]+)?/g) || []).filter(u => NAMES[u.split('.')[0]]))].slice(0, 2);
    return [(i < 0 ? t.replace(/\n\s*\**L(I(N(K)?)?)?$/, '') : t.slice(0, i)).replace(/\*\*/g, '').trim(), urls]; };
  const fill = (n, t) => { const [s, u] = parse(t); n.textContent = s; if (u.length) { const g = el('div', 'cbGo'); u.forEach(h => { const a = el('a', '', label(h) + ' →'); a.href = h; g.append(a); }); n.append(g); } };
  const down = () => { log.scrollTop = log.scrollHeight; };
  const save = () => { try { sessionStorage.setItem('nrn.chat', JSON.stringify(hist.slice(-12))); } catch (e) {} };

  function draw() {
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H10l-5 4v-4H4z"/></svg>'; btn.append(el('span', '', T('Попитайте ни', 'Ask us')));
    lab.textContent = T('Проба – вижда се само от оператори', 'Trial – visible to operators only');
    title.textContent = T('Помощник на NRN BG', 'NRN BG assistant'); box.setAttribute('aria-label', title.textContent);
    ta.placeholder = T('Вашият въпрос…', 'Your question…'); ta.setAttribute('aria-label', ta.placeholder); go.setAttribute('aria-label', T('Изпрати', 'Send')); x.setAttribute('aria-label', T('Затвори', 'Close')); clr.title = T('Нов разговор', 'New chat'); clr.setAttribute('aria-label', clr.title);
    note.textContent = T('Отговаря изкуствен интелект и може да сгреши. Не пишете лични данни.', 'Answers come from artificial intelligence and may be wrong. Please do not enter personal data.');
    log.textContent = '';
    log.append(el('div', 'cbM a', T('Здравейте! Мога да Ви разкажа за българската научна мрежа, за мрежите по света и за услуги като eduroam. Какво Ви интересува?', 'Hello! I can tell you about the Bulgarian research network, networks around the world and services such as eduroam. What would you like to know?')));
    if (!hist.length) { const a = el('div', 'cbAsk'); ASK.forEach(q => { const b = el('button', '', q[lang() === 'en' ? 1 : 0]); b.type = 'button'; b.onclick = () => ask(b.textContent); a.append(b); }); log.append(a); }
    hist.forEach(h => { const n = el('div', 'cbM ' + h.r); if (h.r === 'a') fill(n, h.t); else n.textContent = h.t; log.append(n); });
    down();
  }
  async function ask(q) {
    q = q.trim(); if (!q || busy) return;
    busy = go.disabled = true; ta.value = ''; log.querySelector('.cbAsk')?.remove();
    log.append(el('div', 'cbM u', q)); const n = el('div', 'cbM a'); n.append(el('span', 'wait', T('Търся в сайта…', 'Looking through the site…'))); log.append(n); down();
    let t = '', err = '';
    try {
      const r = await fetch('member/chat.php?a=ask', { method: 'POST', credentials: 'same-origin', headers: { 'X-NRN': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ q, l: lang(), h: hist.slice(-6).map(h => ({ r: h.r, t: parse(h.t)[0] })) }) });
      if (!r.ok) throw (await r.json()).error;
      const rd = r.body.getReader(), dec = new TextDecoder(); let b = '';
      for (;;) { const { done, value } = await rd.read(); if (done) break; b += dec.decode(value, { stream: true }); let i;
        while ((i = b.indexOf('\n\n')) >= 0) { const d = JSON.parse(b.slice(5, i)); b = b.slice(i + 2);
          if (d.t) { const near = log.scrollHeight - log.scrollTop - log.clientHeight < 60; t += d.t; fill(n, t); if (near) down(); }
          if (d.err) err = d.err[lang()]; } }
    } catch (e) { err = (e && e[lang()]) || T('Няма връзка с помощника. Опитайте отново.', 'The assistant cannot be reached. Please try again.'); }
    if (err || !t) { n.classList.add('e'); n.textContent = err || T('Помощникът не успя да отговори. Опитайте отново.', 'The assistant could not answer. Please try again.'); }
    else { hist.push({ r: 'u', t: q }, { r: 'a', t }); save(); }
    busy = go.disabled = false; down();
  }
  function open() { btn.hidden = true; box.hidden = false; draw(); ta.focus(); }
  btn.onclick = open; x.onclick = () => { box.hidden = true; btn.hidden = false; btn.focus(); };
  clr.onclick = () => { if (busy) return; hist = []; save(); draw(); };
  form.onsubmit = e => { e.preventDefault(); ask(ta.value); };
  ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(ta.value); } };
  box.onkeydown = e => { if (e.key === 'Escape') x.click(); };
  new MutationObserver(() => { if (!busy) draw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-lang'] });
  draw();
  if (new URLSearchParams(location.search).has('chat')) open();
})();
