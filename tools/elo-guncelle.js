// Seviye ölçümünün sonucundan (tools/seviye-sonuc.txt) botların Elo'larını hesaplayıp
// public/app.js içindeki BOT_ELO satırına yazar.
// Ölçek: tam güçteki 0,3 saniyelik bot (seviye 13) 2460'ta sabit; altındakiler ölçülen
// farklarla, 14 ve 15 düşünme süresi farkından tahmin (+150, +130).
//   node tools/elo-guncelle.js
const fs = require('fs');
const path = require('path');
const res = fs.readFileSync(path.join(__dirname, 'seviye-sonuc.txt'), 'utf8');
const diffs = [];
for (const line of res.split(/\r?\n/)) {
  const m = line.match(/^\s*(\d+)\s.*→\s*(\d+)\s.*%\s*\d+\s+([+-])\s*(\d+)\s+-?\d+\s*$/);
  if (m) diffs[Number(m[1])] = (m[3] === '-' ? -1 : 1) * Number(m[4]);
}
const pairs = diffs.filter((d) => d !== undefined);
if (pairs.length !== 12) {
  console.log(`beklenen 12 seviye farkı, bulunan ${pairs.length}; app.js değiştirilmedi`);
  process.exit(1);
}
// c[k] = seviye 1'e göre toplam fark
const c = [0, 0];
for (let k = 1; k <= 12; k++) c[k + 1] = c[k] + diffs[k];
const elo = [0];
for (let k = 1; k <= 13; k++) elo[k] = Math.round((2460 - (c[13] - c[k])) / 10) * 10;
elo[14] = 2610;
elo[15] = 2740;
const file = path.join(__dirname, '..', 'public', 'app.js');
const src = fs.readFileSync(file, 'utf8');
const re = /const BOT_ELO = \[[^\]]*\];/;
if (!re.test(src)) { console.log('BOT_ELO satırı bulunamadı'); process.exit(1); }
fs.writeFileSync(file, src.replace(re, `const BOT_ELO = [${elo.join(', ')}];`));
console.log('yeni bot Elo\'ları:', elo.slice(1).join(', '));
