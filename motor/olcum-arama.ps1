# Arama özelliklerinin tek tek katkısı: A = varsayılan, B = özellik kapalı.
# Elo pozitifse özellik işe yarıyor.
$motor = Join-Path $PSScriptRoot 'target\release\damka.exe'
$ac = Join-Path $PSScriptRoot 'acilislar.txt'
foreach ($b in 'lmr=0', 'asp=0', 'sext=0') {
  & $motor match --a base --b $b --ms 50 --games 400 --threads 11 --openings $ac 2>$null
}
