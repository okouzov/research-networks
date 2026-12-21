<?php
/* NRN BG member area — shared helpers.
   No database: one JSON file (db.json) guarded by an exclusive file lock, plus folders for uploaded files.
   Storage lives OUTSIDE the web root when possible (…/nrn-storage next to public_html), so a GitHub
   redeploy of the site can never touch members' data; locally it is set with the NRN_STORAGE variable. */

const NRN_OPERATORS = ['orlinkouzov@gmail.com', 'philip.ivanov@me.com'];
const NRN_DEFAULT_PASS = '123456';      /* operators' starting password */
const NRN_MEMBER_PASS = '123456789';    /* every member representative's starting password */
const NRN_TICKET_TO = 'orlinkouzov@gmail.com';
const NRN_YEARS = [2026, 2027, 2028, 2029, 2030];
const NRN_INVOICE_MAX = 20 * 1024 * 1024;
const NRN_TICKET_FILE_MAX = 10 * 1024 * 1024;
const NRN_TICKET_MAX_FILES = 10;
const NRN_PHOTO_MAX = 5 * 1024 * 1024;
const NRN_TICKET_TYPES = ['connectivity', 'ddos', 'unreachable', 'other'];
const NRN_TICKET_EXT = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'tif', 'tiff', 'webp', 'svg', 'pdf'];

const NRN_SEED_ORGS = [
  'АБВ тест', 'Аграрен университет - Пловдив', 'Българска академия на науките',
  'Варненски свободен университет "Черноризец Храбър"', 'Великотърновски университет "Св. св. Кирил и Методий"',
  'Висше военновъздушно училище "Георги Бенковски"', 'Висше военноморско училище "Н. Й. Вапцаров"',
  'Висше строително училище "Любен Каравелов"', 'Висше транспортно училище "Тодор Каблешков"',
  'Висше училище по телекомуникации и пощи', 'Военна академия "Г.С. Раковски"', 'Икономически университет - Варна',
  'Институт „Големи данни в полза на интелигентното общество“',
  'Командване за комуникационно-информационна поддръжка и киберотбрана', 'Медицински университет - Плевен',
  'Медицински университет - София', 'Национален Военен Университет "Васил Левски"',
  'Национален институт по метеорология и хидрология', 'Орак Инженеринг ЕООД', 'Русенски университет "Ангел Кънчев"',
  'Софийски университет "Свети Климент Охридски"', 'София Тех Парк АД', 'Стопанска академия "Д. А. Ценов" - Свищов',
  'Технически университет - Варна', 'Технически университет - Габрово', 'Технически университет - София',
  'Технически университет - София, филиал Пловдив', 'Университет за национално и световно стопанство',
  'Университет по библиотекознание и информационни технологии', 'Химикотехнологичен и металургичен университет',
  'Шуменски университет "Епископ Константин Преславски"', 'Югозападен университет „Неофит Рилски“ - Благоевград',
];

function storage_dir(): string {
  static $dir = null;
  if ($dir !== null) return $dir;
  $cands = [];
  if ($e = getenv('NRN_STORAGE')) $cands[] = $e;
  if (!empty($_SERVER['DOCUMENT_ROOT'])) $cands[] = dirname(realpath($_SERVER['DOCUMENT_ROOT']) ?: $_SERVER['DOCUMENT_ROOT']) . '/nrn-storage';
  $cands[] = __DIR__ . '/storage';
  foreach ($cands as $c) {
    if (!is_dir($c)) @mkdir($c, 0750, true);
    if (is_dir($c) && is_writable($c)) {
      foreach (['invoices', 'photos', 'tickets'] as $sub) if (!is_dir("$c/$sub")) @mkdir("$c/$sub", 0750, true);
      if (str_starts_with(realpath($c), realpath(__DIR__)) && !file_exists("$c/.htaccess"))
        @file_put_contents("$c/.htaccess", "Require all denied\nDeny from all\n");
      return $dir = $c;
    }
  }
  throw new RuntimeException('No writable storage folder');
}

function id(): string { return bin2hex(random_bytes(8)); }
function now(): string { return gmdate('c'); }
function lc(string $s): string { return mb_strtolower(trim($s)); }

function seed_db(): array {
  $db = ['users' => [], 'orgs' => [], 'invoices' => [], 'tickets' => []];
  foreach (NRN_OPERATORS as $e) $db['users'][] = ['id' => id(), 'email' => $e, 'name' => '', 'pass' => password_hash(NRN_DEFAULT_PASS, PASSWORD_DEFAULT), 'photo' => null];
  foreach (NRN_SEED_ORGS as $n) $db['orgs'][] = ['id' => id(), 'name' => $n, 'fee' => 0, 'locked' => true, 'rep' => ['name' => '', 'email' => '', 'pass' => null, 'photo' => null]];
  $db['meta'] = ['member_pass9' => now()];
  return $db;
}

