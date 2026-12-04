// Yeni Rust motorunun hamle üreticisini eski kural motoruyla (rules.js) karşılaştırır.
// Her konumda iki tarafın hamle ağacındaki yaprak sayısı (perft) birebir aynı olmalı.
//   node test/perft.test.js
const { execFileSync } = require('child_process');
const path = require('path');
const D = require('../public/rules.js');

const ROK = path.join(__dirname, '..', 'motor', 'target', 'release', process.platform === 'win32' ? 'damka.exe' : 'damka');
const CH = { 0: '.', 1: 'w', 2: 'W', '-1': 'b', '-2': 'B' };
const enc = (b) => Array.prototype.map.call(b, (p) => CH[p]).join('');
const PCH = { '.': 0, w: 1, W: 2, b: -1, B: -2 };
const dec = (s) => { const b = new Int8Array(64); for (let i = 0; i < 64; i++) b[i] = PCH[s[i]]; return b; };

function perftJs(b, side, d) {
  const moves = D.genMoves(b, side);
  if (d === 1) return moves.length;
  let n = 0;
  for (const m of moves) { D.makeMove(b, m); n += perftJs(b, -side, d - 1); D.unmakeMove(b, m); }
  return n;
}
const perftRs = (s, side, d) => Number(execFileSync(ROK, ['perft', s, side > 0 ? 'w' : 'b', String(d)]).toString().split(' ')[0]);

let fail = 0, checked = 0;
const start = D.initialBoard();
for (let d = 1; d <= 6; d++) {
  const a = perftJs(start, 1, d), r = perftRs(enc(start), 1, d);
  checked++;
  console.log(`başlangıç derinlik ${d}: js ${a}  rust ${r}  ${a === r ? '✓' : '✗'}`);
  if (a !== r) fail++;
}
const puzzles = require('../public/puzzles.json');
const step = Math.max(1, Math.floor(puzzles.length / 100));
for (let i = 0; i < puzzles.length; i += step) {
  const p = puzzles[i];
  const b = dec(p.b);
  for (const side of [p.s, -p.s]) {
    const a = perftJs(b, side, 4), r = perftRs(p.b, side, 4);
    checked++;
    if (a !== r) { fail++; console.log(`✗ bulmaca ${p.id} (${side > 0 ? 'beyaz' : 'siyah'}): js ${a} rust ${r}`); }
  }
}
console.log(`\n${checked} karşılaştırma, ${fail} fark`);
process.exitCode = fail ? 1 : 0;
