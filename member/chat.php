<?php
/* NRN BG — the assistant (chatbot) of the public site. ON TRIAL: only operators can use it (need_op on every action).
     GET  ?a=on        may this browser use the chat now (operator signed in + key saved)
     GET  ?a=get       settings for the operator's "Чатбот" view (the key itself is never sent back)
     POST ?a=save      {model, limit, key?, clear?}
     POST ?a=ask       {q, l, h:[{r,t}]} -> event stream {"t":"piece"} … {"done":1} or {"err":{bg,en}}
   The bot knows only chat-kb.json: the texts of the public pages, made with  python tools/build_chat_kb.py
   (run it again whenever public texts change). It has no access to db.json, invoices, payments or monitoring.
   Keys and spending live in nrn-storage/chat.json, outside the site and never in git. Questions are not stored. */
require __DIR__ . '/lib.php';

/* price = USD per 1M tokens: input, cached input, cache write, output (official price lists, 23.12.2026) */
const NRN_CHAT_MODELS = [
  'openai'  => ['name' => 'GPT-6 Luna', 'model' => 'gpt-6-luna', 'url' => 'https://api.openai.com/v1/chat/completions', 'price' => [0.10, 0.01, 0.125, 0.50], 'extra' => ['max_completion_tokens' => 3000, 'reasoning_effort' => 'low']],
  'mistral' => ['name' => 'Mistral 5 Flash', 'model' => 'mistral-5-flash', 'url' => 'https://api.mistral.ai/v1/chat/completions', 'price' => [0.21, 0.025, 0.21, 0.60], 'extra' => ['max_tokens' => 1200]],
  'claude'  => ['name' => 'Claude Haiku 5.5', 'model' => 'claude-haiku-5-5', 'url' => 'https://api.anthropic.com/v1/messages', 'price' => [0.10, 0.01, 0.125, 0.50], 'extra' => ['max_tokens' => 3000, 'output_config' => ['effort' => 'low']]],
];
const NRN_CHAT_MAX_Q = 500;
const NRN_CHAT_TURNS = 6;

/** Runs $fn(&$settings) under a lock; saves only when changed. */
function with_chat(callable $fn) {
  $p = storage_dir() . '/chat.json'; $fh = fopen($p, 'c+');
  if (!$fh) throw new RuntimeException('chat.json cannot be opened');
  @chmod($p, 0600); flock($fh, LOCK_EX);
  $s = (json_decode((string) stream_get_contents($fh), true) ?: []) + ['model' => 'openai', 'limit' => 5, 'keys' => [], 'use' => []];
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
  return ['model' => $s['model'], 'limit' => $s['limit'], 'n' => $u['n'], 'usd' => round($u['usd'], 4), 'last' => $s['last'] ?? null,
    'models' => array_map(fn($id, $m) => ['id' => $id, 'name' => $m['name'], 'has_key' => ($s['keys'][$id] ?? '') !== ''], array_keys(NRN_CHAT_MODELS), NRN_CHAT_MODELS)];
}

need_op();
$a = $_GET['a'] ?? '';
if ($a === 'on') { $s = with_chat(fn(&$s) => $s); out(['ok' => true, 'on' => ($s['keys'][$s['model']] ?? '') !== '']); }
if ($a === 'get') out(['ok' => true, 'chat' => with_chat(fn(&$s) => chat_public($s))]);
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || empty($_SERVER['HTTP_X_NRN'])) fail('Невалидна заявка.', 'Invalid request.');
$in = json_decode((string) file_get_contents('php://input', false, null, 0, 60000), true) ?: [];

if ($a === 'save') {
  $id = (string) ($in['model'] ?? ''); $lim = (float) str_replace(',', '.', (string) ($in['limit'] ?? ''));
  if (!isset(NRN_CHAT_MODELS[$id])) fail('Изберете модел.', 'Choose a model.');
  if ($lim < 0.01 || $lim > 100) fail('Месечният таван трябва да е между 0,01 и 100 долара.', 'The monthly limit must be between 0.01 and 100 dollars.');
  $key = trim((string) ($in['key'] ?? ''));
  if ($key !== '' && !preg_match('/^[\x21-\x7e]{16,400}$/', $key)) fail('Ключът не изглежда правилен. Копирайте го отново, без интервали.', 'The key does not look right. Copy it again, without spaces.');
  out(['ok' => true, 'chat' => with_chat(function (&$s) use ($id, $lim, $key, $in) {
    $s['model'] = $id; $s['limit'] = $lim;
    if ($key !== '') $s['keys'][$id] = $key; elseif (!empty($in['clear'])) unset($s['keys'][$id]);
    return chat_public($s);
  })]);
}
if ($a !== 'ask') fail('Непознато действие.', 'Unknown action.', 404);

/* ---------- a question ---------- */
session_write_close();            // the answer takes seconds: do not hold the operator's other requests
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
$set = with_chat(fn(&$s) => $s); $id = $set['model']; $key = $set['keys'][$id] ?? ''; $m = NRN_CHAT_MODELS[$id];
if ($key === '') stop('Чатботът още не е включен: липсва ключ.', 'The assistant is not enabled yet: the key is missing.');
if (($set['use'][chat_month()]['usd'] ?? 0) >= $set['limit']) stop('Месечният таван е достигнат. Можете да го промените в „Чатбот“.', 'The monthly limit has been reached. You can change it in “Chatbot”.');

