<?php
/* NRN BG member area — "Плащания": what the association owes its own suppliers month by month and whether it has paid.
   Operators only. Kept in nrn-storage/payments.json (outside the web root, never in git), apart from db.json.
     GET  ?a=list                                  suppliers + every monthly record
     POST ?a=supplier_save {id?, name, num, period, kind, expected, due_day, invoice, note, from, to}
     POST ?a=record_save   {sup, ym, amount?, inv_no?, inv_date?, paid?, paid_on?, note?}   (only the fields sent change)
     POST ?a=paid_many     {sup, yms[], paid_on}  several months settled by one payment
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
function py_text($v, int $max): string { return mb_substr(trim(preg_replace('/\s+/u', ' ', (string)$v)), 0, $max); }
/* a record that holds nothing is dropped, so an emptied cell is really empty */
function py_empty(array $r): bool { return $r['amount'] === null && $r['inv_no'] === '' && $r['inv_date'] === '' && !$r['paid'] && $r['note'] === ''; }

switch ($a) {
case 'list':
  py_out(with_pay(fn(&$p) => $p));

case 'supplier_save':
  if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $name = py_text($in['name'] ?? '', 120);
  if ($name === '') fail('Въведете наименование на доставчика.', 'Enter the supplier’s name.');
  $period = (int)($in['period'] ?? 1); if (!in_array($period, [1, 3], true)) fail('Невалидна периодичност.', 'Invalid frequency.');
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
  $id = (string)($in['id'] ?? '');
  with_pay(function (&$p) use ($row, $id) {
    foreach ($p['suppliers'] as $s) if ($s['id'] !== $id && mb_strtolower($s['name']) === mb_strtolower($row['name'])) fail("Вече има доставчик „{$row['name']}“.", "There is already a supplier “{$row['name']}”.");
    if ($id === '') { $p['suppliers'][] = $row + ['id' => id(), 'order' => count($p['suppliers'])]; return; }
    $i = py_sup_index($p, $id); $p['suppliers'][$i] = $row + $p['suppliers'][$i];
  });
  py_out(with_pay(fn(&$p) => $p));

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
    $r = $chg + ($p['records'][$k] ?? []) + ['amount' => null, 'inv_no' => '', 'inv_date' => '', 'paid' => false, 'paid_on' => '', 'note' => ''];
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
      $p['records'][$k] = ['paid' => true, 'paid_on' => $on, 'updated' => now()] + ($p['records'][$k] ?? []) + ['amount' => null, 'inv_no' => '', 'inv_date' => '', 'note' => '']; }
    return $p;
  });
  py_out($p);

default:
  fail('Непознато действие.', 'Unknown action.', 404);
}
