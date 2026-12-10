/* Cartoon snowfall for the home page only.
   Sparse on purpose so the text stays readable; never catches clicks;
   fades out the moment a link to another page is clicked. */
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = document.createElement('canvas');
  cv.className = 'snowLayer'; cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cv);
  const cx = cv.getContext('2d');
  let W = 0, H = 0, DPR = 1, flakes = [], sprites = new Map(), raf = 0, last = 0, gone = false;
  /* the outline of Bulgaria on the map: flakes never fall over it */
  let land = null;
  function onLand(x, y, r) {
    if (!land || !land.isConnected) land = document.querySelector('path.bgnLand');
    if (!land) return false;
    const m = land.getScreenCTM(); if (!m) return false; const inv = m.inverse();
    for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]])
      if (land.isPointInFill(new DOMPoint(x + dx, y + dy).matrixTransform(inv))) return true;
    return false;
  }
  const light = () => document.documentElement.dataset.theme === 'light';

  /* one six-armed cartoon flake drawn once per size/kind and reused */
  function sprite(r, kind, lt) {
    const key = r + '|' + kind + '|' + lt; if (sprites.has(key)) return sprites.get(key);
    const pad = 4, s = Math.ceil((r + pad) * 2), c = document.createElement('canvas');
    c.width = c.height = s * DPR; const g = c.getContext('2d'); g.scale(DPR, DPR); g.translate(s / 2, s / 2);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const arms = (w, col) => {
      g.strokeStyle = col; g.lineWidth = w;
      for (let i = 0; i < 6; i++) {
        g.save(); g.rotate(i * Math.PI / 3); g.beginPath();
        g.moveTo(0, 0); g.lineTo(0, -r);
        if (kind !== 2) { const b = r * (kind ? .42 : .55), l = r * .3; g.moveTo(0, -b); g.lineTo(-l, -b - l); g.moveTo(0, -b); g.lineTo(l, -b - l); }
        if (kind === 1) { const b = r * .78, l = r * .18; g.moveTo(0, -b); g.lineTo(-l, -b - l); g.moveTo(0, -b); g.lineTo(l, -b - l); }
        g.stroke(); g.restore();
      }
      g.beginPath(); g.arc(0, 0, r * (kind === 2 ? .3 : .16), 0, Math.PI * 2); g.fillStyle = col; g.fill();
    };
    /* thick soft outline first, then the white body: the "animated film" look */
    arms(Math.max(2.6, r * .26), lt ? 'rgba(55,115,195,.85)' : 'rgba(120,180,255,.45)');
    arms(Math.max(1.4, r * .13), '#fff');
    if (kind === 2) { g.beginPath(); g.arc(-r * .08, -r * .08, r * .1, 0, Math.PI * 2); g.fillStyle = 'rgba(190,225,255,.9)'; g.fill(); }
    const o = { c, s }; sprites.set(key, o); return o;
  }

  /* every flake owns a vertical strip of the screen, so the snow is spread evenly instead of clumping;
     a few extra strips sit in the empty band left of the map */
  let BASE = 1;
  const LEFT_EXTRA = 4;
  function slotX(i) {
    if (i >= BASE) return Math.random() * W * .24;
    return (i + .15 + Math.random() * .7) / BASE * W;
  }
  function make(top, i) {
    const far = Math.random() < .45, r = far ? 5 + Math.random() * 4 : 9 + Math.random() * 8;
    return { i, x: slotX(i), y: top ? -30 - Math.random() * H * .3 : Math.random() * H, r: Math.round(r),
      kind: Math.random() < .5 ? 0 : 1,   /* only the branched flakes */ vy: (far ? 18 : 30) + Math.random() * 22, ph: Math.random() * 6.28,
      sw: 12 + Math.random() * 26, fq: .4 + Math.random() * .7, rot: Math.random() * 6.28, vr: (Math.random() - .5) * .9,
      a: far ? .55 : .9 };
  }

  function size() {
    DPR = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight;
    cv.width = W * DPR; cv.height = H * DPR; sprites.clear();
    const n = Math.round(Math.min(23, Math.max(8, W * H / 78000)));   /* sparse: ~1 flake per 78 000 px² */
    BASE = n; flakes = [];
    for (let i = 0; i < n + LEFT_EXTRA; i++) flakes.push(make(false, i));
  }

  function frame(t) {
    const dt = Math.min(.05, (t - (last || t)) / 1000); last = t;
    cx.setTransform(DPR, 0, 0, DPR, 0, 0); cx.clearRect(0, 0, W, H);
    const lt = light();
    /* the map is kept clear: a flake that reaches it vanishes and comes back just below it */
    for (const f of flakes) {
      f.y += f.vy * dt; f.ph += f.fq * dt; f.rot += f.vr * dt; f.fade = Math.min(1, (f.fade ?? 1) + dt * 1.6);
      if (f.y > H + 30) Object.assign(f, make(true, f.i));
      const x = f.x + Math.sin(f.ph) * f.sw, pad = f.r + 4;
      if (f.y > 0 && f.y < H && onLand(x, f.y, pad)) {   /* reached the map: vanish, come back just below the outline */
        let y = f.y; while (y < H + 40 && onLand(x, y, pad)) y += 6;
        f.y = y; f.fade = 0;
      }
      const sp = sprite(f.r, f.kind, lt);
      cx.save(); cx.globalAlpha = f.a * f.fade; cx.translate(x, f.y); cx.rotate(f.rot);
      cx.drawImage(sp.c, -sp.s / 2, -sp.s / 2, sp.s, sp.s); cx.restore();
    }
    raf = requestAnimationFrame(frame);
  }

  function stop() { if (gone) return; gone = true; cv.classList.add('off'); setTimeout(() => { if (gone) cancelAnimationFrame(raf); }, 400); }
  function start() { gone = false; last = 0; cv.classList.remove('off'); cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); }

  /* clicking a link that leaves this page → the snow goes away at once */
  document.addEventListener('click', e => {
    if (e.target.closest('#memberBtn')) return stop();   /* button that opens member.html from JS */
    const a = e.target.closest('a[href]'); if (!a || e.defaultPrevented || a.target === '_blank' || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const u = new URL(a.href, location.href);
    if (u.pathname === location.pathname && u.search === location.search) return;   /* tabs of this page: handled by rn:tab below */
    stop();
  }, true);
  addEventListener('pagehide', stop);
  addEventListener('pageshow', e => { if (e.persisted && home()) start(); });   /* back button from another page */
  addEventListener('resize', size);
  /* the home page is split into tabs (#network, #numbers, …): snow only on "Мрежата" */
  function home() { const s = document.getElementById('network'); return !s || !s.hidden; }
  document.addEventListener('rn:tab', e => e.detail === 'network' ? start() : stop());
  size(); if (home()) start(); else { gone = true; cv.classList.add('off'); }
})();
