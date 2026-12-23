<?php
/* NRN BG — the assistant (chatbot) of the public site, open to every visitor.
     GET  ?a=on        is the chat available now (key saved, limits not reached)
     POST ?a=ask       {q, l, h:[{r,t}]} -> event stream {"t":"piece"} … {"done":1} or {"err":{bg,en}}
     GET  ?a=get       operators: settings and spending (the key itself is never sent back)
     POST ?a=save      operators: {limit, key?, clear?}
   The bot knows only chat-kb.json: the texts of the public pages, made with  python tools/build_chat_kb.py
   (run it again whenever public texts change). It has no access to db.json, invoices, payments or monitoring.
   The key and the spending live in nrn-storage/chat.json, outside the site and never in git. Questions are not stored.
   Limits: the monthly one set by the operators, a quarter of it per day, and a number of questions per visitor
   (nrn-storage/chat-hits.json: a hash of the address with a salt that is replaced every day, no addresses). */
require __DIR__ . '/lib.php';

const NRN_CHAT_NAME = 'GPT-6 Luna';
const NRN_CHAT_MODEL = 'gpt-6-luna';
const NRN_CHAT_API = 'https://api.openai.com/v1/chat/completions';
const NRN_CHAT_PRICE = [0.125, 0.01, 0.50];   // USD per 1M tokens: input (cache-write price, the dearer one), cached input, output; 23.12.2026
const NRN_CHAT_PER_10MIN = 20;                // questions per visitor; a whole campus may share one address
const NRN_CHAT_PER_DAY = 100;
const NRN_CHAT_MAX_Q = 500;
const NRN_CHAT_TURNS = 6;

/** Runs $fn(&$settings) under a lock; saves only when changed. */
function with_chat(callable $fn) {
  $p = storage_dir() . '/chat.json'; $fh = fopen($p, 'c+');
  if (!$fh) throw new RuntimeException('chat.json cannot be opened');
  @chmod($p, 0600); flock($fh, LOCK_EX);
  $s = (json_decode((string) stream_get_contents($fh), true) ?: []) + ['limit' => 5, 'keys' => [], 'use' => []];
  $old = $s;
  try {
    $r = $fn($s);
    if ($s !== $old) { ftruncate($fh, 0); rewind($fh); fwrite($fh, json_encode($s, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE)); fflush($fh); }
    return $r;
  } finally { flock($fh, LOCK_UN); fclose($fh); }
}
function chat_month(): string { return substr(stats_day(), 0, 7); }
function chat_public(array $s): array {
  $u = $s['use'][chat_month()] ?? ['n' => 0, 'usd' => 0];
  return ['name' => NRN_CHAT_NAME, 'limit' => $s['limit'], 'n' => $u['n'], 'usd' => round($u['usd'], 4), 'last' => $s['last'] ?? null, 'err' => $s['err'] ?? null,
    'has_key' => ($s['keys']['openai'] ?? '') !== ''];
}
/** Key saved and neither the monthly nor the daily limit reached. */
function chat_ready(array $s): bool {
  return ($s['keys']['openai'] ?? '') !== '' && ($s['use'][chat_month()]['usd'] ?? 0) < $s['limit']
    && (($s['day']['d'] ?? '') === stats_day() ? $s['day']['usd'] : 0) < $s['limit'] / 4;
}
/** Counts this visitor's question; false when there have been too many. */
function chat_allow(): bool {
  $fh = fopen(storage_dir() . '/chat-hits.json', 'c+'); if (!$fh) return false;
  flock($fh, LOCK_EX);
  $h = json_decode((string) stream_get_contents($fh), true) ?: [];
  if (($h['d'] ?? '') !== stats_day()) $h = ['d' => stats_day(), 'salt' => bin2hex(random_bytes(16)), 'v' => []];
  $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? ''); $b = @inet_pton($ip);
  if ($b !== false && strlen($b) === 16) $ip = bin2hex(substr($b, 0, 8));   // IPv6: one home or office = one /64 network
  $k = substr(hash('sha256', $h['salt'] . $ip), 0, 16); $t = $h['v'][$k] ?? [];
  $ok = count($t) < NRN_CHAT_PER_DAY && count(array_filter($t, fn($x) => $x > time() - 600)) < NRN_CHAT_PER_10MIN;
  if ($ok) { $h['v'][$k][] = time(); ftruncate($fh, 0); rewind($fh); fwrite($fh, json_encode($h)); fflush($fh); }
  flock($fh, LOCK_UN); fclose($fh);
  return $ok;
}

