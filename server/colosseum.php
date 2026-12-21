<?php
declare(strict_types=1);

function colosseumReleaseTime(): int {
    return (new DateTimeImmutable('2026-12-26 00:00:00', new DateTimeZone('Europe/Rome')))->getTimestamp();
}
function colosseumTicketsAvailable(int $now): bool { return $now >= colosseumReleaseTime(); }

function handleColosseumTickets(string $action): never {
    // Enforce the release on every request, including PDF/image URLs and the name list.
    if (!colosseumTicketsAvailable(time())) {
        respond(['locked'=>true, 'releaseAt'=>'2026-12-26T00:00:00+01:00',
            'error'=>'Tickets open on Day 5, Saturday 26 December, at midnight Italy time.'], 423);
    }
    $directory = dirname(__DIR__) . '/colosseum-tickets';
    $index = $directory . '/index.json';
    if (!is_file($index)) respond(['error'=>'Tickets are not available yet.'], 503);
    $items = json_decode((string)file_get_contents($index), true);
    if (!is_array($items)) respond(['error'=>'Tickets are not available yet.'], 503);
    if ($action === 'colosseumTickets') {
        respond(['items'=>array_map(static fn(array $item): array => ['id'=>$item['id'], 'name'=>$item['name']], $items)]);
    }
    $id = $_GET['id'] ?? '';
    $format = $_GET['format'] ?? 'pdf';
    if (!is_string($id) || !preg_match('/^[a-f0-9]{24}$/D', $id) || !in_array($format, ['pdf','image'], true)) {
        respond(['error'=>'Ticket not found.'], 404);
    }
    $found = false;
    foreach ($items as $item) if (($item['id'] ?? '') === $id) { $found = true; break; }
    if (!$found) respond(['error'=>'Ticket not found.'], 404);
    $extension = $format === 'image' ? 'jpg' : 'pdf';
    $file = $directory . '/' . $id . '.' . $extension;
    if (!is_file($file)) respond(['error'=>'Ticket not found.'], 404);
    session_write_close();
    header('Content-Type: ' . ($format === 'image' ? 'image/jpeg' : 'application/pdf'));
    header('Content-Disposition: inline; filename="colosseum-ticket.' . $extension . '"');
    header('Content-Length: ' . filesize($file));
    readfile($file);
    exit;
}
