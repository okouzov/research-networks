<?php
/* NRN BG member area — "Ресурси": links to technical information and software, for members and operators.
     GET ?a=list   the links below (only after signing in)
   To add a link, add a row to NRN_RESOURCES: [title, address]. Titles are shown as written in both languages. */
require __DIR__ . '/lib.php';

const NRN_RESOURCES = [
  ['MikroTik Networking and RouterOS Configuration Guide (Google account needed)', 'https://notebooklm.google.com/notebook/78c0b134-97f4-44b9-8a62-b93703f52a60'],
];

need_login();
if (($_GET['a'] ?? '') !== 'list') fail('Непознато действие.', 'Unknown action.', 404);
out(['ok' => true, 'items' => array_map(fn($r) => ['title' => $r[0], 'url' => $r[1]], NRN_RESOURCES)]);