$a = $_GET['a'] ?? '';
if ($a === 'on') out(['ok' => true, 'on' => chat_ready(with_chat(fn(&$s) => $s))]);
if ($a !== 'ask') need_op();
if ($a === 'get') out(['ok' => true, 'chat' => with_chat(fn(&$s) => chat_public($s))]);
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || empty($_SERVER['HTTP_X_NRN'])) fail('Невалидна заявка.', 'Invalid request.');
$in = json_decode((string) file_get_contents('php://input', false, null, 0, 60000), true) ?: [];

if ($a === 'save') {
  $lim = (float) str_replace(',', '.', (string) ($in['limit'] ?? ''));
  if ($lim < 0.01 || $lim > 100) fail('Месечният таван трябва да е между 0,01 и 100 долара.', 'The monthly limit must be between 0.01 and 100 dollars.');
  $key = trim((string) ($in['key'] ?? ''));
  if ($key !== '' && !preg_match('/^[\x21-\x7e]{16,400}$/', $key)) fail('Ключът не изглежда правилен. Копирайте го отново, без интервали.', 'The key does not look right. Copy it again, without spaces.');
  out(['ok' => true, 'chat' => with_chat(function (&$s) use ($lim, $key, $in) {
    $s['limit'] = $lim;
    if ($key !== '') { $s['keys']['openai'] = $key; unset($s['err']); } elseif (!empty($in['clear'])) unset($s['keys']['openai']);
    return chat_public($s);
  })]);
}
if ($a !== 'ask') fail('Непознато действие.', 'Unknown action.', 404);

/* ---------- a question ---------- */
header('Content-Type: text/event-stream; charset=utf-8');
header('Cache-Control: no-store');
header('X-Accel-Buffering: no');
while (ob_get_level()) ob_end_flush();
function send(array $d): void { echo 'data: ' . json_encode($d, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE) . "\n\n"; flush(); }
function stop(string $bg, string $en): never { send(['err' => ['bg' => $bg, 'en' => $en]]); exit; }

$q = trim((string) ($in['q'] ?? ''));
if ($q === '') stop('Напишете въпрос.', 'Please type a question.');
if (mb_strlen($q) > NRN_CHAT_MAX_Q) stop('Въпросът е твърде дълъг (до ' . NRN_CHAT_MAX_Q . ' знака).', 'The question is too long (up to ' . NRN_CHAT_MAX_Q . ' characters).');
$l = preg_match('/\p{Cyrillic}/u', $q) ? 'bg' : (preg_match('/[a-z]{2}/i', $q) ? 'en' : (($in['l'] ?? '') === 'en' ? 'en' : 'bg'));
$set = with_chat(fn(&$s) => $s);
if (!chat_ready($set)) stop('Асистентът временно не отговаря. Пишете ни на office@nrn.bg.', 'The assistant is temporarily unavailable. Please write to office@nrn.bg.');
if (!chat_allow()) stop('Зададохте много въпроси за кратко време. Опитайте отново по-късно.', 'You have asked many questions in a short time. Please try again later.');

$kb = json_decode((string) file_get_contents(__DIR__ . '/chat-kb.json'), true);
if (!$kb) stop('Асистентът временно не отговаря. Пишете ни на office@nrn.bg.', 'The assistant is temporarily unavailable. Please write to office@nrn.bg.');
$src = implode("\n\n", array_map(fn($s) => "<section url=\"{$s['url']}\" title=\"{$s['title'][$l]}\">\n{$s[$l]}\n</section>", $kb));
$sys = str_replace(['{LANG}', '{SITE}'], [$l === 'bg' ? 'Bulgarian' : 'English', $src], (string) file_get_contents(__DIR__ . '/chat-prompt.txt'));
$msgs = [];
foreach (array_slice((array) ($in['h'] ?? []), -NRN_CHAT_TURNS) as $h)
  if (is_string($h['t'] ?? null) && $h['t'] !== '') $msgs[] = ['role' => ($h['r'] ?? '') === 'a' ? 'assistant' : 'user', 'content' => mb_substr($h['t'], 0, 2000)];
