# Arka planda tek başına çalışan seviye ölçümü: bitince bot Elo'larını uygulamaya yazar.
# Kayıt: tools\gece-olcum.log, sonuç: tools\seviye-sonuc.txt
$kok = Split-Path $PSScriptRoot -Parent
Set-Location $kok
$log = Join-Path $PSScriptRoot 'gece-olcum.log'
"$(Get-Date -Format 'HH:mm:ss') ölçüm başladı" | Out-File -Encoding utf8 $log
node tools/seviye-olc.js ai 100 11 0 12 2>$null | Out-File -Encoding utf8 (Join-Path $PSScriptRoot 'seviye-sonuc.txt')
"$(Get-Date -Format 'HH:mm:ss') ölçüm bitti" | Out-File -Encoding utf8 -Append $log
node tools/elo-guncelle.js 2>&1 | Out-File -Encoding utf8 -Append $log
"$(Get-Date -Format 'HH:mm:ss') tamam" | Out-File -Encoding utf8 -Append $log
