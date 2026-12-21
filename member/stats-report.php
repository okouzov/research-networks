<?php
/* NRN BG — visit statistics: the operators' dashboards and the yearly archive (stages 2–4).
   Included by member/stats.php only (never opened directly):
     GET  ?a=site&from=YYYY-MM-DD&to=YYYY-MM-DD      "Сайт": totals, the same for the period before, series, pages, sections,
                                                     countries, browsers, sources, outside links, weekday × hour …
     GET  ?a=members&from=…&to=…                     "Сдружители": per member organisation sign-ins, sessions, time per view,
                                                     invoices opened, requests, failed sign-ins, alerts
     GET  ?a=archive_get&m=YYYY-MM                   download one monthly archive (ZIP)
     POST ?a=archive_del {m}                         delete one archive from the server after it was downloaded
   Raw events are kept 12 months. Older months are packed into stats/archive/Statistika_YYYY-MM.zip (the raw files
   + an Excel workbook) the first time an operator opens the dashboard after that, and removed from the raw data.
   The public site's daily totals (stats/agg/YYYY-MM-DD.json: anonymous numbers only) are kept without a limit,
   so long trends stay visible after the raw data is archived. */
if (!defined('NRN_STATS')) { http_response_code(404); exit; }

const ST_AGG_VER = 1;
const ST_VISIT_GAP = 1800;      /* a new visit after 30 minutes without a page view */
const ST_SOCIAL = ['facebook', 'fb.', 'instagram', 'linkedin', 'lnkd.in', 't.co', 'twitter', 'x.com', 'youtube', 'reddit', 'tiktok', 'pinterest', 'vk.com', 'threads'];

