<?php
declare(strict_types=1);
function christmasDinnerChoices(array $data, int $day): array {
    $fields = $day !== 4 ? ['name','starter','main','dessert'] : ['name','menu'];
    $choices = [];
    foreach (($data[(string)$day] ?? []) as $row) {
        if (!is_array($row) || !is_string($row['name'] ?? null) || trim($row['name']) === '') continue;
        $choice = [];
        foreach ($fields as $field) $choice[$field] = is_string($row[$field] ?? null) ? $row[$field] : '';
        $choices[] = $choice;
    }
    return $choices;
}
function handleChristmasDinnerChoices(): never {
    $day = filter_var($_GET['day'] ?? null, FILTER_VALIDATE_INT);
    if (!in_array($day, [3,4,10], true)) respond(['error'=>'Dinner unavailable.'],400);
    $file = __DIR__ . '/../data/christmas-dinners.json';
    $data = is_file($file) ? json_decode(file_get_contents($file),true) : null;
    if (!is_array($data) || !isset($data[(string)$day])) respond(['error'=>'Menu choices are temporarily unavailable. Please try again.'],503);
    respond(['choices'=>christmasDinnerChoices($data,$day)]);
}
