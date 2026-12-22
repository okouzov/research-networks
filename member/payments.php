<?php
/* NRN BG member area — "Плащания": what the association owes its own suppliers month by month and whether it has paid.
   Operators only. Kept in nrn-storage/payments.json (outside the web root, never in git), apart from db.json.
     GET  ?a=list                                  suppliers + every monthly record
     POST ?a=supplier_save {id?, name, num, period, kind, expected, due_day, invoice, note, from, to}
     POST ?a=supplier_group {id, grp}              grp: bank | card | staff | '' (guessed from the name); touches nothing else
     POST ?a=record_save   {sup, ym, amount?, inv_no?, inv_date?, paid?, paid_on?, note?}   (only the fields sent change)
     POST ?a=paid_many     {sup, yms[], paid_on}  several months settled by one payment
     POST ?a=file_add      multipart: sup, ym, files[]   PDF / JPG / PNG up to 20 MB each, up to 10 per month
     POST ?a=file_del      {sup, ym, fid}
     GET  ?a=file&id=FID   one attached file (inline)
     POST ?a=import        {data:{suppliers[], records[]}, preview?}  bulk import (e.g. from a bank statement)
   Frequency: 1 monthly, 3 quarterly, 0 irregular (one-off purchases: an empty month is never overdue).
   A record is keyed "<supplier id>|YYYY-MM"; an empty record is removed. */
require __DIR__ . '/lib.php';

$a = $_GET['a'] ?? '';
$post = $_SERVER['REQUEST_METHOD'] === 'POST';
if ($post && ($_SERVER['HTTP_X_NRN'] ?? '') !== '1') fail('Невалидна заявка.', 'Invalid request.', 400);
$in = $post ? (json_decode(file_get_contents('php://input'), true) ?: []) : [];
need_op();

/* the starting list from the brief (table for 2026); 'from' can be changed in the directory */
const PY_SEED = [
  ['Еволинк', '', 1, 'var', null, 'абонамент', true],
  ['БИОМ', '', 3, 'fixed', 7500, 'членски внос', true],
  ['А1 – НИМ', 'C1286961', 1, 'var', null, 'Мобилни услуги – НИМ', true],
  ['А1 – Здравка', 'М4636231', 1, 'var', null, 'Мобилни услуги – НИМ – Здравка', true],
  ['А1 – Спектър', 'М4288579', 1, 'fixed', 55.84, 'Спектър', true],
  ['ИИКТ', '', 1, 'var', null, 'Ток за предходния месец', true],
  ['Нетера', '', 1, 'fixed', 681.04, 'E-Line София–Русе', true],
  ['BixBG', '', 1, 'fixed', 1200, 'абонамент', true],
  ['Заплата Тони', '', 1, 'var', null, '', false],
  ['Осигуровки и данъци (НАП)', '', 1, 'var', null, '', false],
];

function py_seed(): array {
  $s = [];
  foreach (PY_SEED as $i => [$name, $num, $period, $kind, $exp, $note, $inv])
    $s[] = ['id' => id(), 'name' => $name, 'num' => $num, 'period' => $period, 'kind' => $kind, 'expected' => $exp, 'due_day' => null,
      'invoice' => $inv, 'note' => $note, 'from' => '2026-01', 'to' => null, 'order' => $i];
  return ['suppliers' => $s, 'records' => (object)[]];
}