/* One-off change of 15.12.2026: every representative's password becomes 123456789 and every member starts
   locked, until an operator opens the padlock in "Данни за сдружителите". Runs once; marked in meta. */
function migrate_db(array &$db): void {
  if (!empty($db['meta']['member_pass9'])) return;
  $h = password_hash(NRN_MEMBER_PASS, PASSWORD_DEFAULT);
  foreach ($db['orgs'] as &$o) { $o['locked'] = true; if (($o['rep']['email'] ?? '') !== '') $o['rep']['pass'] = $h; }
  unset($o);
  $db['meta']['member_pass9'] = now();
}
/** A member organisation is locked unless an operator has opened it (missing flag = locked). */
function org_locked(array $o): bool { return ($o['locked'] ?? true) !== false; }

/** Runs $fn(&$db) under an exclusive lock; saves only when $db changed. */
function with_db(callable $fn) {
  $path = storage_dir() . '/db.json';
  $fh = fopen($path, 'c+');
  if (!$fh) throw new RuntimeException('db.json cannot be opened');
  flock($fh, LOCK_EX);
  $raw = stream_get_contents($fh);
  $db = $raw ? (json_decode($raw, true) ?: null) : null;
  $fresh = $db === null;
  if ($fresh) $db = seed_db();
  $before = $fresh ? null : $db;
  migrate_db($db);
  try {
    $res = $fn($db);
    if ($db !== $before) {
      ftruncate($fh, 0); rewind($fh);
      fwrite($fh, json_encode($db, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
      fflush($fh);
    }
    return $res;
  } finally { flock($fh, LOCK_UN); fclose($fh); }
}
function read_db(): array { return with_db(fn(&$db) => $db); }

/* ---------- auth ---------- */
function start_session(): void {
  if (session_status() === PHP_SESSION_ACTIVE) return;
  $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
  session_name('nrnsess');
  session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax', 'secure' => $https]);
  session_start();
}

/** Who is logged in: ['kind' => 'op'|'member', 'id' => user id or org id] or null. */
function who(): ?array { start_session(); return $_SESSION['who'] ?? null; }

/** Finds an account by e-mail in $db: operator first, then an organisation's representative. */
function find_account(array $db, string $email): ?array {
  $e = lc($email); if ($e === '') return null;
  foreach ($db['users'] as $i => $u) if (lc($u['email']) === $e) return ['kind' => 'op', 'i' => $i, 'id' => $u['id']];
  foreach ($db['orgs'] as $i => $o) if (lc($o['rep']['email'] ?? '') === $e) return ['kind' => 'member', 'i' => $i, 'id' => $o['id']];
  return null;
}

function org_index(array $db, string $id): ?int { foreach ($db['orgs'] as $i => $o) if ($o['id'] === $id) return $i; return null; }
function inv_index(array $db, string $id): ?int { foreach ($db['invoices'] as $i => $v) if ($v['id'] === $id) return $i; return null; }

/* ---------- responses ---------- */
function out($data, int $code = 200): never {
  http_response_code($code);
  header('Content-Type: application/json; charset=utf-8');
  header('Cache-Control: no-store');
  echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}
/** Error with a message in both languages: fail('bg', 'en'). */
function fail(string $bg, string $en, int $code = 400): never { out(['ok' => false, 'error' => ['bg' => $bg, 'en' => $en]], $code); }

function need_login(): array {
  $w = who(); if (!$w) fail('Моля, влезте отново.', 'Please sign in again.', 401);
  /* a member locked by an operator is signed out at once */
  if ($w['kind'] === 'member') { $db = read_db(); $i = org_index($db, $w['id']);
    if ($i === null || org_locked($db['orgs'][$i])) { $_SESSION = []; session_destroy(); fail(NRN_LOCKED_BG, NRN_LOCKED_EN, 401); } }
  return $w;
}
const NRN_LOCKED_BG = 'Достъпът ви до членската зона още не е разрешен. Свържете се с NRN и ще ви го отключим.';
const NRN_LOCKED_EN = 'Your access to the member area is not enabled yet. Contact NRN and we will unlock it.';
function need_op(): array { $w = need_login(); if ($w['kind'] !== 'op') fail('Нямате достъп до тази функция.', 'You do not have access to this function.', 403); return $w; }

/* ---------- visit statistics (see member/stats.php) ----------
   One line of JSON per event in nrn-storage/stats/YYYY-MM-DD.jsonl (Sofia time). No IP addresses are written.
   Operators are never counted: a browser in which an operator has signed in carries the cookie "nrnop",
   and everything from it is dropped, including a member's account opened from it (an operator checking a profile). */
const NRN_STATS_TZ = 'Europe/Sofia';
function stats_dir(): string {
  $d = storage_dir() . '/stats';
  if (!is_dir($d)) @mkdir($d, 0750, true);
  return $d;
}
function stats_day(?int $t = null): string { return (new DateTime('@' . ($t ?? time())))->setTimezone(new DateTimeZone(NRN_STATS_TZ))->format('Y-m-d'); }
function is_op_device(): bool { return ($_COOKIE['nrnop'] ?? '') === '1'; }
function mark_op_device(): void {
  if (is_op_device()) return;
  $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
  setcookie('nrnop', '1', ['expires' => time() + 5 * 365 * 86400, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax', 'secure' => $https]);
  $_COOKIE['nrnop'] = '1';
}
/** Appends one event; never throws (statistics must not break the site). */
function stat_write(array $rec): void {
  try {
    $rec = ['ts' => time()] + $rec;
    @file_put_contents(stats_dir() . '/' . stats_day($rec['ts']) . '.jsonl', json_encode($rec, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n", FILE_APPEND | LOCK_EX);
  } catch (Throwable $e) {}
}
/** A member's action (login, invoice opened, request sent …): only for members, never from an operator's browser. */
function stat_member(array $w, string $e, array $extra = []): void {
  if ($w['kind'] !== 'member' || is_op_device()) return;
  start_session();
  stat_write(['e' => $e, 'm' => $w['id'], 'sid' => substr(hash('sha256', session_id()), 0, 10)] + $extra);
}

/* ---------- uploads ---------- */
function upload_error(array $f, int $max, string $what_bg, string $what_en): void {
  if (($f['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) fail("Липсва $what_bg.", "Missing $what_en.");
  if (in_array($f['error'], [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) || $f['size'] > $max)
    fail(sprintf('%s е по-голям от %d MB.', mb_strtoupper(mb_substr($what_bg, 0, 1)) . mb_substr($what_bg, 1), $max >> 20), sprintf('The %s is larger than %d MB.', $what_en, $max >> 20));
  if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) fail("Качването на $what_bg не успя. Опитайте отново.", "Uploading the $what_en failed. Please try again.");
}
function is_pdf(string $tmp): bool { $h = @file_get_contents($tmp, false, null, 0, 5); return $h === '%PDF-'; }
function ext_of(string $name): string { return lc(pathinfo($name, PATHINFO_EXTENSION)); }
function safe_name(string $name): string {
  $n = preg_replace('/[^\p{L}\p{N}._ -]+/u', '_', basename($name));
  return mb_substr(trim($n, ' ._') ?: 'file', 0, 120);
}

/** Collects one <input name="x[]" multiple> into a list of file arrays. */
function files_list(string $field): array {
  $f = $_FILES[$field] ?? null; if (!$f) return [];
  if (!is_array($f['name'])) return $f['error'] === UPLOAD_ERR_NO_FILE ? [] : [$f];
  $list = [];
  foreach ($f['name'] as $k => $n) {
    if ($f['error'][$k] === UPLOAD_ERR_NO_FILE) continue;
    $list[] = ['name' => $n, 'type' => $f['type'][$k], 'tmp_name' => $f['tmp_name'][$k], 'error' => $f['error'][$k], 'size' => $f['size'][$k]];
  }
  return $list;
}

function send_file(string $path, string $mime, string $name, bool $inline = true): never {
  if (!is_file($path)) { http_response_code(404); exit('Not found'); }
  header('Content-Type: ' . $mime);
  header('Content-Length: ' . filesize($path));
  header('Cache-Control: private, max-age=0, no-store');
  header('X-Content-Type-Options: nosniff');
  header(($inline ? 'Content-Disposition: inline' : 'Content-Disposition: attachment') . "; filename*=UTF-8''" . rawurlencode($name));
  readfile($path);
  exit;
}

/* ---------- e-mail ----------
   Settings live in storage/mail.json (outside the site, never in git) and are edited by the operators in the "Поща" menu.
   With an SMTP server set, mail goes through that real mailbox (much more likely to reach Gmail); otherwise PHP mail(). */
function mail_settings(): array {
  $p = storage_dir() . '/mail.json';
  $d = is_file($p) ? (json_decode(file_get_contents($p), true) ?: []) : [];
  return $d + ['host' => '', 'port' => 465, 'secure' => 'ssl', 'user' => '', 'pass' => '', 'from' => '', 'from_name' => 'NRN TechCare', 'to' => NRN_TICKET_TO];
}
function save_mail_settings(array $s): void {
  $p = storage_dir() . '/mail.json';
  file_put_contents($p, json_encode($s, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
  @chmod($p, 0600);
}
function mime_header(string $s): string { return preg_match('/[^\x20-\x7e]/', $s) ? '=?UTF-8?B?' . base64_encode($s) . '?=' : $s; }

/** Sends a plain-text e-mail. Returns [true, ''] or [false, 'reason']. */
function send_mail(string $to, string $subject, string $body, string $replyTo = ''): array {
  $s = mail_settings();
  $host = preg_replace('/[^a-z0-9.-]/i', '', $_SERVER['HTTP_HOST'] ?? 'localhost');
  $from = $s['from'] ?: ($s['user'] ?: "noreply@$host");
  $msgId = '<' . bin2hex(random_bytes(8)) . '@' . (explode('@', $from)[1] ?? $host) . '>';
  $hdr = ['Date: ' . date('r'), 'From: ' . mime_header($s['from_name'] ?: 'NRN TechCare') . " <$from>", "To: <$to>", 'Subject: ' . mime_header($subject),
    "Message-ID: $msgId", 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64'];
  if ($replyTo && filter_var($replyTo, FILTER_VALIDATE_EMAIL)) $hdr[] = "Reply-To: <$replyTo>";
  $b64 = rtrim(chunk_split(base64_encode($body), 76, "\r\n"));
  if (!$s['host']) {
    if (!function_exists('mail')) return [false, 'mail() is not available'];
    $extra = implode("\r\n", array_filter($hdr, fn($h) => !preg_match('/^(To|Subject):/', $h)));
    $ok = @mail($to, mime_header($subject), $b64, $extra, '-f' . $from);
    return $ok ? [true, ''] : [false, 'PHP mail() refused the message'];
  }
  return smtp_send($s, $from, $to, implode("\r\n", $hdr) . "\r\n\r\n" . $b64);
}

function smtp_send(array $s, string $from, string $to, string $data): array {
  $port = (int)$s['port'] ?: 465; $secure = $s['secure'];
  $remote = ($secure === 'ssl' ? 'ssl://' : 'tcp://') . $s['host'] . ':' . $port;
  $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'SNI_enabled' => true]]);
  $fp = @stream_socket_client($remote, $errno, $errstr, 15, STREAM_CLIENT_CONNECT, $ctx);
  if (!$fp) return [false, "Cannot connect to {$s['host']}:$port ($errstr)"];
  stream_set_timeout($fp, 15);
  $read = function () use ($fp) { $all = ''; while (($l = fgets($fp, 1024)) !== false) { $all .= $l; if (strlen($l) < 4 || $l[3] === ' ') break; } return $all; };
  $cmd = function (string $c, array $ok) use ($fp, $read) { if ($c !== '') fwrite($fp, $c . "\r\n"); $r = $read(); if (!in_array((int)substr($r, 0, 3), $ok, true)) throw new RuntimeException(trim($r) ?: 'no answer'); return $r; };
  $me = preg_replace('/[^a-z0-9.-]/i', '', preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? 'localhost')) ?: 'localhost';
  try {
    $cmd('', [220]);
    $cmd("EHLO $me", [250]);
    if ($secure === 'tls') {
      $cmd('STARTTLS', [220]);
      if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) throw new RuntimeException('STARTTLS failed');
      $cmd("EHLO $me", [250]);
    }
    if ($s['user'] !== '') { $cmd('AUTH LOGIN', [334]); $cmd(base64_encode($s['user']), [334]); $cmd(base64_encode($s['pass']), [235]); }
    $cmd("MAIL FROM:<$from>", [250]);
    $cmd("RCPT TO:<$to>", [250, 251]);
    $cmd('DATA', [354]);
    $cmd(preg_replace('/^\./m', '..', $data) . "\r\n.", [250]);
    $cmd('QUIT', [221]);
    fclose($fp);
    return [true, ''];
  } catch (Throwable $e) { @fclose($fp); return [false, 'SMTP: ' . mb_substr($e->getMessage(), 0, 300)]; }
}
