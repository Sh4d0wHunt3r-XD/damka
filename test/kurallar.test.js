// Kural motoru testleri: node test/kurallar.test.js
const assert = require('assert');
const D = require('../public/rules.js');

function board(spec) {
  // spec: { w: ['d4'], W: ['a1'] (dama), b: [...], B: [...] }
  const b = new Int8Array(64);
  const put = (list, v) => (list || []).forEach((n) => { b[D.sqFromName(n)] = v; });
  put(spec.w, D.WM); put(spec.W, D.WK); put(spec.b, D.BM); put(spec.B, D.BK);
  return b;
}
const names = (moves) => moves.map(D.notation).sort();
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.log('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('Türk daması kuralları');

test('başlangıçta beyazın 8 hamlesi var, hepsi ileri', () => {
  const g = new D.Game();
  assert.strictEqual(g.legal.length, 8);
  assert.ok(g.legal.every((m) => m.to - m.from === 8));
});

test('taş ileri ve yana gider, geri gitmez', () => {
  const b = board({ w: ['d4'], b: ['h8'] });
  assert.deepStrictEqual(names(D.genMoves(b, 1)), ['d4-c4', 'd4-d5', 'd4-e4']);
  const b2 = board({ b: ['d5'], w: ['a1'] });
  assert.deepStrictEqual(names(D.genMoves(b2, -1)), ['d5-c5', 'd5-d4', 'd5-e5']);
});

test('yeme zorunlu', () => {
  const b = board({ w: ['d4', 'a2'], b: ['e4'] });
  assert.deepStrictEqual(names(D.genMoves(b, 1)), ['d4xf4']);
});

test('taş geri yiyemez', () => {
  const b = board({ w: ['d4'], b: ['d3'] });
  assert.ok(D.genMoves(b, 1).every((m) => m.caps.length === 0));
});

test('en çok taşı alan yol zorunlu', () => {
  // d4: e4'ü alır (1). c4: c5'i, sonra c7'yi alır (2).
  const b = board({ w: ['d4', 'c4'], b: ['e4', 'c5', 'c7'] });
  assert.deepStrictEqual(names(D.genMoves(b, 1)), ['c4xc6xc8']);
});

test('taş ve dama yemede aynı sayılır', () => {
  const b = board({ w: ['a3', 'h3'], b: ['a4', 'a6'], B: ['h4'] });
  assert.deepStrictEqual(names(D.genMoves(b, 1)), ['a3xa5xa7']);
});

test('dama uçar: uzaktaki taşı yer, arkasındaki her boş kareye konabilir', () => {
  const b = board({ W: ['a1'], b: ['a4'] });
  assert.deepStrictEqual(names(D.genMoves(b, 1)), ['a1xa5', 'a1xa6', 'a1xa7', 'a1xa8']);
});

test('dama araya taş girince yiyemez, iki taşı birden atlayamaz', () => {
  const b = board({ W: ['a1'], b: ['a4', 'a5'] });
  assert.ok(D.genMoves(b, 1).every((m) => m.caps.length === 0));
});

test('çoklu yemede 180 derece geri dönülemez', () => {
  // a4'teki dama a6'yı yiyip a7'ye konsa geri dönüp a2'yi yiyemez.
  const b = board({ W: ['a4'], b: ['a6', 'a2'] });
  const moves = D.genMoves(b, 1);
  assert.ok(moves.every((m) => m.caps.length === 1));
  assert.deepStrictEqual(names(moves), ['a4xa1', 'a4xa7', 'a4xa8']);
});

test('yenen taş hemen kalkar, o kareden yeniden geçilir', () => {
  // a4 x c4 (e4'e kon), x e6 (e7), x d7 (c7), sonra c sütunundan aşağı c4'ün boşalmış karesinden geçip x c2 (c1).
  const b = board({ W: ['a4'], b: ['c4', 'e6', 'd7', 'c2'] });
  const moves = D.genMoves(b, 1);
  assert.ok(moves.length > 0);
  assert.strictEqual(moves[0].caps.length, 4);
  assert.ok(moves.some((m) => m.to === D.sqFromName('c1')));
});

test('son sıraya yiyerek ulaşan taş dama olur ve hamle biter', () => {
  const b = board({ w: ['a6'], b: ['a7', 'b8'] });
  const moves = D.genMoves(b, 1);
  assert.deepStrictEqual(names(moves), ['a6xa8']);
  assert.strictEqual(moves[0].promote, true);
  D.makeMove(b, moves[0]);
  assert.strictEqual(b[D.sqFromName('a8')], D.WK);
  assert.strictEqual(b[D.sqFromName('b8')], D.BM);
});

test('siyah taş 1. sırada dama olur', () => {
  const b = board({ b: ['c2'], w: ['h8'] });
  const m = D.genMoves(b, -1).find((x) => D.notation(x) === 'c2-c1');
  assert.ok(m && m.promote);
});

test('hamlesi kalmayan kaybeder (kilit)', () => {
  const g = new D.Game();
  g.b = board({ w: ['a7'], b: ['a8', 'b7', 'c7'] });
  g.side = 1; g._refresh();
  assert.deepStrictEqual(g.result, { winner: -1, reason: 'kilit' });
});

test('iki tarafta tek taş kalınca berabere', () => {
  const g = new D.Game();
  g.b = board({ W: ['a1'], b: ['h7'] });
  g._refresh();
  assert.strictEqual(g.result.winner, 0);
  assert.strictEqual(g.result.reason, 'tektas');
});

test('aynı konum üçüncü kez gelince berabere', () => {
  const g = new D.Game();
  g.b = board({ W: ['a1', 'b1'], B: ['h8', 'g8'] });
  g.reps.clear(); g._countRep(1); g._refresh();
  const seq = ['a1-a2', 'h8-h7', 'a2-a1', 'h7-h8', 'a1-a2', 'h8-h7', 'a2-a1', 'h7-h8'];
  for (const n of seq) { assert.ok(!g.result, 'erken bitti: ' + n); assert.ok(g.playNotation(n), n); }
  assert.deepStrictEqual(g.result, { winner: 0, reason: 'tekrar' });
});

test('32 dama hamlesi taş alınmadan geçerse berabere', () => {
  const g = new D.Game();
  g.b = board({ W: ['a1', 'c1'], B: ['h8', 'f8'], w: ['e2'], b: ['d7'] });
  g.reps.clear(); g._countRep(1); g._refresh();
  g.playNotation('a1-a2');
  assert.strictEqual(g.kingQuiet, 1);
  g.playNotation('d7-d6'); // taş oynandı: sayaç sıfırlanır
  assert.strictEqual(g.kingQuiet, 0);
  g.kingQuiet = 31;
  g.playNotation('a2-a3');
  assert.deepStrictEqual(g.result, { winner: 0, reason: 'hamlesiniri' });
});

test('geri al konumu ve sırayı geri getirir', () => {
  const g = new D.Game();
  const before = D.posKey(g.b, g.side);
  g.play(g.legal[3]); g.play(g.legal[0]);
  g.undo(); g.undo();
  assert.strictEqual(D.posKey(g.b, g.side), before);
  assert.strictEqual(g.legal.length, 8);
});

test('5000 rastgele oyun: hamle yap/geri al tahtayı bozmaz, taş sayısı tutarlı', () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const results = { 1: 0, '-1': 0, 0: 0 };
  for (let game = 0; game < 5000; game++) {
    const g = new D.Game();
    let plies = 0;
    while (!g.result && plies < 400) {
      for (const m of g.legal) {
        const copy = Int8Array.from(g.b);
        D.makeMove(g.b, m);
        const c0 = D.countPieces(copy), c1 = D.countPieces(g.b);
        const lostOpp = g.side > 0 ? c0.b - c1.b : c0.w - c1.w;
        assert.strictEqual(lostOpp, m.caps.length);
        D.unmakeMove(g.b, m);
        assert.deepStrictEqual(g.b, copy);
      }
      g.play(g.legal[Math.floor(rnd() * g.legal.length)]);
      plies++;
    }
    if (g.result) results[g.result.winner]++;
  }
  console.log('    sonuçlar (beyaz / siyah / berabere):', results[1], results[-1], results[0]);
});

console.log(`\n${passed} test geçti`);