/** Runs $fn(&$p) on payments.json under an exclusive lock; saves only when it changed. */
function with_pay(callable $fn) {
  $fh = fopen(storage_dir() . '/payments.json', 'c+');
  if (!$fh) throw new RuntimeException('payments.json cannot be opened');
  flock($fh, LOCK_EX);
  $raw = stream_get_contents($fh);
  $p = $raw ? (json_decode($raw, true) ?: null) : null;
  $before = $p;
  if ($p === null) $p = py_seed();
  $p['records'] = (array)($p['records'] ?? []);
  try {
    $res = $fn($p);
    if ($p !== $before) {
      $save = $p; $save['records'] = (object)$p['records'];
      /* one untouched copy from before the groups were introduced (23.12.2026) */
      $bak = storage_dir() . '/payments-before-groups.json';
      if ($raw && !file_exists($bak)) @file_put_contents($bak, $raw);
      ftruncate($fh, 0); rewind($fh);
      fwrite($fh, json_encode($save, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
      fflush($fh);
    }
    return $res;
  } finally { flock($fh, LOCK_UN); fclose($fh); }
}
function py_out(array $p): never { out(['ok' => true, 'suppliers' => $p['suppliers'], 'records' => (object)$p['records'], 'years' => NRN_YEARS]); }

function py_ym(string $ym): string {
  if (!preg_match('/^(\d{4})-(0[1-9]|1[0-2])$/', $ym, $m) || !in_array((int)$m[1], NRN_YEARS, true)) fail('Невалиден месец.', 'Invalid month.');
  return $ym;
}
function py_date($d): string {
  $d = trim((string)$d); if ($d === '') return '';
  if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $d) || !checkdate((int)substr($d, 5, 2), (int)substr($d, 8, 2), (int)substr($d, 0, 4))) fail('Невалидна дата.', 'Invalid date.');
  return $d;
}
function py_amount($v): ?float {
  if ($v === null || trim((string)$v) === '') return null;
  $v = str_replace([' ', "\u{00a0}", ','], ['', '', '.'], (string)$v);
  if (!is_numeric($v) || (float)$v < 0) fail('Сумата трябва да е число (0 или повече).', 'The amount must be a number (0 or more).');
  return round((float)$v, 2);
}
function py_sup_index(array $p, string $id): int {
  foreach ($p['suppliers'] as $i => $s) if ($s['id'] === $id) return $i;
  fail('Доставчикът не е намерен.', 'Supplier not found.', 404);
}
function py_grp($v): string { $v = (string)$v; if (!in_array($v, ['', 'bank', 'card', 'staff'], true)) fail('Невалидна група.', 'Invalid group.'); return $v; }
function py_text($v, int $max): string { return mb_substr(trim(preg_replace('/\s+/u', ' ', (string)$v)), 0, $max); }
/* a record that holds nothing is dropped, so an emptied cell is really empty */
function py_empty(array $r): bool { return $r['amount'] === null && $r['inv_no'] === '' && $r['inv_date'] === '' && !$r['paid'] && $r['note'] === '' && empty($r['files']); }
const PY_BLANK = ['amount' => null, 'inv_no' => '', 'inv_date' => '', 'paid' => false, 'paid_on' => '', 'note' => '', 'files' => []];
const PY_EXT = ['pdf' => ['%PDF-', 'application/pdf'], 'jpg' => ["\xFF\xD8\xFF", 'image/jpeg'], 'jpeg' => ["\xFF\xD8\xFF", 'image/jpeg'], 'png' => ["\x89PNG", 'image/png']];
const PY_MAX_FILES = 10;
function py_dir(): string { $d = storage_dir() . '/payments'; if (!is_dir($d)) @mkdir($d, 0750, true); return $d; }