while ($msgs && $msgs[0]['role'] !== 'user') array_shift($msgs);
$msgs[] = ['role' => 'user', 'content' => $q];

$body = ['model' => NRN_CHAT_MODEL, 'stream' => true, 'stream_options' => ['include_usage' => true], 'store' => false, 'max_completion_tokens' => 3000, 'reasoning_effort' => 'low',
  'messages' => [['role' => 'system', 'content' => $sys], ...$msgs]];
$buf = $raw = $why = ''; $any = false; $got = 0; $use = null; $by = '';   // $by: the model the provider says has answered
$c = curl_init(getenv('NRN_CHAT_URL') ?: NRN_CHAT_API);   // NRN_CHAT_URL: a stand-in server for local tests
curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $set['keys']['openai'], 'Content-Type: application/json'], CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE),
  CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 60, CURLOPT_WRITEFUNCTION => function ($c, $d) use (&$buf, &$raw, &$use, &$any, &$why, &$got, &$by) {
    $buf .= $d; if (strlen($raw) < 2000) $raw .= $d;
    while (($p = strpos($buf, "\n")) !== false) {
      $ln = trim(substr($buf, 0, $p)); $buf = substr($buf, $p + 1);
      $e = str_starts_with($ln, 'data:') ? json_decode(substr($ln, 5), true) : null;
      if (!is_array($e)) continue;
      $by = $e['model'] ?? $by;
      $t = $e['choices'][0]['delta']['content'] ?? '';
      $why = $e['choices'][0]['finish_reason'] ?? $why;
      if (!empty($e['usage'])) { $u = $e['usage']; $k = $u['prompt_tokens_details']['cached_tokens'] ?? 0; $use = [($u['prompt_tokens'] ?? 0) - $k, $k, $u['completion_tokens'] ?? 0]; }
      if ((string) $t !== '') { $any = true; $got += mb_strlen($t); send(['t' => $t]); }
    }
    return strlen($d);
  }]);
if (PHP_OS_FAMILY === 'Windows') curl_setopt($c, CURLOPT_SSL_OPTIONS, CURLSSLOPT_NATIVE_CA);
ignore_user_abort(true);         // a closed window must not hide what was spent
set_time_limit(90);
curl_exec($c);
$code = curl_getinfo($c, CURLINFO_RESPONSE_CODE);
if ($code === 200) {             // no count from the provider -> a cautious estimate, so the limit always works
  $use ??= [(int) (mb_strlen($sys) / 1.5), 0, $got + 1000];
  $usd = array_sum(array_map(fn($n, $p) => $n * $p, $use, NRN_CHAT_PRICE)) / 1e6;
  with_chat(function (&$s) use ($usd, $by) { if (is_string($by) && $by !== '') $s['last'] = ['model' => mb_substr($by, 0, 80), 'at' => time()]; $k = chat_month(); $u = $s['use'][$k] ?? ['n' => 0, 'usd' => 0]; $s['use'][$k] = ['n' => $u['n'] + 1, 'usd' => round($u['usd'] + $usd, 7)];
    $d = ($s['day']['d'] ?? '') === stats_day() ? $s['day']['usd'] : 0; $s['day'] = ['d' => stats_day(), 'usd' => round($d + $usd, 7)]; });
}
if ($code !== 200 || !$any) {
  error_log("nrn chat: HTTP $code " . curl_error($c) . " $why " . preg_replace('/(sk-|key)[\w*-]{6,}/i', '$1…', substr($raw, 0, 400)));
  with_chat(function (&$s) use ($code) { $s['err'] = ['code' => $code, 'at' => time()]; });   // the reason is shown to the operators only
  if ($code === 429) stop('В момента има много въпроси. Опитайте отново след малко.', 'There are many questions right now. Please try again shortly.');
  stop('Асистентът временно не отговаря. Пишете ни на office@nrn.bg.', 'The assistant is temporarily unavailable. Please write to office@nrn.bg.');
}
if (!empty($set['err'])) with_chat(function (&$s) { unset($s['err']); });
send(['done' => 1]);
