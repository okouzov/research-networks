"""Builds member/chat-kb.json (the ONLY thing the chatbot knows) from the public pages, as a visitor sees them.
Run after every change of public texts:  python tools/build_chat_kb.py      The member area is never opened: pages are a fixed list."""
import json, re, subprocess, sys, tempfile, threading, functools, http.server, os
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser

SITE = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
PAGES = ['home', 'bulgaria', 'networks', 'europe', 'science', 'services', 'history', 'data']
JS = ['home', 'bulgaria', 'networks', 'europe', 'science', 'services', 'history']   # texts shown only after a click
CHROME = next((p for p in (r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    r'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe') if os.path.exists(p)), None)
VOID = {'br','img','input','meta','link','hr','source','path','circle','rect','line','col','wbr','track'}
SKIP = {'footer','dialog','script','style','svg','canvas','nav','sup','noscript','option','select'}
BLOCK = {'p','h1','h2','h3','h4','h5','li','div','tr','summary','details','section','header','button','a','dt','dd','table'}

class P(HTMLParser):
    def __init__(s):
        super().__init__(); s.st = []; s.secs = []; s.cur = None
    def new(s, anchor): s.cur = {'anchor': anchor, 'bg': [], 'en': [], 'h': {'bg': '', 'en': ''}}; s.secs.append(s.cur)
    def handle_starttag(s, t, a):
        a = dict(a)
        if t == 'br': s.put('\n', None)
        if t in VOID: return
        s.st.append((t, a.get('lang'), t in SKIP or a.get('id') in ('shell-nav', 'shell-footer')))
        if 'data-count' in a:            # animated counters read 0 until seen: take the real number
            n = f"{float(a['data-count']):,.{int(a.get('data-dec') or 0)}f}".replace(',', ' ')
            s.put(f" {a.get('data-pre') or ''}{n}{a.get('data-suf') or ''} ", None)
            s.st[-1] = (t, a.get('lang'), True)
        if t == 'section' or (t == 'header' and not s.cur): s.new(a.get('id') or '')
        if t in BLOCK: s.put('\n', None)
        elif t in ('b', 'td', 'th', 'span'): s.put(' ', None)
    def handle_endtag(s, t):
        for i in range(len(s.st) - 1, -1, -1):
            if s.st[i][0] == t: del s.st[i:]; break
        if t in BLOCK: s.put('\n', None)
    def handle_data(s, d): s.put(re.sub(r'\s+', ' ', d), d)
    def put(s, d, real):
        if not s.cur or any(x[2] for x in s.st): return
        l = next((x[1] for x in reversed(s.st) if x[1] in ('bg', 'en') and x[0] != 'html'), None)
        for k in ('bg', 'en'):
            if l in (None, k):
                s.cur[k].append(d)
                if real and any(x[0] in ('h1', 'h2') for x in s.st): s.cur['h'][k] += d

def clean(x):
    out = []
    for ln in ''.join(x).split('\n'):
        ln = re.sub(r'\s+', ' ', ln).strip()
        if len(ln) > 1 and (not out or out[-1] != ln): out.append(ln)
    return '\n'.join(out)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def dump(page, port):
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
        r = subprocess.run([CHROME, '--headless=new', '--disable-gpu', f'--user-data-dir={d}', '--virtual-time-budget=9000',
            '--dump-dom', f'http://127.0.0.1:{port}/{page}.html'], capture_output=True, timeout=90)
    return r.stdout.decode('utf-8', 'replace')

def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=SITE))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with ThreadPoolExecutor(4) as ex: doms = list(ex.map(lambda p: dump(p, srv.server_port), PAGES))
    srv.shutdown()
    kb = []
    for page, dom in zip(PAGES, doms):
        if len(dom) < 5000: sys.exit(f'{page}: page did not render')
        p = P(); p.feed(dom); seen = ''
        for s in p.secs:
            bg, en = clean(s['bg']), clean(s['en'])
            if len(bg) < 40: continue
            seen += bg
            kb.append({'url': f'{page}.html' + ('#' + s['anchor'] if s['anchor'] else ''),
                       'title': {k: re.sub(r'\s+', ' ', s['h'][k]).strip() for k in ('bg', 'en')}, 'bg': bg, 'en': en})
        if page in JS:   # pairs ['бг', 'en'] / bg: '…', en: '…' that appear only after a click
            src = open(f'{SITE}/assets/js/pages/{page}.js', encoding='utf-8').read()
            q = r"'((?:[^'\\]|\\.)*)'"
            pairs = re.findall(rf"\[\s*{q}\s*,\s*{q}\s*\]", src) + re.findall(rf"bg:\s*{q}\s*,\s*en:\s*{q}", src) + re.findall(rf"L\(\s*{q}\s*,\s*{q}\s*\)", src)
            f = lambda x: re.sub(r'<[^>]+>', '', x).replace('|', ' ').replace("\\'", "'").replace('&nbsp;', ' ').strip()
            got = {}
            for b, e in pairs:
                b, e = f(b), f(e)
                if len(b) > 45 and re.search('[а-я]', b) and '${' not in b + e and b not in seen: got[b] = e
            if got: kb.append({'url': f'{page}.html', 'title': {'bg': 'Подробности от схемите', 'en': 'Details from the diagrams'},
                               'bg': '\n'.join(got), 'en': '\n'.join(got.values())})
    J = lambda n: json.load(open(f'{SITE}/data/{n}.json', encoding='utf-8'))
    def add(url, tb, te, f): kb.append({'url': url, 'title': {'bg': tb, 'en': te}, 'bg': f('bg'), 'en': f('en')})
    g, b, f = J('europe-growth'), J('bulgaria'), J('bif')
    add('networks.html#europe', 'Кога се появяват националните мрежи в Европа', 'When the national networks of Europe appeared', lambda l: '\n'.join(
        f"{c[l]}: {c['nren']}, {c['y'] or '—'}" + (f" ({g['basis'][c['b']][l]})" if c.get('b') in g['basis'] else '') for c in g['countries']))
    add('bulgaria.html#network', 'Населени места в мрежата NRN BG', 'Towns in the NRN BG network', lambda l: ', '.join(n[l] for n in b['nodes'] if n.get(l)))
    add('services.html#identity', 'Български участници във федерацията BIF (eduGAIN)', 'Bulgarian members of the BIF federation (eduGAIN)', lambda l: '\n'.join(m[l] + (' – институция' if l == 'bg' else ' – institution') * (m['type'] == 'idp') + (' – услуга' if l == 'bg' else ' – service') * (m['type'] == 'sp') for m in f['members']))
    json.dump(kb, open(f'{SITE}/member/chat-kb.json', 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, indent=0)
    print('sections', len(kb), 'chars bg/en', sum(len(s['bg']) for s in kb), sum(len(s['en']) for s in kb))
    for s in kb: print(f"{s['url']:32} {len(s['bg']):6} {s['title']['bg']}")
main()
