<?php
/* NRN BG member area — JSON API.  GET ?a=…  |  POST ?a=… (header X-NRN: 1, form-data or JSON body). */
require __DIR__ . '/lib.php';

$a = $_GET['a'] ?? '';
$post = $_SERVER['REQUEST_METHOD'] === 'POST';
if ($post && ($_SERVER['HTTP_X_NRN'] ?? '') !== '1') fail('Невалидна заявка.', 'Invalid request.', 400);
$in = $_POST;
if ($post && str_contains($_SERVER['CONTENT_TYPE'] ?? '', 'application/json')) $in = json_decode(file_get_contents('php://input'), true) ?: [];
/* a request larger than post_max_size arrives with empty $_POST/$_FILES */
if ($post && empty($_POST) && empty($_FILES) && (int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 0 && !str_contains($_SERVER['CONTENT_TYPE'] ?? '', 'json'))
  fail('Файловете са твърде големи за едно изпращане.', 'The files are too large for one submission.', 413);

function profile_of(array $db, array $w): array {
  if ($w['kind'] === 'op') {
    foreach ($db['users'] as $u) if ($u['id'] === $w['id']) return ['kind' => 'op', 'name' => $u['name'], 'email' => $u['email'], 'phone' => $u['phone'] ?? '', 'photo' => (bool)$u['photo'], 'org' => null];
  } else {
    $i = org_index($db, $w['id']);
    if ($i !== null) { $o = $db['orgs'][$i]; return ['kind' => 'member', 'name' => $o['rep']['name'], 'email' => $o['rep']['email'], 'photo' => (bool)$o['rep']['photo'], 'phone' => $o['rep']['phone'] ?? '', 'org' => $o['name'], 'fee' => $o['fee'], 'period' => (int)($o['period'] ?? 1) ?: 1, 'details' => org_details($o)]; }
  }
  return [];
}
/* an invoice covers $months calendar months from $month (1 = month, 3 = quarter, 6 = half-year); older invoices have no 'months' and cover one month */
function inv_months(array $v): int { return (int)($v['months'] ?? 1) ?: 1; }
function inv_covers(array $v): array { return range($v['month'], $v['month'] + inv_months($v) - 1); }
/* the month whose tile shows the invoice itself: 'at' when an operator has moved it, otherwise the middle month of a quarter and the first month of any other period */
function inv_at(array $v): int { $at = (int)($v['at'] ?? 0); return in_array($at, inv_covers($v), true) ? $at : $v['month'] + (inv_months($v) === 3 ? 1 : 0); }
const NRN_PERIOD_NAMES = [1 => ['месечно', 'monthly'], 3 => ['тримесечно', 'quarterly'], 6 => ['шестмесечно', 'half-yearly'], 12 => ['годишно', 'yearly']];
const NRN_MONTHS_BG = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];
const NRN_MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function inv_label(array $v, string $lang): string {
  $m = $lang === 'bg' ? NRN_MONTHS_BG : NRN_MONTHS_EN; $n = inv_months($v);
  return $n === 1 ? $m[$v['month'] - 1] . ' ' . $v['year'] : $m[$v['month'] - 1] . ' – ' . $m[$v['month'] + $n - 2] . ' ' . $v['year'];
}
/* organisation data kept with each member: BULSTAT, address, manager (МОЛ), IBAN, finance contacts */
function org_details(array $o): array {
  $d = $o['details'] ?? [];
  return ['bulstat' => $d['bulstat'] ?? '', 'address' => $d['address'] ?? '', 'mol' => $d['mol'] ?? '', 'iban' => $d['iban'] ?? '', 'finance' => $d['finance'] ?? []];
}
function iban_ok(string $iban): bool {
  if (!preg_match('/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/', $iban)) return false;
  $r = substr($iban, 4) . substr($iban, 0, 4); $n = '';
  foreach (str_split($r) as $c) $n .= ctype_alpha($c) ? (string)(ord($c) - 55) : $c;
  $m = 0; foreach (str_split($n) as $c) $m = ($m * 10 + (int)$c) % 97;
  return $m === 1;
}
function details_in($raw): array {
  if (is_string($raw)) $raw = json_decode($raw, true);
  if (!is_array($raw)) fail('Невалидни данни за организацията.', 'Invalid organisation data.');
  $t = fn($k, $n) => mb_substr(trim((string)($raw[$k] ?? '')), 0, $n);
  $bulstat = strtoupper(preg_replace('/\s+/', '', $t('bulstat', 20)));
  if ($bulstat !== '' && !preg_match('/^(BG)?(\d{9}|\d{13})$/', $bulstat)) fail('БУЛСТАТ/ЕИК трябва да е 9 или 13 цифри (по желание с „BG“ отпред).', 'BULSTAT/UIC must be 9 or 13 digits (optionally prefixed with “BG”).');
  $iban = strtoupper(preg_replace('/\s+/', '', $t('iban', 50)));
  if ($iban !== '' && !iban_ok($iban)) fail('Банковата сметка (IBAN) не е валидна — проверете я отново.', 'The bank account (IBAN) is not valid — please check it.');
  $fin = [];
  foreach (array_slice(is_array($raw['finance'] ?? null) ? $raw['finance'] : [], 0, 6) as $f) {
    $n = mb_substr(trim((string)($f['name'] ?? '')), 0, 120); $e = mb_substr(trim((string)($f['email'] ?? '')), 0, 160);
    if ($n === '' && $e === '') continue;
    if ($e !== '' && !filter_var($e, FILTER_VALIDATE_EMAIL)) fail('Имейлът „' . $e . '“ на лице за финансовата отчетност не е валиден.', 'The e-mail “' . $e . '” of a finance contact is not valid.');
    $fin[] = ['name' => $n, 'email' => $e];
  }
  return ['bulstat' => $bulstat, 'address' => $t('address', 300), 'mol' => $t('mol', 120), 'iban' => $iban, 'finance' => $fin];
}
function phone_in($v): string {
  $p = mb_substr(trim((string)$v), 0, 40);
  if ($p !== '' && !preg_match('/^[+0-9 ()\/-]{5,40}$/', $p)) fail('Телефонът може да съдържа само цифри, интервали и знаците + ( ) - /.', 'The phone may contain only digits, spaces and + ( ) - /.');
  return $p;
}
function inv_public(array $v): array { return ['id' => $v['id'], 'org' => $v['org'], 'year' => $v['year'], 'month' => $v['month'], 'months' => inv_months($v), 'at' => inv_at($v), 'amount' => $v['amount'], 'paid' => $v['paid'], 'name' => $v['name']]; }
function invoices_for(array $db, string $org): array {
  $l = array_values(array_map('inv_public', array_filter($db['invoices'], fn($v) => $v['org'] === $org)));
  usort($l, fn($x, $y) => [$x['year'], $x['month']] <=> [$y['year'], $y['month']]);
  return $l;
}
function totals(array $list): array {
  $issued = 0; $paid = 0;
  foreach ($list as $v) { $issued += $v['amount']; if ($v['paid']) $paid += $v['amount']; }
  return ['issued' => round($issued, 2), 'paid' => round($paid, 2), 'due' => round($issued - $paid, 2)];
}
function del_file(string $rel): void { $p = storage_dir() . '/' . $rel; if ($rel && is_file($p)) @unlink($p); }

