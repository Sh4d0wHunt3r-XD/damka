# Değerlendirme ağırlıklarının denenmesi: A = değişiklik, B = varsayılan. Elo pozitifse değişiklik iyi.
$motor = Join-Path $PSScriptRoot 'target\release\damka.exe'
$ac = Join-Path $PSScriptRoot 'acilislar.txt'
foreach ($a in 'king=420', 'king=270', 'support=6', 'center=4', 'king_mob=3', 'tempo=6') {
  & $motor match --a $a --b base --ms 50 --games 400 --threads 11 --openings $ac 2>$null
}