switch ($a) {
case 'list':
  py_out(with_pay(fn(&$p) => $p));

case 'supplier_save':
  if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $name = py_text($in['name'] ?? '', 120);
  if ($name === '') fail('Въведете наименование на доставчика.', 'Enter the supplier’s name.');
  $period = (int)($in['period'] ?? 1); if (!in_array($period, [0, 1, 3], true)) fail('Невалидна периодичност.', 'Invalid frequency.');
  $kind = ($in['kind'] ?? 'var') === 'fixed' ? 'fixed' : 'var';
  $exp = $kind === 'fixed' ? py_amount($in['expected'] ?? null) : null;
  if ($kind === 'fixed' && $exp === null) fail('При фиксирана сума въведете очакваната сума.', 'For a fixed amount, enter the expected amount.');
  $due = trim((string)($in['due_day'] ?? '')) === '' ? null : (int)$in['due_day'];
  if ($due !== null && ($due < 1 || $due > 31)) fail('Крайният срок е ден от месеца – от 1 до 31.', 'The due date is a day of the month, 1 to 31.');
  $from = py_ym((string)($in['from'] ?? ''));
  $to = trim((string)($in['to'] ?? '')) === '' ? null : py_ym((string)$in['to']);
  if ($to !== null && $to < $from) fail('„Активен до“ е преди „Активен от“.', '“Active until” is before “Active from”.');
  $row = ['name' => $name, 'num' => py_text($in['num'] ?? '', 60), 'period' => $period, 'kind' => $kind, 'expected' => $exp, 'due_day' => $due,
    'invoice' => !empty($in['invoice']), 'note' => py_text($in['note'] ?? '', 300), 'from' => $from, 'to' => $to];
  if (array_key_exists('grp', $in)) $row['grp'] = py_grp($in['grp']);   /* a page without the field keeps what is saved */
  $id = (string)($in['id'] ?? '');
  with_pay(function (&$p) use ($row, $id) {
    foreach ($p['suppliers'] as $s) if ($s['id'] !== $id && mb_strtolower($s['name']) === mb_strtolower($row['name'])) fail("Вече има доставчик „{$row['name']}“.", "There is already a supplier “{$row['name']}”.");
    if ($id === '') { $p['suppliers'][] = $row + ['id' => id(), 'order' => count($p['suppliers'])]; return; }
    $i = py_sup_index($p, $id); $p['suppliers'][$i] = $row + $p['suppliers'][$i];
  });
  py_out(with_pay(fn(&$p) => $p));

case 'supplier_group':
  if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $id = (string)($in['id'] ?? ''); $g = py_grp($in['grp'] ?? '');
  py_out(with_pay(function (&$p) use ($id, $g) { $p['suppliers'][py_sup_index($p, $id)]['grp'] = $g; return $p; }));

case 'record_save':
  if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $sup = (string)($in['sup'] ?? ''); $ym = py_ym((string)($in['ym'] ?? ''));
  $chg = [];
  if (array_key_exists('amount', $in)) $chg['amount'] = py_amount($in['amount']);
  if (array_key_exists('inv_no', $in)) $chg['inv_no'] = py_text($in['inv_no'], 60);
  if (array_key_exists('inv_date', $in)) $chg['inv_date'] = py_date($in['inv_date']);
  if (array_key_exists('paid', $in)) $chg['paid'] = !empty($in['paid']);
  if (array_key_exists('paid_on', $in)) $chg['paid_on'] = py_date($in['paid_on']);
  if (array_key_exists('note', $in)) $chg['note'] = py_text($in['note'], 500);
  $p = with_pay(function (&$p) use ($sup, $ym, $chg) {
    py_sup_index($p, $sup); $k = "$sup|$ym";
    $r = $chg + ($p['records'][$k] ?? []) + PY_BLANK;
    if (!$r['paid']) $r['paid_on'] = '';
    elseif ($r['paid_on'] === '') $r['paid_on'] = date('Y-m-d');
    $r['updated'] = now();
    if (py_empty($r)) unset($p['records'][$k]); else $p['records'][$k] = $r;
    return $p;
  });
  py_out($p);

case 'paid_many':
  if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $sup = (string)($in['sup'] ?? ''); $on = py_date($in['paid_on'] ?? '') ?: date('Y-m-d');
  $yms = array_map(fn($x) => py_ym((string)$x), array_slice((array)($in['yms'] ?? []), 0, 24));
  $p = with_pay(function (&$p) use ($sup, $yms, $on) {
    py_sup_index($p, $sup);
    foreach ($yms as $ym) { $k = "$sup|$ym";
      $p['records'][$k] = ['paid' => true, 'paid_on' => $on, 'updated' => now()] + ($p['records'][$k] ?? []) + PY_BLANK; }
    return $p;
  });
  py_out($p);

case 'file_add':
  if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $sup = (string)($_POST['sup'] ?? ''); $ym = py_ym((string)($_POST['ym'] ?? ''));
  $list = files_list('files');
  if (!$list) fail('Не е избран файл.', 'No file chosen.');
  foreach ($list as $f) {
    upload_error($f, NRN_INVOICE_MAX, 'файлът „' . safe_name($f['name']) . '“', 'file “' . safe_name($f['name']) . '”');
    $ext = ext_of($f['name']);
    if (!isset(PY_EXT[$ext])) fail('Разрешени са само PDF, JPG и PNG („' . safe_name($f['name']) . '“).', 'Only PDF, JPG and PNG are allowed (“' . safe_name($f['name']) . '”).');
    $magic = PY_EXT[$ext][0];
    if (@file_get_contents($f['tmp_name'], false, null, 0, strlen($magic)) !== $magic) fail('Файлът „' . safe_name($f['name']) . '“ не е истински ' . strtoupper($ext) . '.', 'The file “' . safe_name($f['name']) . '” is not a real ' . strtoupper($ext) . '.');
  }
  $p = with_pay(function (&$p) use ($sup, $ym, $list) {
    py_sup_index($p, $sup); $k = "$sup|$ym";
    $r = ($p['records'][$k] ?? []) + PY_BLANK;
    if (count($r['files']) + count($list) > PY_MAX_FILES) fail('Към един месец могат да се прикачат най-много ' . PY_MAX_FILES . ' файла.', 'At most ' . PY_MAX_FILES . ' files can be attached to one month.');
    foreach ($list as $f) {
      $ext = ext_of($f['name']); $fid = id();
      if (!move_uploaded_file($f['tmp_name'], py_dir() . "/$fid.$ext")) fail('Файлът не можа да се запише. Опитайте отново.', 'The file could not be saved. Please try again.');
      $r['files'][] = ['id' => $fid, 'name' => safe_name($f['name']), 'ext' => $ext, 'size' => (int)$f['size'], 'at' => now()];
    }
    $r['updated'] = now(); $p['records'][$k] = $r;
    return $p;
  });
  py_out($p);

case 'file_del':
  if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $sup = (string)($in['sup'] ?? ''); $ym = py_ym((string)($in['ym'] ?? '')); $fid = (string)($in['fid'] ?? '');
  $p = with_pay(function (&$p) use ($sup, $ym, $fid) {
    $k = "$sup|$ym"; $r = $p['records'][$k] ?? null; if (!$r) fail('Записът не е намерен.', 'Record not found.', 404);
    $r += PY_BLANK; $keep = [];
    foreach ($r['files'] as $f) { if ($f['id'] === $fid) @unlink(py_dir() . "/{$f['id']}.{$f['ext']}"); else $keep[] = $f; }
    $r['files'] = $keep; $r['updated'] = now();
    if (py_empty($r)) unset($p['records'][$k]); else $p['records'][$k] = $r;
    return $p;
  });
  py_out($p);

case 'file':
  $fid = (string)($_GET['id'] ?? '');
  foreach (with_pay(fn(&$p) => $p)['records'] as $r) foreach ($r['files'] ?? [] as $f)
    if ($f['id'] === $fid) send_file(py_dir() . "/{$f['id']}.{$f['ext']}", PY_EXT[$f['ext']][1], $f['name']);
  http_response_code(404); exit('Not found');

case 'import':
  /* suppliers are matched by name (new ones are added, given fields of existing ones are updated); a record's
     amount, invoice, payment and note are replaced, its files are kept. With preview the counts come back, nothing is saved. */
  if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $data = $in['data'] ?? null; $preview = !empty($in['preview']);
  if (!is_array($data) || !is_array($data['suppliers'] ?? null) || !is_array($data['records'] ?? null)) fail('Файлът не е файл за внос в „Плащания“.', 'This is not an import file for “Payments”.');
  if (count($data['records']) > 5000) fail('Твърде много записи в един файл.', 'Too many records in one file.');
  $sups = [];
  foreach ($data['suppliers'] as $x) {
    $name = py_text($x['name'] ?? '', 120); if ($name === '') fail('Доставчик без име във файла.', 'A supplier without a name in the file.');
    $row = ['name' => $name];
    if (array_key_exists('num', $x)) $row['num'] = py_text($x['num'], 60);
    if (array_key_exists('period', $x)) { $row['period'] = (int)$x['period']; if (!in_array($row['period'], [0, 1, 3], true)) fail("Невалидна периодичност при „{$name}“.", "Invalid frequency for “{$name}”."); }
    if (array_key_exists('kind', $x)) $row['kind'] = $x['kind'] === 'fixed' ? 'fixed' : 'var';
    if (array_key_exists('expected', $x)) $row['expected'] = py_amount($x['expected']);
    if (array_key_exists('invoice', $x)) $row['invoice'] = !empty($x['invoice']);
    if (array_key_exists('note', $x)) $row['note'] = py_text($x['note'], 300);
    if (array_key_exists('from', $x)) $row['from'] = py_ym((string)$x['from']);
    $sups[mb_strtolower($name)] = $row;
  }
  $recs = [];
  foreach ($data['records'] as $x) {
    $sname = py_text($x['sup'] ?? '', 120); $sn = mb_strtolower($sname); $ym = py_ym((string)($x['ym'] ?? ''));
    $r = ['amount' => py_amount($x['amount'] ?? null), 'inv_no' => py_text($x['inv_no'] ?? '', 60), 'inv_date' => py_date($x['inv_date'] ?? ''),
      'paid' => !empty($x['paid']), 'paid_on' => py_date($x['paid_on'] ?? ''), 'note' => py_text($x['note'] ?? '', 500)];
    if (!$r['paid']) $r['paid_on'] = '';
    $recs[] = [$sn, $ym, $r, $sname];
  }
  $res = with_pay(function (&$p) use ($sups, $recs, $preview) {
    $copy = $p; $n = ['sup_new' => 0, 'sup_upd' => 0, 'rec_new' => 0, 'rec_upd' => 0]; $idx = [];
    foreach ($copy['suppliers'] as $i => $s) $idx[mb_strtolower($s['name'])] = $i;
    foreach ($sups as $k => $row) {
      if (isset($idx[$k])) { $i = $idx[$k]; $new = $row + $copy['suppliers'][$i]; if ($new != $copy['suppliers'][$i]) { $copy['suppliers'][$i] = $new; $n['sup_upd']++; } continue; }
      $copy['suppliers'][] = $row + ['id' => id(), 'num' => '', 'period' => 1, 'kind' => 'var', 'expected' => null, 'due_day' => null, 'invoice' => true, 'note' => '',
        'from' => '2026-01', 'to' => null, 'order' => count($copy['suppliers'])];
      $idx[$k] = count($copy['suppliers']) - 1; $n['sup_new']++;
    }
    foreach ($recs as [$sn, $ym, $r, $sname]) {
      if (!isset($idx[$sn])) fail("Записът за {$ym} е към доставчик „{$sname}“, който го няма нито в модула, нито във файла.", "The record for {$ym} belongs to a supplier “{$sname}” that is neither in the module nor in the file.");
      $k = $copy['suppliers'][$idx[$sn]]['id'] . "|$ym"; $old = $copy['records'][$k] ?? null;
      $n[$old && !py_empty($old + PY_BLANK) ? 'rec_upd' : 'rec_new']++;
      $copy['records'][$k] = $r + ['files' => $old['files'] ?? [], 'updated' => now()];
      if (py_empty($copy['records'][$k])) unset($copy['records'][$k]);
    }
    if (!$preview) $p = $copy;
    return [$n, $copy];
  });
  [$n, $after] = $res;
  if ($preview) out(['ok' => true, 'preview' => $n]);
  out(['ok' => true, 'done' => $n, 'suppliers' => $after['suppliers'], 'records' => (object)$after['records'], 'years' => NRN_YEARS]);

default:
  fail('Непознато действие.', 'Unknown action.', 404);
}
