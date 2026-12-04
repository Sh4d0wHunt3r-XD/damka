# İkinci tur: dama değeri ve hareketlilik birlikte. B = king=420 (ilk turun en iyisi).
$motor = Join-Path $PSScriptRoot 'target\release\damka.exe'
$ac = Join-Path $PSScriptRoot 'acilislar.txt'
foreach ($a in 'king=520', 'king=420,king_mob=3', 'king=480,king_mob=3') {
  & $motor match --a $a --b king=420 --ms 50 --games 400 --threads 11 --openings $ac 2>$null
}
