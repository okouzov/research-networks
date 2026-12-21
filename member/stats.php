<?php
/* NRN BG — visit statistics: collection (stage 1).
     POST ?a=hit      one event from a page (sent with navigator.sendBeacon as text/plain JSON, so no custom header)
                      {e:'start'|'end'|'mv'|'beat', v:view id, p:page, …}  ->  204, nothing to read
     GET  ?a=status   operators: what has been collected so far ("Събиране")
     GET  ?a=mlog     operators: member events by day / member ("Хронология")
     GET  ?a=site | members | archive_get, POST ?a=archive_del   see stats-report.php
   Public visitors stay anonymous: no cookies are set, no IP address is written. A visitor is told apart only
   within one day, by a hash of (IP + browser + a random salt that changes every day and is then deleted).
   Operators are never counted (see is_op_device in lib.php); bots and automated browsers are dropped. */
require __DIR__ . '/lib.php';

const ST_BOTS = '/bot|crawl|spider|slurp|scrape|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|preview|facebookexternalhit|embedly|whatsapp|telegram|curl|wget|python|java\/|go-http|okhttp|axios|node-fetch|phantom|puppeteer|playwright|selenium|httpclient|libwww/i';
const ST_SEARCH = ['google', 'bing', 'duckduckgo', 'yandex', 'yahoo', 'baidu', 'ecosia', 'qwant', 'startpage', 'search.brave', 'seznam'];

$a = $_GET['a'] ?? '';

if ($a === 'status') {
  need_op();
  $files = glob(stats_dir() . '/????-??-??.jsonl') ?: [];
  sort($files);
  $today = stats_dir() . '/' . stats_day() . '.jsonl';
  $t = ['views' => 0, 'uniq' => [], 'members' => [], 'mev' => 0, 'fail' => 0, 'pages' => [], 'cc' => []];
  if (is_file($today)) foreach (file($today, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $l) {
    $r = json_decode($l, true); if (!$r) continue;
    if ($r['e'] === 'start') { $t['views']++; $t['uniq'][$r['u'] ?? ''] = 1; $t['pages'][$r['p']] = ($t['pages'][$r['p']] ?? 0) + 1; if (!empty($r['c'])) $t['cc'][$r['c']] = ($t['cc'][$r['c']] ?? 0) + 1; }
    if (!empty($r['m']) && $r['e'] !== 'fail') { $t['members'][$r['m']] = 1; $t['mev']++; }
    if ($r['e'] === 'fail') $t['fail']++;
  }
  arsort($t['pages']); arsort($t['cc']);
  out(['ok' => true, 'since' => $files ? basename($files[0], '.jsonl') : null, 'days' => count($files),
    'bytes' => array_sum(array_map('filesize', $files)), 'geo' => is_file(__DIR__ . '/geo/country.bin'),
    'today' => ['views' => $t['views'], 'visitors' => count($t['uniq']), 'members' => count($t['members']), 'member_events' => $t['mev'],
      'failed' => $t['fail'], 'pages' => $t['pages'], 'countries' => $t['cc']]]);
}

/* operators: member events, oldest first (until the "Members" dashboard of stage 3).
   ?day=YYYY-MM-DD (default: the latest day) or day=all (every day kept, newest 3000 events); ?org=ID for one member.
   Heartbeats are left out; a public page a member viewed gets the time spent on it from its "end" event. */
if ($a === 'mlog') {
  need_op();
  $days = array_map(fn($f) => basename($f, '.jsonl'), glob(stats_dir() . '/????-??-??.jsonl') ?: []);
  rsort($days);
  $day = $_GET['day'] ?? ''; if ($day !== 'all' && !in_array($day, $days, true)) $day = $days[0] ?? stats_day();
  $org = (string)($_GET['org'] ?? '');
  $db = read_db(); $orgs = array_column($db['orgs'], 'name', 'id');
  $list = []; $byV = [];
  foreach ($day === 'all' ? array_reverse($days) : [$day] as $d) { $f = stats_dir() . "/$d.jsonl"; if (is_file($f))
  foreach (file($f, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $l) {
    $r = json_decode($l, true); if (!$r || ($r['e'] !== 'fail' && empty($r['m']))) continue;
    if ($org !== '' && ($r['m'] ?? '') !== $org) continue;
    $e = $r['e'];
    if ($e === 'beat' || ($e === 'start' && $r['p'] === 'member')) continue;
    if ($e === 'end') { if (isset($byV[$r['v']]) && isset($r['dur'])) $list[$byV[$r['v']]]['dur'] = $r['dur']; continue; }
    $x = ['ts' => $r['ts'], 'e' => $e, 'org' => isset($r['m']) ? ($orgs[$r['m']] ?? '?') : ''];
    foreach (['mv', 'p', 'act', 'inv', 'type', 'em'] as $k) if (isset($r[$k])) $x[$k] = $r[$k];
    if ($e === 'start') $byV[$r['v']] = count($list);
    $list[] = $x;
  } }
  /* the members to choose from: every organisation with a representative, by name */
  $members = []; foreach ($db['orgs'] as $o) if (($o['rep']['email'] ?? '') !== '') $members[] = ['id' => $o['id'], 'name' => $o['name']];
  out(['ok' => true, 'day' => $day, 'org' => $org, 'days' => array_slice($days, 0, 90), 'members' => $members, 'events' => array_slice($list, -3000)]);
}

/* the dashboards ("Сайт", "Сдружители") and the yearly archive */
if (in_array($a, ['site', 'members', 'archive_get', 'archive_del'], true)) { define('NRN_STATS', 1); require __DIR__ . '/stats-report.php'; }

if ($a !== 'hit' || $_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(404); exit; }

/* from here on the answer is always an empty 204: the page never waits for it */
$done = function (): never { http_response_code(204); exit; };
$ua = substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 400);
if ($ua === '' || preg_match(ST_BOTS, $ua)) $done();
/* only from our own pages */
$host = strtolower(preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? ''));
$orig = $_SERVER['HTTP_ORIGIN'] ?? ($_SERVER['HTTP_REFERER'] ?? '');
if ($orig === '' || strtolower(preg_replace('/^www\./', '', parse_url($orig, PHP_URL_HOST) ?? '')) !== preg_replace('/^www\./', '', $host)) $done();
if (is_op_device()) $done();
$raw = file_get_contents('php://input', false, null, 0, 8192);
$in = json_decode($raw ?: '', true);
if (!is_array($in)) $done();