$kb = json_decode((string) file_get_contents(__DIR__ . '/chat-kb.json'), true);
if (!$kb) stop('Липсва файлът с текстовете на сайта.', 'The file with the site texts is missing.');
$src = implode("\n\n", array_map(fn($s) => "<section url=\"{$s['url']}\" title=\"{$s['title'][$l]}\">\n{$s[$l]}\n</section>", $kb));
$sys = str_replace(['{LANG}', '{SITE}'], [$l === 'bg' ? 'Bulgarian' : 'English', $src], (string) file_get_contents(__DIR__ . '/chat-prompt.txt'));
$msgs = [];
foreach (array_slice((array) ($in['h'] ?? []), -NRN_CHAT_TURNS) as $h)
  if (is_string($h['t'] ?? null) && $h['t'] !== '') $msgs[] = ['role' => ($h['r'] ?? '') === 'a' ? 'assistant' : 'user', 'content' => mb_substr($h['t'], 0, 2000)];
while ($msgs && $msgs[0]['role'] !== 'user') array_shift($msgs);
$msgs[] = ['role' => 'user', 'content' => $q];

$body = ['model' => $m['model'], 'stream' => true] + $m['extra'];
if ($id === 'claude') {
  $hd = ["x-api-key: $key", 'anthropic-version: 2026-10-21'];
  $body += ['system' => [['type' => 'text', 'text' => $sys, 'cache_control' => ['type' => 'ephemeral']]], 'messages' => $msgs];
} else {
  $hd = ["Authorization: Bearer $key"];
  $body += ['messages' => [['role' => 'system', 'content' => $sys], ...$msgs], 'stream_options' => ['include_usage' => true]];
}
$buf = $raw = $why = ''; $any = false; $got = 0; $use = null; $by = '';   // $by: the model the provider says has answered
$c = curl_init(getenv('NRN_CHAT_URL') ?: $m['url']);   // NRN_CHAT_URL: a stand-in server for local tests
curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_HTTPHEADER => [...$hd, 'Content-Type: application/json'], CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE),
  CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 60, CURLOPT_WRITEFUNCTION => function ($c, $d) use (&$buf, &$raw, &$use, &$any, &$why, &$got, &$by) {
    $buf .= $d; if (strlen($raw) < 2000) $raw .= $d;
    while (($p = strpos($buf, "\n")) !== false) {
      $ln = trim(substr($buf, 0, $p)); $buf = substr($buf, $p + 1);
      $e = str_starts_with($ln, 'data:') ? json_decode(substr($ln, 5), true) : null;
      if (!is_array($e)) continue;
      $by = $e['model'] ?? $e['message']['model'] ?? $by;
      if (isset($e['type'])) {   // Claude
        $t = $e['type'] === 'content_block_delta' ? ($e['delta']['text'] ?? '') : '';
        if ($e['type'] === 'message_start') { $u = $e['message']['usage'] ?? []; $use = [$u['input_tokens'] ?? 0, $u['cache_read_input_tokens'] ?? 0, $u['cache_creation_input_tokens'] ?? 0, 0]; }
        if ($e['type'] === 'message_delta') { $use[3] = $e['usage']['output_tokens'] ?? 0; $why = $e['delta']['stop_reason'] ?? $why; }
      } else {                   // OpenAI, Mistral
        $t = $e['choices'][0]['delta']['content'] ?? '';
        if (is_array($t)) $t = implode('', array_map(fn($x) => ($x['type'] ?? '') === 'text' ? $x['text'] : '', $t));
        $why = $e['choices'][0]['finish_reason'] ?? $why;
        /* uncached input is counted at the (dearer) cache-write price, so the estimate is never too low */
        if (!empty($e['usage'])) { $u = $e['usage']; $k = $u['prompt_tokens_details']['cached_tokens'] ?? 0; $use = [0, $k, ($u['prompt_tokens'] ?? 0) - $k, $u['completion_tokens'] ?? 0]; }
      }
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
  $use ??= [0, 0, (int) (mb_strlen($sys) / 1.5), $got + 1000];
  $usd = array_sum(array_map(fn($n, $p) => $n * $p, $use, $m['price'])) / 1e6;
  with_chat(function (&$s) use ($usd, $by) { if (is_string($by) && $by !== '') $s['last'] = ['model' => mb_substr($by, 0, 80), 'at' => time()]; $k = chat_month(); $u = $s['use'][$k] ?? ['n' => 0, 'usd' => 0]; $s['use'][$k] = ['n' => $u['n'] + 1, 'usd' => round($u['usd'] + $usd, 7)]; });
}
if ($code !== 200 || !$any) {
  error_log("nrn chat: $id HTTP $code " . curl_error($c) . " $why " . preg_replace('/(sk-|key)[\w*-]{6,}/i', '$1…', substr($raw, 0, 400)));
  if ($code === 401) stop('Ключът не е приет. Проверете го в „Чатбот“.', 'The key was not accepted. Check it in “Chatbot”.');
  if ($code === 402 || $code === 429) stop('Услугата е заета или предплатената сума е изчерпана. Опитайте след малко.', 'The service is busy or the prepaid credit has run out. Please try again shortly.');
  if ($code === 403 || $code === 404) stop('Акаунтът няма достъп до този модел.', 'The account has no access to this model.');
  stop('Помощникът не успя да отговори. Опитайте отново.', 'The assistant could not answer. Please try again.');
}
send(['done' => 1]);
