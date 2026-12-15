<?php
/* NRN BG — network monitoring API (member area, "Мониторинг и трафик").
   Reads traffic from the Cacti server of the network (graph_xport.php, CSV) with its own Cacti account. The account is entered
   by an operator in the monitoring tab and kept in nrn-storage/netmon/config.json (never in git, never sent to the browser).
   Without an account the page shows clearly marked demo data.
     GET  ?a=data                 all links of the topology, last 24 h (5-minute steps)      — any signed-in user
     GET  ?a=graph&g=ID&r=week|month|year   one link over a longer range                    — any signed-in user
     GET  ?a=cfg                  is an account set (never the password)                     — operator
     POST ?a=cfg {base,user,pass?} / {clear:1}   save / remove the account and test sign-in   — operator */
require __DIR__ . '/lib.php';

const NM_DAY_TTL = 240;   /* Cacti polls every 5 minutes */
const NM_LONG_TTL = 1800;

$a = $_GET['a'] ?? '';
$post = $_SERVER['REQUEST_METHOD'] === 'POST';
if ($post && ($_SERVER['HTTP_X_NRN'] ?? '') !== '1') fail('Невалидна заявка.', 'Invalid request.', 400);

switch ($a) {
case 'topo':
  need_login();
  out(['ok' => true, 'topo' => nm_topology()]);

case 'data':
case 'graph':
  need_login(); session_write_close();             /* do not hold the session lock while Cacti answers */
  $ranges = ['day' => [1, 288, 300], 'week' => [2, 336, 1800], 'month' => [3, 360, 7200], 'year' => [4, 365, 86400]];
  $r = $a === 'data' ? 'day' : ($_GET['r'] ?? 'week');
  if (!isset($ranges[$r])) fail('Невалиден период.', 'Invalid range.');
  [$rra, $n, $step] = $ranges[$r];
  $all = nm_graph_ids();
  $g = (int)($_GET['g'] ?? 0);
  if ($a === 'graph' && !in_array($g, $all, true)) fail('Няма такава линия.', 'No such link.', 404);
  $ids = $a === 'graph' ? [$g] : $all;

  if (!nm_configured()) {
    $caps = nm_caps(); $gr = [];
    foreach ($ids as $id) $gr[$id] = nm_demo($id, $n, $step, (float)($caps[$id] ?? 1) ?: 1);
    out(['ok' => true, 'demo' => true, 'updated' => time(), 'range' => $r, 'graphs' => $gr]);
  }
  $cache = nm_dir() . "/cache_{$r}_" . ($a === 'graph' ? $g : 'all') . '.json';
  $ttl = $r === 'day' ? NM_DAY_TTL : NM_LONG_TTL;
  if (is_file($cache) && time() - filemtime($cache) < $ttl) nm_send($cache);
  $lock = fopen($cache . '.lock', 'c'); flock($lock, LOCK_EX);          /* one Cacti round at a time */
  if (is_file($cache) && time() - filemtime($cache) < $ttl) { flock($lock, LOCK_UN); nm_send($cache); }
  try { $gr = nm_fetch($ids, $rra); }
  catch (Throwable $e) {
    flock($lock, LOCK_UN);
    if (is_file($cache)) nm_send($cache, true);                          /* older data beats no data */
    $e->getMessage() === 'login'
      ? fail('Сървърът за мониторинг не прие акаунта. Проверете го в настройките.', 'The monitoring server did not accept the account. Check it in the settings.', 502)
      : fail('Сървърът за мониторинг не отговаря.', 'The monitoring server does not answer.', 502);
  }
  $res = ['ok' => true, 'demo' => false, 'updated' => time(), 'range' => $r, 'graphs' => $gr];
  file_put_contents($cache, json_encode($res, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
  flock($lock, LOCK_UN);
  out($res);

case 'cfg':
  need_op(); $c = nm_config();
  if (!$post) out(['ok' => true, 'configured' => nm_configured(), 'base' => $c['base'], 'user' => $c['user']]);
  $in = json_decode((string)file_get_contents('php://input'), true) ?: [];
  if (!empty($in['clear'])) { nm_save(['base' => $c['base'], 'user' => '', 'pass' => '']); nm_flush(); out(['ok' => true, 'configured' => false]); }
  $base = rtrim(trim((string)($in['base'] ?? '')), '/') ?: $c['base'];
  if (!preg_match('~^https?://[a-z0-9.-]+(:\d+)?(/[\w./-]*)?$~i', $base)) fail('Адресът на сървъра не е валиден.', 'The server address is not valid.');
  $user = trim((string)($in['user'] ?? ''));
  $pass = (string)($in['pass'] ?? '') !== '' ? (string)$in['pass'] : ($user === $c['user'] ? $c['pass'] : '');
  if ($user === '' || $pass === '') fail('Въведете потребител и парола.', 'Enter a user name and a password.');
  nm_save(['base' => $base, 'user' => $user, 'pass' => $pass]); nm_flush();
  if (!nm_login()) fail('Акаунтът е запазен, но сървърът не го прие. Проверете потребителя и паролата.', 'The account is saved, but the server did not accept it. Check the user name and the password.', 502);
  out(['ok' => true, 'configured' => true]);

default:
  fail('Непозната заявка.', 'Unknown request.', 404);
}

/* ---------- helpers ---------- */
function nm_dir(): string { $d = storage_dir() . '/netmon'; if (!is_dir($d)) @mkdir($d, 0750, true); return $d; }
function nm_config(): array {
  $p = nm_dir() . '/config.json';
  $c = is_file($p) ? (json_decode((string)file_get_contents($p), true) ?: []) : [];
  return $c + ['base' => 'http://netmon.acad.bg/cacti', 'user' => '', 'pass' => ''];
}
function nm_save(array $c): void { $p = nm_dir() . '/config.json'; file_put_contents($p, json_encode($c, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), LOCK_EX); @chmod($p, 0600); }
function nm_configured(): bool { $c = nm_config(); return $c['user'] !== '' && $c['pass'] !== ''; }
function nm_flush(): void { foreach (glob(nm_dir() . '/cache_*') ?: [] as $f) @unlink($f); @unlink(nm_dir() . '/cacti.cookies'); }
function nm_send(string $f, bool $stale = false): never {
  header('Content-Type: application/json; charset=utf-8'); header('Cache-Control: no-store');
  if ($stale) header('X-Stale: 1');
  readfile($f); exit;
}
function nm_topology(): array { return json_decode((string)file_get_contents(__DIR__ . '/netmon-topology.json'), true); }
function nm_links(): array {
  $t = nm_topology(); $l = array_merge($t['backbone'], $t['sites']);
  foreach (['internal', 'upstreams', 'members'] as $k) $l = array_merge($l, $t['core'][$k]);
  return $l;
}
function nm_graph_ids(): array { return array_values(array_unique(array_map(fn($l) => (int)$l['g'], nm_links()))); }
function nm_caps(): array { $c = []; foreach (nm_links() as $l) $c[(int)$l['g']] = $l['cap']; return $c; }

function nm_curl(string $url): CurlHandle {
  $h = curl_init($url); $jar = nm_dir() . '/cacti.cookies';
  curl_setopt_array($h, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 25, CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_FOLLOWLOCATION => true,
    CURLOPT_COOKIEJAR => $jar, CURLOPT_COOKIEFILE => $jar, CURLOPT_USERAGENT => 'NRN-BG monitoring']);
  return $h;
}
function nm_login(): bool {
  $c = nm_config(); @unlink(nm_dir() . '/cacti.cookies');
  $h = nm_curl($c['base'] . '/index.php'); curl_exec($h);                         /* session cookie first */
  $h = nm_curl($c['base'] . '/index.php');
  curl_setopt_array($h, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => http_build_query(['action' => 'login', 'login_username' => $c['user'], 'login_password' => $c['pass']])]);
  $html = (string)curl_exec($h);
  return $html !== '' && stripos($html, 'login_password') === false;              /* no login form any more = signed in */
}
/* rra: 1 = day (5 min), 2 = week (30 min), 3 = month (2 h), 4 = year (1 day) */
function nm_fetch(array $ids, int $rra, bool $retry = true): array {
  if (!is_file(nm_dir() . '/cacti.cookies') && !nm_login()) throw new RuntimeException('login');
  $c = nm_config(); $mh = curl_multi_init(); $hs = [];
  foreach ($ids as $g) { $hs[$g] = nm_curl($c['base'] . "/graph_xport.php?local_graph_id=$g&rra_id=$rra"); curl_multi_add_handle($mh, $hs[$g]); }
  do { $st = curl_multi_exec($mh, $run); if ($run) curl_multi_select($mh, 1.0); } while ($run && $st === CURLM_OK);
  $res = []; $relog = false; $any = false;
  foreach ($hs as $g => $h) {
    $body = (string)curl_multi_getcontent($h); curl_multi_remove_handle($mh, $h);
    if ($body !== '') $any = true;
    if (stripos($body, 'login_password') !== false) { $relog = true; continue; }
    if ($p = nm_parse($body)) $res[$g] = $p;
  }
  curl_multi_close($mh);
  if ($relog) { if ($retry && nm_login()) return nm_fetch($ids, $rra, false); throw new RuntimeException('login'); }
  if (!$any) throw new RuntimeException('down');
  return $res;
}
function nm_parse(string $csv): ?array {
  if (!preg_match('/"Title:","\'?([^\'"]*)/', $csv, $m)) return null;
  preg_match('/"Start Date:","([^"]+)"/', $csv, $s); preg_match('/"Step:","(\d+)"/', $csv, $st);
  $in = []; $o = [];
  foreach (preg_split('/\r?\n/', $csv) as $line) {
    if (!preg_match('/^"(20\d\d-[^"]+)","([^"]*)","([^"]*)"/', $line, $r)) continue;
    $in[] = is_numeric($r[2]) ? (int)round((float)$r[2]) : null;
    $o[] = is_numeric($r[3]) ? (int)round((float)$r[3]) : null;
  }
  return ['title' => str_replace(' - Traffic - ', ' · ', $m[1]), 'start' => isset($s[1]) ? strtotime($s[1] . ' Europe/Sofia') : null, 'step' => (int)($st[1] ?? 300), 'in' => $in, 'out' => $o];
}
/* demo traffic: quiet at night, busy in the afternoon; the same every time for a link */
function nm_demo(int $g, int $n, int $step, float $cap): array {
  mt_srand($g * 7919); $base = (mt_rand(3, 40) / 100) * $cap * 1e9; $ratio = mt_rand(25, 90) / 100; $ph = mt_rand(0, 100) / 10;
  $t0 = intdiv(time(), $step) * $step - ($n - 1) * $step; $in = []; $o = [];
  for ($i = 0; $i < $n; $i++) {
    $t = $t0 + $i * $step; $h = (int)date('G', $t) + (int)date('i', $t) / 60;
    $day = .3 + .7 * max(0, sin(($h - 6) / 24 * 2 * M_PI)) ** 1.3;
    $noise = 1 + .15 * sin($i / 3 + $ph) + mt_rand(-8, 8) / 100;
    $in[] = (int)max(0, $base * $day * $noise); $o[] = (int)max(0, $base * $ratio * $day * (2 - $noise));
  }
  return ['title' => 'demo', 'start' => $t0, 'step' => $step, 'in' => $in, 'out' => $o];
}