function st_days(): array {
  $d = array_map(fn($f) => basename($f, '.jsonl'), glob(stats_dir() . '/????-??-??.jsonl') ?: []);
  sort($d); return $d;
}
function st_lines(string $day): array {
  $f = stats_dir() . "/$day.jsonl"; $out = [];
  if (is_file($f)) foreach (file($f, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $l) { $r = json_decode($l, true); if ($r) $out[] = $r; }
  return $out;
}
function st_range(): array {
  $re = '/^\d{4}-\d{2}-\d{2}$/'; $today = stats_day();
  $to = preg_match($re, $_GET['to'] ?? '') ? $_GET['to'] : $today;
  $from = preg_match($re, $_GET['from'] ?? '') ? $_GET['from'] : $to;
  if ($from > $to) [$from, $to] = [$to, $from];
  return [$from, $to];
}
function st_each_day(string $from, string $to): array {
  $out = []; $d = new DateTime($from); $end = new DateTime($to);
  for ($i = 0; $d <= $end && $i < 4000; $i++, $d->modify('+1 day')) $out[] = $d->format('Y-m-d');
  return $out;
}
function inc(&$a, $k, $n = 1): void { $a ??= []; if ($k === null || $k === '') return; $a[$k] = ($a[$k] ?? 0) + $n; }

/* ---------- "Сайт": one day's totals ---------- */
/** The public site's totals for one day; days before today are computed once and kept in stats/agg. */
function day_agg(string $day): array {
  $cache = stats_dir() . "/agg/$day.json"; $past = $day < stats_day();
  if ($past && is_file($cache)) { $c = json_decode(file_get_contents($cache), true); if (($c['ver'] ?? 0) === ST_AGG_VER) return $c; }
  $raw = is_file(stats_dir() . "/$day.jsonl");
  $a = day_compute(st_lines($day), $day);
  if ($past && $raw) { if (!is_dir(dirname($cache))) @mkdir(dirname($cache), 0750, true); @file_put_contents($cache, json_encode($a, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX); }
  return $a;
}
function day_compute(array $lines, string $day): array {
  $starts = []; $ends = []; $test = [];
  foreach ($lines as $r) {
    if ($r['e'] === 'start' && isset($r['u'])) { $starts[$r['v']] = $r; if (($r['us'] ?? '') === 'test' || ($r['uc'] ?? '') === 'test') $test[$r['u']] = 1; }
    elseif ($r['e'] === 'end') $ends[$r['v']] = $r;     /* the last one counts: it carries the whole time on the page */
  }
  $A = ['ver' => ST_AGG_VER, 'day' => $day, 'views' => 0, 'visitors' => 0, 'visits' => 0, 'bounces' => 0, 'vdur' => 0, 'returning' => 0,
    'mviews' => 0, 'mvisitors' => 0, 'lsw' => 0, 'hours' => array_fill(0, 24, 0),
    'pages' => [], 'secs' => [], 'cc' => [], 'ccu' => [], 'br' => [], 'os' => [], 'dv' => [], 'lang' => [], 'bl' => [], 'th' => [],
    'src' => [], 'ref' => [], 'camp' => [], 'out' => [], 'test' => count($test)];
  $byU = []; $mem = [];
  foreach ($starts as $v => $s) {
    if (isset($test[$s['u']])) continue;
    $e = $ends[$v] ?? null; $dur = $e['dur'] ?? null;
    if ($dur !== null && $dur < 1000) continue;            /* under a second: not really seen */
    $s['dur'] = $dur; $s['end'] = $e; $byU[$s['u']][] = $s;
  }
  foreach ($byU as $u => $list) {
    usort($list, fn($x, $y) => $x['ts'] <=> $y['ts']);
    $f = $list[0];
    $A['visitors']++;
    foreach (['br', 'os', 'dv'] as $k) inc($A[$k], $f[$k] ?? 'other');
    inc($A['bl'], substr($f['bl'] ?? '', 0, 2) ?: '?');
    if (!empty($f['c'])) inc($A['ccu'], $f['c']);
    /* visits: page views of one visitor less than 30 minutes apart */
    $visits = []; $last = -1e9;
    foreach ($list as $s) { if ($s['ts'] - $last > ST_VISIT_GAP) $visits[] = []; $visits[count($visits) - 1][] = $s; $last = $s['ts'] + intdiv((int)($s['dur'] ?? 0), 1000); }
    if (count($visits) > 1) $A['returning']++;
    foreach ($visits as $vs) {
      $A['visits']++; if (count($vs) === 1) $A['bounces']++;
      $A['vdur'] += array_sum(array_map(fn($s) => (int)($s['dur'] ?? 0), $vs));
      $first = $vs[0]; $lastv = $vs[count($vs) - 1];
      inc($A['pages'][$first['p']], 'en'); inc($A['pages'][$lastv['p']], 'ex');
      /* where the visit came from: campaign, search engine, social network, another site, or typed in / bookmark */
      $ref = $first['ref'] ?? '';
      if (!empty($first['uc']) || !empty($first['us'])) { inc($A['src'], 'camp'); inc($A['camp'], ($first['uc'] ?? '') ?: $first['us']); }
      elseif (($first['src'] ?? '') === 'search') { inc($A['src'], 'search'); inc($A['ref'], $ref); }
      elseif ($ref !== '' && array_filter(ST_SOCIAL, fn($x) => str_contains($ref, $x))) { inc($A['src'], 'social'); inc($A['ref'], $ref); }
      elseif ($ref !== '') { inc($A['src'], 'ref'); inc($A['ref'], $ref); }
      else inc($A['src'], 'direct');
    }
    foreach ($list as $s) {
      $p = $s['p']; $e = $s['end'];
      $A['views']++;
      $h = (int)(new DateTime('@' . $s['ts']))->setTimezone(new DateTimeZone(NRN_STATS_TZ))->format('G'); $A['hours'][$h]++;
      inc($A['pages'][$p], 'v'); $A['pages'][$p]['u'][$u] = 1;
      if ($s['dur'] !== null) { inc($A['pages'][$p], 'd', $s['dur']); inc($A['pages'][$p], 'n'); }
      if (isset($e['sc'])) { inc($A['pages'][$p], 's', $e['sc']); inc($A['pages'][$p], 'sn'); }
      foreach (($e['secs'] ?? []) as $sec) inc($A['secs'][$p], $sec);
      foreach (($e['out'] ?? []) as $o) inc($A['out'], $o);
      if (!empty($e['lsw'])) $A['lsw']++;
      inc($A['lang'], $s['lang'] ?? '?'); inc($A['th'], $s['th'] ?? 'dark');
      if (!empty($s['c'])) inc($A['cc'], $s['c']);
      if (!empty($s['m'])) { $A['mviews']++; $mem[$s['m']] = 1; }
    }
  }
  foreach ($A['pages'] as &$pg) $pg['u'] = count($pg['u'] ?? []); unset($pg);
  $A['mvisitors'] = count($mem);
  return $A;
}
/** Adds day totals together (visitors are counted per day: across days the same person cannot be recognised). */
function agg_merge(array $days): array {
  $T = ['views' => 0, 'visitors' => 0, 'visits' => 0, 'bounces' => 0, 'vdur' => 0, 'returning' => 0, 'mviews' => 0, 'mvisitors' => 0, 'lsw' => 0, 'test' => 0,
    'hours' => array_fill(0, 24, 0), 'week' => array_fill(0, 7, array_fill(0, 24, 0)), 'pages' => [], 'secs' => [], 'series' => []];
  foreach (['cc', 'ccu', 'br', 'os', 'dv', 'lang', 'bl', 'th', 'src', 'ref', 'camp', 'out'] as $k) $T[$k] = [];
  foreach ($days as $A) {
    foreach (['views', 'visitors', 'visits', 'bounces', 'vdur', 'returning', 'mviews', 'mvisitors', 'lsw', 'test'] as $k) $T[$k] += $A[$k] ?? 0;
    $wd = (int)(new DateTime($A['day']))->format('N') - 1;
    foreach ($A['hours'] as $h => $n) { $T['hours'][$h] += $n; $T['week'][$wd][$h] += $n; }
    foreach (['cc', 'ccu', 'br', 'os', 'dv', 'lang', 'bl', 'th', 'src', 'ref', 'camp', 'out'] as $k) foreach ($A[$k] ?? [] as $x => $n) inc($T[$k], $x, $n);
    foreach ($A['pages'] as $p => $pg) foreach ($pg as $x => $n) inc($T['pages'][$p], $x, $n);
    foreach ($A['secs'] as $p => $ss) foreach ($ss as $x => $n) inc($T['secs'][$p], $x, $n);
    $T['series'][] = ['d' => $A['day'], 'v' => $A['views'], 'u' => $A['visitors'], 'vi' => $A['visits']];
  }
  foreach (['cc', 'ccu', 'br', 'os', 'dv', 'lang', 'bl', 'th', 'src', 'ref', 'camp', 'out'] as $k) arsort($T[$k]);
  $T['ref'] = array_slice($T['ref'], 0, 30, true); $T['out'] = array_slice($T['out'], 0, 40, true); $T['camp'] = array_slice($T['camp'], 0, 20, true);
  return $T;
}
function kpi(array $T): array {
  return ['views' => $T['views'], 'visitors' => $T['visitors'], 'visits' => $T['visits'],
    'avg' => $T['visits'] ? round($T['vdur'] / $T['visits'] / 1000) : 0, 'bounce' => $T['visits'] ? round($T['bounces'] / $T['visits'] * 100, 1) : 0,
    'mviews' => $T['mviews'], 'returning' => $T['returning']];
}

/* ---------- "Сдружители" ---------- */
function members_report(string $from, string $to): array {
  $db = read_db();
  $orgs = []; foreach ($db['orgs'] as $o) if (($o['rep']['email'] ?? '') !== '') $orgs[$o['id']] = ['id' => $o['id'], 'name' => $o['name'], 'locked' => org_locked($o)];
  $all = st_days(); $lastLogin = []; $S = []; $fails = []; $alerts = [];
  $R = []; foreach ($orgs as $id => $_) $R[$id] = ['logins' => 0, 'fails' => 0, 'time' => 0, 'sessions' => 0, 'inv' => 0, 'tickets' => 0, 'changes' => 0, 'pub' => 0, 'pubt' => 0, 'views' => [], 'pages' => []];
  foreach ($all as $day) {
    $in = $day >= $from && $day <= $to; $starts = [];
    foreach (st_lines($day) as $r) {
      $m = $r['m'] ?? null;
      if ($r['e'] === 'login' && $m) $lastLogin[$m] = max($lastLogin[$m] ?? 0, $r['ts']);
      if (!$in) continue;
      if ($r['e'] === 'fail') {
        $em = $r['em'] ?? '?'; $fails[] = ['ts' => $r['ts'], 'em' => $em, 'm' => $m];
        inc($alerts, $day . '|' . $em); if ($m && isset($R[$m])) $R[$m]['fails']++;
        continue;
      }
      if (!$m || !isset($R[$m])) continue;
      $sid = $r['sid'] ?? 'x';
      $k = $m . '|' . $sid;
      if (!isset($S[$k])) $S[$k] = ['m' => $m, 'start' => $r['ts'], 'end' => $r['ts'], 'ev' => [], 'views' => [], 'acts' => [], 'pages' => [], 'login' => false];
      $s = &$S[$k];
      $s['end'] = max($s['end'], $r['ts']);
      if ($r['e'] === 'login') { $s['login'] = true; $R[$m]['logins']++; }
      if (in_array($r['e'], ['mv', 'beat'], true)) $s['ev'][] = [$r['ts'], $r['mv'] ?? '?'];
      if ($r['e'] === 'act') {
        $s['acts'][] = array_intersect_key($r, array_flip(['ts', 'act', 'inv', 'type']));
        if ($r['act'] === 'invoice') $R[$m]['inv']++; elseif ($r['act'] === 'ticket') $R[$m]['tickets']++; else $R[$m]['changes']++;
      }
      if ($r['e'] === 'start' && $r['p'] !== 'member') { $starts[$r['v']] = count($s['pages']); $s['pages'][] = ['ts' => $r['ts'], 'p' => $r['p'], 'dur' => null]; $s['_v'][$r['v']] = count($s['pages']) - 1; }
      if ($r['e'] === 'end' && isset($s['_v'][$r['v']]) && isset($r['dur'])) $s['pages'][$s['_v'][$r['v']]]['dur'] = $r['dur'];
      unset($s);
    }
  }
  /* time per member view: the gap to the next event of the session (at most 2 minutes, beats come every minute) */
  $sessions = [];
  foreach ($S as $s) {
    $ev = $s['ev']; usort($ev, fn($a, $b) => $a[0] <=> $b[0]);
    $views = [];
    foreach ($ev as $i => [$t, $v]) { $next = $ev[$i + 1][0] ?? ($t + 30); inc($views, $v, min(120, max(0, $next - $t))); }
    $pt = 0; foreach ($s['pages'] as $p) { $pt += intdiv((int)($p['dur'] ?? 0), 1000); }
    $time = array_sum($views) + $pt;
    if (!$s['login'] && !$views && !$s['pages'] && !$s['acts']) continue;
    $m = $s['m']; $R[$m]['sessions']++; $R[$m]['time'] += $time; $R[$m]['pub'] += count($s['pages']); $R[$m]['pubt'] += $pt;
    foreach ($views as $v => $n) inc($R[$m]['views'], $v, $n);
    foreach ($s['pages'] as $p) inc($R[$m]['pages'], $p['p'], intdiv((int)($p['dur'] ?? 0), 1000) ?: 0);
    $sessions[] = ['m' => $m, 'start' => $s['start'], 'end' => $s['end'], 'time' => $time, 'views' => $views,
      'pages' => array_map(fn($p) => ['p' => $p['p'], 'dur' => $p['dur'] === null ? null : intdiv($p['dur'], 1000)], $s['pages']), 'acts' => $s['acts']];
  }
  usort($sessions, fn($a, $b) => $b['start'] <=> $a['start']);
  $al = []; foreach ($alerts as $k => $n) if ($n >= 5) { [$d, $em] = explode('|', $k, 2); $al[] = ['day' => $d, 'em' => $em, 'n' => $n]; }
  $list = [];
  foreach ($orgs as $id => $o) $list[] = $o + $R[$id] + ['last' => $lastLogin[$id] ?? null];
  return ['orgs' => $list, 'sessions' => array_slice($sessions, 0, 2000), 'fails' => array_slice(array_reverse($fails), 0, 500), 'alerts' => $al, 'since' => $all[0] ?? null];
}

/* ---------- archive (raw events older than 12 months) ---------- */
function archive_dir(): string { $d = stats_dir() . '/archive'; if (!is_dir($d)) @mkdir($d, 0750, true); return $d; }
function archive_list(): array {
  $l = [];
  foreach (glob(archive_dir() . '/Statistika_????-??.zip') ?: [] as $f) $l[] = ['m' => substr(basename($f, '.zip'), -7), 'size' => filesize($f)];
  return $l;
}
/** Packs every month older than the last 12 into its own ZIP; runs when an operator opens the dashboard. */
function archive_run(): void {
  if (!class_exists('ZipArchive')) return;
  $cut = (new DateTime('first day of this month', new DateTimeZone(NRN_STATS_TZ)))->modify('-12 months')->format('Y-m-d');
  $byMonth = []; foreach (st_days() as $d) if ($d < $cut) $byMonth[substr($d, 0, 7)][] = $d;
  if (!$byMonth) return;
  $db = read_db(); $orgs = array_column($db['orgs'], 'name', 'id');
  foreach ($byMonth as $ym => $days) {
    $zipPath = archive_dir() . "/Statistika_$ym.zip"; $tmp = $zipPath . '.tmp';
    $z = new ZipArchive(); if ($z->open($tmp, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) continue;
    $daily = [['Ден', 'Прегледи', 'Посетители', 'Посещения', 'Ср. време на посещение (с)', 'Отпадане %', 'Прегледи от сдружители']];
    $mev = [['Дата и час', 'Сдружител', 'Събитие', 'Подробности']];
    foreach ($days as $d) {
      $A = day_agg($d); $k = kpi(agg_merge([$A]));
      $daily[] = [$d, $k['views'], $k['visitors'], $k['visits'], $k['avg'], $k['bounce'], $k['mviews']];
      foreach (st_lines($d) as $r) {
        if (!in_array($r['e'], ['login', 'logout', 'fail', 'mv', 'act'], true) || ($r['e'] !== 'fail' && empty($r['m']))) continue;
        $when = (new DateTime('@' . $r['ts']))->setTimezone(new DateTimeZone(NRN_STATS_TZ))->format('Y-m-d H:i');
        $det = $r['mv'] ?? ($r['act'] ?? '') . (isset($r['inv']) ? ' ' . $r['inv'] : '') . (isset($r['type']) ? ' ' . $r['type'] : '') . (isset($r['em']) ? $r['em'] : '');
        $mev[] = [$when, isset($r['m']) ? ($orgs[$r['m']] ?? $r['m']) : '', $r['e'], trim($det)];
      }
      $z->addFile(stats_dir() . "/$d.jsonl", "raw/$d.jsonl");
    }
    $z->addFromString("Statistika_$ym.xlsx", xlsx_book([['name' => 'По дни', 'rows' => $daily, 'cols' => [12, 11, 12, 11, 24, 12, 22]], ['name' => 'Сдружители', 'rows' => $mev, 'cols' => [17, 46, 10, 30]]]));
    $z->addFromString('README.txt', "Статистика на nrn-bg.net за $ym.\r\nraw/*.jsonl – суровите записи, по един ред JSON за всяко събитие (без IP адреси).\r\nStatistika_$ym.xlsx – дневни обобщения и активността на сдружителите.\r\nДържавите: IP Geolocation by DB-IP (CC BY 4.0).\r\n");
    if (!$z->close()) { @unlink($tmp); continue; }
    rename($tmp, $zipPath);
    foreach ($days as $d) @unlink(stats_dir() . "/$d.jsonl");
  }
}
/** A minimal .xlsx with inline strings (row 1 bold, frozen). */
function xlsx_book(array $sheets): string {
  $x = fn($s) => htmlspecialchars(preg_replace('/[\x00-\x08\x0b\x0c\x0e-\x1f]/', '', (string)$s), ENT_XML1 | ENT_QUOTES, 'UTF-8');
  $col = fn($i) => ($i >= 26 ? chr(64 + intdiv($i, 26)) : '') . chr(65 + $i % 26);
  $tmp = tempnam(sys_get_temp_dir(), 'xl'); $z = new ZipArchive(); $z->open($tmp, ZipArchive::OVERWRITE);
  $ct = ''; $wb = ''; $rel = '';
  foreach ($sheets as $i => $sh) {
    $n = $i + 1; $rows = '';
    foreach ($sh['rows'] as $ri => $r) {
      $rows .= '<row r="' . ($ri + 1) . '">';
      foreach ($r as $ci => $c) { $ref = $col($ci) . ($ri + 1); $st = $ri === 0 ? ' s="1"' : '';
        $rows .= is_int($c) || is_float($c) ? "<c r=\"$ref\"$st><v>$c</v></c>" : "<c r=\"$ref\"$st t=\"inlineStr\"><is><t xml:space=\"preserve\">" . $x($c) . '</t></is></c>'; }
      $rows .= '</row>';
    }
    $cols = ''; foreach ($sh['cols'] as $ci => $w) $cols .= '<col min="' . ($ci + 1) . '" max="' . ($ci + 1) . "\" width=\"$w\" customWidth=\"1\"/>";
    $z->addFromString("xl/worksheets/sheet$n.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' . $cols . '</cols><sheetData>' . $rows . '</sheetData></worksheet>');
    $ct .= "<Override PartName=\"/xl/worksheets/sheet$n.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>";
    $wb .= '<sheet name="' . $x($sh['name']) . "\" sheetId=\"$n\" r:id=\"rId$n\"/>";
    $rel .= "<Relationship Id=\"rId$n\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet$n.xml\"/>";
  }
  $k = count($sheets) + 1;
  $z->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' . $ct . '</Types>');
  $z->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  $z->addFromString('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' . $wb . '</sheets></workbook>');
  $z->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' . $rel . "<Relationship Id=\"rId$k\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>");
  $z->addFromString('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  $z->close(); $bin = file_get_contents($tmp); @unlink($tmp);
  return $bin;
}

/* ---------- actions ---------- */
need_op();
switch ($a) {
case 'site':
  archive_run();
  [$from, $to] = st_range();
  $days = st_each_day($from, $to);
  $n = count($days);
  $prev = st_each_day((new DateTime($from))->modify("-$n days")->format('Y-m-d'), (new DateTime($from))->modify('-1 day')->format('Y-m-d'));
  $T = agg_merge(array_map('day_agg', $days));
  $P = agg_merge(array_map('day_agg', $prev));
  /* "now": anyone with a page opened in the last 5 minutes (today's raw data) */
  $now = []; $t5 = time() - 300;
  foreach (st_lines(stats_day()) as $r) if ($r['ts'] >= $t5 && in_array($r['e'], ['start', 'beat', 'mv'], true)) $now[$r['u'] ?? ($r['sid'] ?? '')] = 1;
  $T['kpi'] = kpi($T); $T['prev'] = kpi($P); $T['now'] = count($now);
  $T['hourly'] = $n === 1; $T['from'] = $from; $T['to'] = $to;
  $all = st_days(); $aggs = glob(stats_dir() . '/agg/????-??-??.json') ?: [];
  $cands = array_merge($all ? [$all[0]] : [], $aggs ? [basename(min($aggs), '.json')] : []);
  $first = $cands ? min($cands) : null;
  $T['since'] = $first; $T['archives'] = archive_list(); $T['zip'] = class_exists('ZipArchive');
  out(['ok' => true] + $T);

case 'members':
  [$from, $to] = st_range();
  out(['ok' => true, 'from' => $from, 'to' => $to] + members_report($from, $to));

case 'archive_get':
  $m = $_GET['m'] ?? ''; if (!preg_match('/^\d{4}-\d{2}$/', $m)) { http_response_code(404); exit; }
  send_file(archive_dir() . "/Statistika_$m.zip", 'application/zip', "Statistika_$m.zip", false);

case 'archive_del':
  if ($_SERVER['REQUEST_METHOD'] !== 'POST' || ($_SERVER['HTTP_X_NRN'] ?? '') !== '1') fail('Невалидна заявка.', 'Invalid request.');
  $in = json_decode(file_get_contents('php://input'), true) ?: [];
  $m = $in['m'] ?? ''; if (!preg_match('/^\d{4}-\d{2}$/', $m)) fail('Невалиден месец.', 'Invalid month.');
  @unlink(archive_dir() . "/Statistika_$m.zip");
  out(['ok' => true, 'archives' => archive_list()]);
}
fail('Непознато действие.', 'Unknown action.', 404);