/* who: a signed-in member is named by the organisation's id; an operator is dropped */
$who = null; $sid = null;
if (isset($_COOKIE['nrnsess']) && preg_match('/^[A-Za-z0-9,-]{20,128}$/', $_COOKIE['nrnsess'])) {
  session_name('nrnsess'); @session_start(['read_and_close' => true]);
  $who = $_SESSION['who'] ?? null;
  if ($who) $sid = substr(hash('sha256', session_id()), 0, 10);
}
if ($who && $who['kind'] === 'op') $done();

$e = $in['e'] ?? '';
if (!in_array($e, ['start', 'end', 'mv', 'beat'], true)) $done();
$s = fn($v, int $n, string $re = '/^[\w.-]+$/u') => is_string($v) && $v !== '' && preg_match($re, $v) ? mb_substr($v, 0, $n) : null;
$i = fn($v, int $max) => is_numeric($v) ? max(0, min($max, (int)$v)) : null;
$v = $s($in['v'] ?? null, 16, '/^[a-z0-9]{6,16}$/');
$p = $s($in['p'] ?? null, 20, '/^[a-z0-9-]{1,20}$/');
if (!$v || !$p) $done();
$rec = ['e' => $e, 'v' => $v, 'p' => $p];
if ($who) { $rec['m'] = $who['id']; $rec['sid'] = $sid; }

if ($e === 'start') {
  $ip = $_SERVER['REMOTE_ADDR'] ?? '';
  $rec['u'] = substr(hash('sha256', day_salt() . '|' . $ip . '|' . $ua), 0, 12);
  if ($c = country_of($ip)) $rec['c'] = $c;
  [$rec['br'], $rec['os'], $rec['dv']] = ua_parse($ua, (int)($in['tp'] ?? 0), (int)($in['sw'] ?? 0));
  foreach (['tab' => 40, 'lang' => 2, 'th' => 5] as $k => $n) if ($x = $s($in[$k] ?? null, $n)) $rec[$k] = $x;
  if ($x = $s($in['bl'] ?? null, 12, '/^[A-Za-z-]{2,12}$/')) $rec['bl'] = strtolower($x);
  if (($x = $i($in['sw'] ?? null, 10000)) !== null) $rec['sw'] = $x;
  if (($x = $i($in['sh'] ?? null, 10000)) !== null) $rec['sh'] = $x;
  /* where from: our own page (navigation inside the site), a search engine, or another site's domain only */
  $ref = is_string($in['ref'] ?? null) ? $in['ref'] : '';
  $rh = strtolower(preg_replace('/^www\./', '', parse_url($ref, PHP_URL_HOST) ?? ''));
  if ($rh !== '' && $rh === preg_replace('/^www\./', '', $host)) { if ($x = $s(basename(parse_url($ref, PHP_URL_PATH) ?: ''), 30)) $rec['fr'] = preg_replace('/\.html$/', '', $x); }
  elseif ($rh !== '') { $rec['ref'] = mb_substr($rh, 0, 80); foreach (ST_SEARCH as $se) if (str_contains($rh, $se)) { $rec['src'] = 'search'; break; } }
  foreach (['us' => 'utm_source', 'um' => 'utm_medium', 'uc' => 'utm_campaign'] as $k => $_) if ($x = $s($in[$k] ?? null, 60, '/^[\w .\-+%]+$/u')) $rec[$k] = $x;
} elseif ($e === 'end') {
  foreach (['dur' => 6 * 3600 * 1000, 'sc' => 100] as $k => $max) if (($x = $i($in[$k] ?? null, $max)) !== null) $rec[$k] = $x;
  foreach (['secs' => 40, 'tabs' => 20] as $k => $n) if (is_array($in[$k] ?? null)) $rec[$k] = array_values(array_filter(array_map(fn($y) => $s($y, 40), array_slice($in[$k], 0, $n))));
  if (is_array($in['out'] ?? null)) $rec['out'] = array_values(array_filter(array_map(fn($y) => is_string($y) && preg_match('~^https?://~i', $y) ? mb_substr(preg_replace('~^https?://(www\.)?~i', '', strtok($y, '?#')), 0, 160) : null, array_slice($in['out'], 0, 20))));
  if (!empty($in['lsw'])) $rec['lsw'] = 1;
  if ($x = $s($in['lang'] ?? null, 2)) $rec['lang'] = $x;
} else {
  /* inside the member area: which view is open (on every switch and once a minute while the page is in front) */
  if (!$who) $done();
  if ($x = $s($in['mv'] ?? null, 20)) $rec['mv'] = $x;
}
stat_write($rec);
$done();

