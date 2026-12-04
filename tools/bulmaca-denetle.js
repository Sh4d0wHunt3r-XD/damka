// Bulmaca denetimi: her çözümü kurallarla yeniden oynatır, kazanç gerçek mi bakar,
// basit "boştaki taşı dama çıkar" bulmacalarını atar ve numaraları yeniden verir.
//   node tools/bulmaca-denetle.js
const fs = require('fs');
const path = require('path');
const D = require('../public/rules.js');

const FILE = path.join(__dirname, '..', 'public', 'puzzles.json');
const PCH = { '.': 0, w: 1, W: 2, b: -1, B: -2 };
const material = (b, side) => {
  let s = 0;
  for (const p of b) if (p) s += (p > 0 ? 1 : -1) * (Math.abs(p) === 2 ? 300 : 100);
  return s * side;
};

const list = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const keep = [];
const why = { yasadisi: 0, kazancyok: 0, basit: 0, tekhamleyok: 0 };
for (const p of list) {
  const b = new Int8Array(64);
  for (let i = 0; i < 64; i++) b[i] = PCH[p.b[i]];
  if (D.genMoves(b, p.s).length < 2) { why.tekhamleyok++; continue; }
  const m0 = material(b, p.s);
  let side = p.s, ok = true;
  for (const n of p.sol) {
    const m = D.genMoves(b, side).find((x) => D.notation(x) === n);
    if (!m) { ok = false; break; }
    D.makeMove(b, m);
    side = -side;
  }
  if (!ok) { why.yasadisi++; continue; }
  const finished = !D.genMoves(b, -p.s).length;
  if (!finished && material(b, p.s) - m0 < 100) { why.kazancyok++; continue; }
  if (p.sol.length === 1 && !p.sol[0].includes('x') && (p.th || []).includes('dama')) { why.basit++; continue; }
  keep.push(p);
}
keep.sort((a, b) => a.r - b.r);
keep.forEach((p, i) => { p.id = i + 1; });
fs.writeFileSync(FILE, JSON.stringify(keep));
const by = { kolay: 0, orta: 0, zor: 0 };
for (const p of keep) by[p.r < 1000 ? 'kolay' : p.r < 1400 ? 'orta' : 'zor']++;
console.log(`${list.length} bulmacadan ${keep.length} kaldı (kolay ${by.kolay}, orta ${by.orta}, zor ${by.zor})`);
console.log('atılanlar:', why);