try {
switch ($a) {

/* ---------- session ---------- */
case 'login':
  if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $email = trim($in['email'] ?? ''); $pass = (string)($in['pass'] ?? '');
  $db = read_db(); $acc = find_account($db, $email);
  $hash = $acc ? ($acc['kind'] === 'op' ? $db['users'][$acc['i']]['pass'] : $db['orgs'][$acc['i']]['rep']['pass']) : null;
  if (!$acc || !$hash || !password_verify($pass, $hash)) {
    if (($acc['kind'] ?? '') !== 'op' && !is_op_device() && $email !== '') stat_write(['e' => 'fail', 'em' => mb_substr(lc($email), 0, 80)] + ($acc ? ['m' => $acc['id']] : []));
    usleep(600000); fail('Грешен имейл или парола.', 'Wrong e-mail or password.', 401); }
  if ($acc['kind'] === 'member' && org_locked($db['orgs'][$acc['i']])) fail(NRN_LOCKED_BG, NRN_LOCKED_EN, 403);
  start_session(); session_regenerate_id(true);
  $_SESSION['who'] = ['kind' => $acc['kind'], 'id' => $acc['id']];
  $prev = null;
  if ($acc['kind'] === 'op') {
    mark_op_device();
    /* operators are told when they last signed in (a quick check that nobody else used the account) */
    $prev = with_db(function (&$db) use ($acc) { foreach ($db['users'] as &$u) if ($u['id'] === $acc['id']) { $p = $u['last_login'] ?? null; $u['last_login'] = now(); return $p; } return null; });
  } else stat_member($_SESSION['who'], 'login');
  out(['ok' => true, 'me' => profile_of($db, $_SESSION['who'])] + ($acc['kind'] === 'op' ? ['prev_login' => $prev] : []));

case 'logout':
  start_session(); if ($w = who()) stat_member($w, 'logout'); $_SESSION = []; session_destroy(); out(['ok' => true]);

case 'me':
  $w = who(); if (!$w) out(['ok' => true, 'me' => null]);
  $db = read_db(); $p = profile_of($db, $w);
  if ($p && $w['kind'] === 'member' && org_locked($db['orgs'][org_index($db, $w['id'])])) $p = null;
  if (!$p) { start_session(); $_SESSION = []; out(['ok' => true, 'me' => null]); }
  if ($w['kind'] === 'op') mark_op_device();
  out(['ok' => true, 'me' => $p, 'years' => NRN_YEARS]);

/* ---------- own profile ---------- */
case 'profile':
  $w = need_login(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $name = mb_substr(trim($in['name'] ?? ''), 0, 120); $phone = phone_in($in['phone'] ?? '');
  $photo = $_FILES['photo'] ?? null; $photoRel = null;
  if ($photo && $photo['error'] !== UPLOAD_ERR_NO_FILE) {
    upload_error($photo, NRN_PHOTO_MAX, 'снимката', 'photo');
    $ext = ext_of($photo['name']); $info = @getimagesize($photo['tmp_name']);
    if (!$info || !in_array($ext, ['jpg', 'jpeg', 'png', 'webp', 'gif'], true)) fail('Снимката трябва да е JPG, PNG, WebP или GIF.', 'The photo must be JPG, PNG, WebP or GIF.');
    $photoRel = 'photos/' . $w['id'] . '-' . id() . '.' . $ext;
    move_uploaded_file($photo['tmp_name'], storage_dir() . '/' . $photoRel);
  }
  $p = with_db(function (&$db) use ($w, $name, $phone, $photoRel) {
    if ($w['kind'] === 'op') { foreach ($db['users'] as &$u) if ($u['id'] === $w['id']) { $u['name'] = $name; $u['phone'] = $phone; if ($photoRel) { del_file($u['photo'] ?? ''); $u['photo'] = $photoRel; } } unset($u); }
    else { $i = org_index($db, $w['id']); $db['orgs'][$i]['rep']['name'] = $name; $db['orgs'][$i]['rep']['phone'] = $phone; if ($photoRel) { del_file($db['orgs'][$i]['rep']['photo'] ?? ''); $db['orgs'][$i]['rep']['photo'] = $photoRel; } }
    return profile_of($db, $w);
  });
  stat_member($w, 'act', ['act' => 'profile']);
  out(['ok' => true, 'me' => $p]);

case 'my_org':
  /* a member saves the data of its own organisation */
  $w = need_login(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  if ($w['kind'] !== 'member') fail('Нямате достъп до тази функция.', 'You do not have access to this function.', 403);
  $d = details_in($in['details'] ?? null);
  $p = with_db(function (&$db) use ($w, $d) { $i = org_index($db, $w['id']); $db['orgs'][$i]['details'] = $d; return profile_of($db, $w); });
  stat_member($w, 'act', ['act' => 'org_data']);
  out(['ok' => true, 'me' => $p]);

case 'org_details':
  /* operators edit the organisation data of any member */
  need_op(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $id = $in['id'] ?? ''; $d = details_in($in['details'] ?? null); $phone = phone_in($in['phone'] ?? '');
  with_db(function (&$db) use ($id, $d, $phone) { $i = org_index($db, $id); if ($i === null) fail('Сдружителят не е намерен.', 'Member organisation not found.'); $db['orgs'][$i]['details'] = $d; $db['orgs'][$i]['rep']['phone'] = $phone; });
  out(['ok' => true]);

case 'password':
  $w = need_login(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $cur = (string)($in['current'] ?? ''); $new = (string)($in['next'] ?? '');
  if (mb_strlen($new) < 6) fail('Новата парола трябва да е поне 6 знака.', 'The new password must be at least 6 characters.');
  with_db(function (&$db) use ($w, $cur, $new) {
    if ($w['kind'] === 'op') { foreach ($db['users'] as &$u) if ($u['id'] === $w['id']) { if (!password_verify($cur, $u['pass'])) fail('Текущата парола е грешна.', 'The current password is wrong.'); $u['pass'] = password_hash($new, PASSWORD_DEFAULT); } unset($u); }
    else { $i = org_index($db, $w['id']); if (!password_verify($cur, $db['orgs'][$i]['rep']['pass'] ?? '')) fail('Текущата парола е грешна.', 'The current password is wrong.'); $db['orgs'][$i]['rep']['pass'] = password_hash($new, PASSWORD_DEFAULT); }
  });
  stat_member($w, 'act', ['act' => 'password']);
  out(['ok' => true]);

/* ---------- invoices ---------- */
case 'invoices':
  $w = need_login(); $db = read_db();
  $org = $w['kind'] === 'member' ? $w['id'] : ($_GET['org'] ?? '');
  if ($org === '' || org_index($db, $org) === null) fail('Изберете сдружител.', 'Choose a member organisation.');
  $list = invoices_for($db, $org);
  out(['ok' => true, 'invoices' => $list, 'totals' => totals($list), 'years' => NRN_YEARS]);

case 'invoice_add':
  need_op(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $org = $in['org'] ?? ''; $year = (int)($in['year'] ?? 0); $month = (int)($in['month'] ?? 0); $months = (int)($in['months'] ?? 1);
  $miss = [];
  if ($org === '') $miss[] = ['сдружител', 'member organisation'];
  if (!$year) $miss[] = ['година', 'year'];
  if (!$month) $miss[] = ['период (поне един месец)', 'period (at least one month)'];
  $f = $_FILES['file'] ?? null;
  if (!$f || $f['error'] === UPLOAD_ERR_NO_FILE) $miss[] = ['файл с фактурата', 'invoice file'];
  if ($miss) fail('Не сте избрали: ' . implode(', ', array_column($miss, 0)) . '.', 'Not selected: ' . implode(', ', array_column($miss, 1)) . '.');
  if (!in_array($year, NRN_YEARS, true) || $month < 1 || $month > 12) fail('Невалидна година или месец.', 'Invalid year or month.');
  if ($months < 1 || $month + $months - 1 > 12) fail('Невалиден период на фактурата.', 'Invalid invoice period.');
  upload_error($f, NRN_INVOICE_MAX, 'файлът', 'file');
  if (ext_of($f['name']) !== 'pdf' || !is_pdf($f['tmp_name'])) fail('Файлът трябва да е PDF.', 'The file must be a PDF.');
  $rel = 'invoices/' . id() . '.pdf';
  $res = with_db(function (&$db) use ($org, $year, $month, $months, $f, $rel) {
    $i = org_index($db, $org); if ($i === null) fail('Сдружителят не е намерен.', 'Member organisation not found.');
    if ((int)$db['orgs'][$i]['fee'] <= 0) fail('За този сдружител не е зададена месечна вноска. Задайте я първо в „Данни за сдружителите“.', 'No monthly fee is set for this member. Set it first in “Member data”.');
    $want = range($month, $month + $months - 1);
    foreach ($db['invoices'] as $v) if ($v['org'] === $org && $v['year'] === $year && ($both = array_intersect($want, inv_covers($v)))) {
      $m = reset($both);
      if (inv_months($v) === 1) fail('За ' . NRN_MONTHS_BG[$m - 1] . ' ' . $year . ' вече има фактура. Изтрийте я от „Баланс“, ако искате да я замените.',
        'There is already an invoice for ' . NRN_MONTHS_EN[$m - 1] . ' ' . $year . '. Delete it in “Balance” to replace it.');
      fail('Месец ' . NRN_MONTHS_BG[$m - 1] . ' ' . $year . ' вече е включен във фактурата за ' . inv_label($v, 'bg') . '. Изтрийте я от „Баланс“, ако искате да я замените.',
        NRN_MONTHS_EN[$m - 1] . ' ' . $year . ' is already covered by the invoice for ' . inv_label($v, 'en') . '. Delete it in “Balance” to replace it.');
    }
    if (!move_uploaded_file($f['tmp_name'], storage_dir() . '/' . $rel)) fail('Файлът не можа да се запише.', 'The file could not be saved.', 500);
    $v = ['id' => id(), 'org' => $org, 'year' => $year, 'month' => $month, 'months' => $months, 'amount' => (float)$db['orgs'][$i]['fee'] * $months, 'paid' => false, 'file' => $rel, 'name' => safe_name($f['name']), 'created' => now()];
    $db['invoices'][] = $v;
    return inv_public($v);
  });
  out(['ok' => true, 'invoice' => $res]);

case 'invoice_delete':
  need_op(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $id = $in['id'] ?? '';
  with_db(function (&$db) use ($id) { $i = inv_index($db, $id); if ($i === null) fail('Фактурата не е намерена.', 'Invoice not found.'); del_file($db['invoices'][$i]['file']); array_splice($db['invoices'], $i, 1); });
  out(['ok' => true]);

case 'invoice_merge':
  /* joins an invoice with the one that starts right after it (e.g. old monthly invoices that were really one quarter):
     one invoice remains, with the first one's file, the summed amount, and "paid" only if both were paid */
  need_op(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $id = $in['id'] ?? '';
  $res = with_db(function (&$db) use ($id) {
    $i = inv_index($db, $id); if ($i === null) fail('Фактурата не е намерена.', 'Invoice not found.');
    $a = $db['invoices'][$i]; $next = $a['month'] + inv_months($a); $j = null;
    foreach ($db['invoices'] as $k => $v) if ($v['org'] === $a['org'] && $v['year'] === $a['year'] && $v['month'] === $next) { $j = $k; break; }
    if ($j === null) fail('След фактурата за ' . inv_label($a, 'bg') . ' няма фактура, която да започва веднага след нея.', 'There is no invoice starting right after the one for ' . inv_label($a, 'en') . '.');
    $b = $db['invoices'][$j];
    $db['invoices'][$i]['months'] = inv_months($a) + inv_months($b);
    $db['invoices'][$i]['amount'] = round($a['amount'] + $b['amount'], 2);
    $db['invoices'][$i]['paid'] = $a['paid'] && $b['paid'];
    unset($db['invoices'][$i]['at']);          /* a new period: back to its default place */
    del_file($b['file']); array_splice($db['invoices'], $j, 1);
    return inv_public($db['invoices'][$i > $j ? $i - 1 : $i]);
  });
  out(['ok' => true, 'invoice' => $res]);

case 'invoice_move':
  /* shows an invoice for several months under another month of its own period; the period, amount and file stay the same */
  need_op(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $id = $in['id'] ?? ''; $at = (int)($in['at'] ?? 0);
  $res = with_db(function (&$db) use ($id, $at) {
    $i = inv_index($db, $id); if ($i === null) fail('Фактурата не е намерена.', 'Invoice not found.');
    $v = $db['invoices'][$i];
    if (!in_array($at, inv_covers($v), true)) fail('Фактурата може да се мести само в рамките на своя период (' . inv_label($v, 'bg') . ').', 'The invoice can only be moved within its own period (' . inv_label($v, 'en') . ').');
    $db['invoices'][$i]['at'] = $at;
    return inv_public($db['invoices'][$i]);
  });
  out(['ok' => true, 'invoice' => $res]);

case 'balance_update':
  need_op(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $rows = $in['rows'] ?? [];
  with_db(function (&$db) use ($rows) {
    foreach ($rows as $r) { $i = inv_index($db, $r['id'] ?? ''); if ($i === null) continue;
      $db['invoices'][$i]['paid'] = !empty($r['paid']);
      if (isset($r['amount']) && is_numeric($r['amount']) && $r['amount'] >= 0) $db['invoices'][$i]['amount'] = round((float)$r['amount'], 2); }
  });
  out(['ok' => true]);

case 'balance_all':
  /* every invoice of every member, for the summary table by year */
  need_op(); $db = read_db();
  $orgs = array_map(fn($o) => ['id' => $o['id'], 'name' => $o['name'], 'period' => (int)($o['period'] ?? 1) ?: 1], $db['orgs']);
  usort($orgs, fn($x, $y) => strcoll($x['name'], $y['name']));
  out(['ok' => true, 'orgs' => $orgs, 'invoices' => array_values(array_map('inv_public', $db['invoices'])), 'years' => NRN_YEARS]);

/* ---------- member organisations (operators) ---------- */
case 'orgs':
  need_op(); $db = read_db();
  $l = array_map(fn($o) => ['id' => $o['id'], 'name' => $o['name'], 'fee' => $o['fee'], 'period' => (int)($o['period'] ?? 1) ?: 1, 'details' => org_details($o), 'rep_phone' => $o['rep']['phone'] ?? '', 'rep_name' => $o['rep']['name'], 'rep_email' => $o['rep']['email'], 'has_pass' => (bool)$o['rep']['pass'], 'locked' => org_locked($o),
    'due' => totals(invoices_for($db, $o['id']))['due']], $db['orgs']);
  usort($l, fn($x, $y) => strcoll($x['name'], $y['name']));
  out(['ok' => true, 'orgs' => $l, 'operators' => NRN_OPERATORS]);

case 'org_lock':
  /* the padlock next to the password: locked members cannot sign in */
  need_op(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $id = $in['id'] ?? ''; $lock = !empty($in['locked']);
  $o = with_db(function (&$db) use ($id, $lock) {
    $i = org_index($db, $id); if ($i === null) fail('Сдружителят не е намерен.', 'Member organisation not found.');
    $db['orgs'][$i]['locked'] = $lock; return $db['orgs'][$i];
  });
  out(['ok' => true, 'locked' => org_locked($o)]);

case 'org_save':
  need_op(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $id = $in['id'] ?? ''; $name = trim($in['name'] ?? ''); $fee = $in['fee'] ?? '';
  $period = isset($in['period']) ? (int)$in['period'] : null;
  if ($period !== null && !isset(NRN_PERIOD_NAMES[$period])) fail('Невалиден период на фактуриране.', 'Invalid billing period.');
  $rn = trim($in['rep_name'] ?? ''); $re = trim($in['rep_email'] ?? ''); $pw = (string)($in['pass'] ?? '');
  if ($name === '') fail('Липсва име на сдружителя.', 'The member organisation name is missing.');
  $fee = trim((string)$fee);
  if ($fee === '' || !ctype_digit($fee) || ((int)$fee) % 500 !== 0) fail('Месечната вноска на „' . $name . '“ трябва да е цяло число в евро, кратно на 500 (например 500, 1000, 1500).', 'The monthly fee of “' . $name . '” must be a whole number of euros, a multiple of 500 (e.g. 500, 1000, 1500).');
  if ($re !== '' && !filter_var($re, FILTER_VALIDATE_EMAIL)) fail('Имейлът на представителя не е валиден.', 'The representative’s e-mail is not valid.');
  if ($pw !== '' && mb_strlen($pw) < 6) fail('Паролата трябва да е поне 6 знака.', 'The password must be at least 6 characters.');
  $row = with_db(function (&$db) use ($id, $name, $fee, $period, $rn, $re, $pw) {
    if ($re !== '') { $acc = find_account($db, $re); if ($acc && !($acc['kind'] === 'member' && $acc['id'] === $id)) fail('Този имейл вече се използва от друг потребител.', 'This e-mail is already used by another account.'); }
    $i = $id !== '' ? org_index($db, $id) : null;
    if ($id !== '' && $i === null) fail('Сдружителят не е намерен.', 'Member organisation not found.');
    if ($i === null) { $db['orgs'][] = ['id' => id(), 'name' => '', 'fee' => 0, 'locked' => true, 'rep' => ['name' => '', 'email' => '', 'pass' => null, 'photo' => null]]; $i = count($db['orgs']) - 1; }
    $o = &$db['orgs'][$i];
    $o['name'] = $name; $o['fee'] = (int)$fee; $o['rep']['name'] = $rn;
    $o['period'] = $period ?? ((int)($o['period'] ?? 1) ?: 1);
    $newMail = lc($re) !== lc($o['rep']['email']);
    $o['rep']['email'] = $re;
    if ($pw !== '') $o['rep']['pass'] = password_hash($pw, PASSWORD_DEFAULT);
    elseif ($re !== '' && (!$o['rep']['pass'] || $newMail)) $o['rep']['pass'] = password_hash(NRN_MEMBER_PASS, PASSWORD_DEFAULT);
    if ($re === '') $o['rep']['pass'] = null;
    return ['id' => $o['id']];
  });
  out(['ok' => true, 'id' => $row['id']]);

case 'org_delete':
  need_op(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $id = $in['id'] ?? '';
  with_db(function (&$db) use ($id) {
    $i = org_index($db, $id); if ($i === null) fail('Сдружителят не е намерен.', 'Member organisation not found.');
    foreach ($db['invoices'] as $v) if ($v['org'] === $id) del_file($v['file']);
    $db['invoices'] = array_values(array_filter($db['invoices'], fn($v) => $v['org'] !== $id));
    del_file($db['orgs'][$i]['rep']['photo'] ?? '');
    array_splice($db['orgs'], $i, 1);
  });
  out(['ok' => true]);

/* ---------- NRN TechCare ---------- */
case 'ticket':
  $w = need_login(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $type = $in['type'] ?? ''; $text = trim($in['text'] ?? '');
  if (!in_array($type, NRN_TICKET_TYPES, true)) fail('Изберете тип на проблема.', 'Choose the problem type.');
  if ($text === '') fail('Опишете проблема.', 'Describe the problem.');
  if (mb_strlen($text) > 2048) fail('Описанието е над 2048 знака.', 'The description is over 2048 characters.');
  $files = files_list('files');
  if (count($files) > NRN_TICKET_MAX_FILES) fail('Можете да прикачите най-много 10 файла.', 'You can attach at most 10 files.');
  foreach ($files as $f) {
    upload_error($f, NRN_TICKET_FILE_MAX, 'файл „' . safe_name($f['name']) . '“', 'file “' . safe_name($f['name']) . '”');
    if (!in_array(ext_of($f['name']), NRN_TICKET_EXT, true)) fail('Неразрешен формат: „' . safe_name($f['name']) . '“. Разрешени: JPG, JPEG, PNG, GIF, BMP, TIFF, WebP, SVG, PDF.', 'Format not allowed: “' . safe_name($f['name']) . '”. Allowed: JPG, JPEG, PNG, GIF, BMP, TIFF, WebP, SVG, PDF.');
  }
  $tid = id(); $dir = 'tickets/' . $tid; @mkdir(storage_dir() . '/' . $dir, 0750, true);
  $saved = [];
  foreach ($files as $k => $f) { $rel = $dir . '/' . $k . '.' . ext_of($f['name']); move_uploaded_file($f['tmp_name'], storage_dir() . '/' . $rel); $saved[] = ['file' => $rel, 'name' => safe_name($f['name']), 'size' => $f['size']]; }
  $t = with_db(function (&$db) use ($w, $tid, $type, $text, $saved) {
    $p = profile_of($db, $w);
    $t = ['id' => $tid, 'kind' => $w['kind'], 'by' => $w['id'], 'org' => $p['org'] ?? '', 'name' => $p['name'], 'email' => $p['email'], 'type' => $type, 'text' => $text, 'files' => $saved, 'created' => now(), 'done' => false];
    $db['tickets'][] = $t; return $t;
  });
  /* notification e-mail; the request is stored either way, and its e-mail status is kept with it */
  $types = ['connectivity' => 'Проблем със свързаност', 'ddos' => 'DDoS атака', 'unreachable' => 'Недостъпен адрес', 'other' => 'Друго'];
  $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
  $base = rtrim(strtr(dirname(dirname($_SERVER['SCRIPT_NAME'])), '\\', '/'), '/');
  $link = ($https ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? '') . $base . '/member.html#tickets';
  $body = "Нова заявка в NRN TechCare

От: {$t['name']} <{$t['email']}>
Организация: " . ($t['org'] ?: '—') . "
Тип: {$types[$type]}
Време: " . date('d.m.Y H:i') . "

$text

Прикачени файлове: " . count($saved) . "
Преглед: $link
";
  [$mailed, $why] = send_mail(mail_settings()['to'] ?: NRN_TICKET_TO, 'NRN TechCare: ' . $types[$type] . ($t['org'] ? ' — ' . $t['org'] : ''), $body, $t['email']);
  with_db(function (&$db) use ($tid, $mailed, $why) { foreach ($db['tickets'] as &$x) if ($x['id'] === $tid) { $x['mailed'] = $mailed; $x['mail_error'] = $why; } unset($x); });
  if (!$mailed) error_log('NRN TechCare mail failed: ' . $why);
  stat_member($w, 'act', ['act' => 'ticket', 'type' => $type]);
  out(['ok' => true, 'id' => $tid, 'mailed' => $mailed]);

/* ---------- e-mail settings (operators) ---------- */
case 'mail_get':
  need_op(); $m = mail_settings(); $m['has_pass'] = $m['pass'] !== ''; unset($m['pass']);
  out(['ok' => true, 'mail' => $m]);

case 'mail_save':
  need_op(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $m = mail_settings();
  $host = trim($in['host'] ?? ''); $port = (int)($in['port'] ?? 0); $secure = $in['secure'] ?? 'ssl';
  $to = trim($in['to'] ?? ''); $from = trim($in['from'] ?? '');
  if ($host !== '' && !preg_match('/^[a-z0-9.-]+$/i', $host)) fail('Невалиден SMTP сървър.', 'Invalid SMTP server.');
  if (!in_array($secure, ['ssl', 'tls', 'none'], true)) $secure = 'ssl';
  if ($port === 0) $port = $secure === 'ssl' ? 465 : 587;
  if ($host !== '' && ($port < 1 || $port > 65535)) fail('Невалиден порт.', 'Invalid port.');
  if (!in_array($secure, ['ssl', 'tls', 'none'], true)) $secure = 'ssl';
  if ($to === '' || !filter_var($to, FILTER_VALIDATE_EMAIL)) fail('Невалиден имейл на получателя.', 'Invalid recipient e-mail.');
  if ($from !== '' && !filter_var($from, FILTER_VALIDATE_EMAIL)) fail('Невалиден имейл на подателя.', 'Invalid sender e-mail.');
  $m = ['host' => $host, 'port' => $port ?: 465, 'secure' => $secure, 'user' => trim($in['user'] ?? ''), 'pass' => ($in['pass'] ?? '') !== '' ? (string)$in['pass'] : $m['pass'],
    'from' => $from, 'from_name' => mb_substr(trim($in['from_name'] ?? '') ?: 'NRN TechCare', 0, 80), 'to' => $to];
  if (!empty($in['clear_pass'])) $m['pass'] = '';
  save_mail_settings($m);
  out(['ok' => true]);

case 'mail_test':
  $w = need_op(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $to = mail_settings()['to'] ?: NRN_TICKET_TO;
  [$ok, $why] = send_mail($to, 'NRN TechCare: тестов имейл', "Това е тестов имейл от входа за членове на NRN BG.
Ако го виждате, известията за заявки в NRN TechCare ще пристигат на този адрес.

Време: " . date('d.m.Y H:i'));
  if (!$ok) fail('Имейлът не беше изпратен: ' . $why, 'The e-mail was not sent: ' . $why);
  out(['ok' => true, 'to' => $to]);

case 'tickets':
  need_op(); $db = read_db();
  $l = array_reverse($db['tickets']);
  out(['ok' => true, 'tickets' => array_map(fn($t) => array_merge($t, ['files' => array_map(fn($f) => ['name' => $f['name'], 'size' => $f['size']], $t['files'])]), $l)]);

case 'ticket_update':
  need_op(); if (!$post) fail('Невалидна заявка.', 'Invalid request.');
  $id = $in['id'] ?? ''; $del = !empty($in['delete']);
  with_db(function (&$db) use ($id, $del, $in) {
    foreach ($db['tickets'] as $i => &$t) if ($t['id'] === $id) {
      if ($del) { foreach ($t['files'] as $f) del_file($f['file']); @rmdir(storage_dir() . '/tickets/' . $id); array_splice($db['tickets'], $i, 1); return; }
      $t['done'] = !empty($in['done']); return;
    }
    fail('Заявката не е намерена.', 'Request not found.');
  });
  out(['ok' => true]);

/* ---------- files (always behind login) ---------- */
case 'file':
  $w = need_login(); $db = read_db(); $kind = $_GET['kind'] ?? '';
  if ($kind === 'invoice') {
    $i = inv_index($db, $_GET['id'] ?? ''); if ($i === null) { http_response_code(404); exit; }
    $v = $db['invoices'][$i];
    if ($w['kind'] === 'member' && $v['org'] !== $w['id']) { http_response_code(403); exit; }
    if (!empty($_GET['open'])) stat_member($w, 'act', ['act' => 'invoice', 'inv' => $v['year'] . '-' . sprintf('%02d', $v['month'])]);
    send_file(storage_dir() . '/' . $v['file'], 'application/pdf', $v['name']);
  }
  if ($kind === 'photo') {
    $rel = null;
    if ($w['kind'] === 'op') { foreach ($db['users'] as $u) if ($u['id'] === $w['id']) $rel = $u['photo']; }
    else { $i = org_index($db, $w['id']); $rel = $db['orgs'][$i]['rep']['photo'] ?? null; }
    if (!$rel) { http_response_code(404); exit; }
    $mime = ['jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif'][ext_of($rel)] ?? 'application/octet-stream';
    send_file(storage_dir() . '/' . $rel, $mime, basename($rel));
  }
  if ($kind === 'ticket') {
    need_op();
    foreach ($db['tickets'] as $t) if ($t['id'] === ($_GET['id'] ?? '')) {
      $f = $t['files'][(int)($_GET['n'] ?? -1)] ?? null; if (!$f) break;
      $ext = ext_of($f['file']);
      $mime = ['pdf' => 'application/pdf', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'gif' => 'image/gif', 'webp' => 'image/webp', 'bmp' => 'image/bmp'][$ext] ?? 'application/octet-stream';
      send_file(storage_dir() . '/' . $f['file'], $mime, $f['name'], $mime !== 'application/octet-stream');
    }
    http_response_code(404); exit;
  }
  http_response_code(400); exit;

default:
  fail('Непознато действие.', 'Unknown action.', 404);
}
} catch (Throwable $e) {
  error_log('NRN member API: ' . $e->getMessage());
  fail('Възникна грешка на сървъра. Опитайте отново.', 'A server error occurred. Please try again.', 500);
}