/* ---------- helpers ---------- */
/** A random salt for today only; yesterday's is overwritten, so a hash can never be traced back. */
function day_salt(): string {
  $f = stats_dir() . '/.salt.json'; $d = stats_day();
  $fh = fopen($f, 'c+'); if (!$fh) return $d;
  flock($fh, LOCK_EX);
  $j = json_decode(stream_get_contents($fh) ?: '', true);
  if (($j['d'] ?? '') !== $d) { $j = ['d' => $d, 's' => bin2hex(random_bytes(16))]; ftruncate($fh, 0); rewind($fh); fwrite($fh, json_encode($j)); fflush($fh); }
  flock($fh, LOCK_UN); fclose($fh);
  return $j['s'];
}

/** [browser, OS, device] from the user-agent; tp = touch points and sw = screen width tell an iPad apart from a Mac. */
function ua_parse(string $ua, int $tp, int $sw): array {
  $br = match (true) {
    (bool)preg_match('/Edg(e|A|iOS)?\//', $ua) => 'Edge', (bool)preg_match('/OPR\/|Opera/', $ua) => 'Opera',
    str_contains($ua, 'YaBrowser') => 'Yandex', str_contains($ua, 'SamsungBrowser') => 'Samsung',
    (bool)preg_match('/Firefox\/|FxiOS/', $ua) => 'Firefox', (bool)preg_match('/Chrome\/|CriOS/', $ua) => 'Chrome',
    str_contains($ua, 'Safari/') => 'Safari', default => 'other' };
  $os = match (true) {
    str_contains($ua, 'Windows') => 'Windows', str_contains($ua, 'Android') => 'Android',
    (bool)preg_match('/iPhone|iPad|iPod/', $ua) => 'iOS', str_contains($ua, 'CrOS') => 'ChromeOS',
    str_contains($ua, 'Mac OS X') => ($tp > 1 ? 'iOS' : 'macOS'), str_contains($ua, 'Linux') => 'Linux', default => 'other' };
  $dv = match (true) {
    (bool)preg_match('/iPad|Tablet/', $ua) || ($os === 'Android' && !str_contains($ua, 'Mobile')) || ($os === 'iOS' && !preg_match('/iPhone|iPod/', $ua)) => 'tablet',
    (bool)preg_match('/Mobi|iPhone|iPod/', $ua) => 'mobile',
    $tp > 1 && $sw > 0 && $sw < 800 => 'mobile', default => 'desktop' };
  return [$br, $os, $dv];
}

/** Two-letter country code from the free DB-IP Lite table (member/geo/country.bin, built by tools/geo_build.py);
    '' when the table is missing or the address is private. The address itself is used here only and never written. */
function country_of(string $ip): string {
  $f = __DIR__ . '/geo/country.bin';
  $bin = @inet_pton($ip); if ($bin === false || !is_file($f)) return '';
  if (strlen($bin) === 16 && str_starts_with($bin, "\0\0\0\0\0\0\0\0\0\0\xff\xff")) $bin = substr($bin, 12);   /* ::ffff:1.2.3.4 */
  $fh = fopen($f, 'rb'); if (!$fh) return '';
  $h = fread($fh, 16);                       /* "NRNGEO1\0" + count v4 (uint32) + count v6 (uint32) */
  if (substr($h, 0, 7) !== 'NRNGEO1') { fclose($fh); return ''; }
  $n4 = unpack('N', substr($h, 8, 4))[1]; $n6 = unpack('N', substr($h, 12, 4))[1];
  [$len, $n, $base] = strlen($bin) === 4 ? [4, $n4, 16] : [16, $n6, 16 + $n4 * 6];
  $rec = $len + 2; $lo = 0; $hi = $n - 1; $hit = -1;
  while ($lo <= $hi) {                       /* last range whose start <= address */
    $mid = ($lo + $hi) >> 1; fseek($fh, $base + $mid * $rec);
    if (strcmp(fread($fh, $len), $bin) <= 0) { $hit = $mid; $lo = $mid + 1; } else $hi = $mid - 1;
  }
  $cc = '';
  if ($hit >= 0) { fseek($fh, $base + $hit * $rec + $len); $cc = fread($fh, 2); }
  fclose($fh);
  return preg_match('/^[A-Z]{2}$/', $cc) && $cc !== 'ZZ' ? $cc : '';
}
