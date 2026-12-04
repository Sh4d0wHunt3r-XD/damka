// Motor testi: hız ve seviyeler arası güç farkı. node test/motor.test.js
const D = require('../public/rules.js');
const AI = require('../public/ai.js');

const s = new AI.Searcher();
const g0 = new D.Game();
for (const ms of [300, 1000, 3000]) {
  s.clear();
  const r = s.think(g0.b, 1, { timeMs: ms });
  console.log(`başlangıç, ${ms} ms: derinlik ${r.depth}, ${r.nodes} düğüm, ${Math.round(r.nodes / r.ms)}k düğüm/sn, en iyi ${r.list[0].n} (${r.list[0].score})`);
}

let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

function playMatch(cfgA, cfgB, games) {
  const score = { A: 0, B: 0, draw: 0 };
  let plyTotal = 0;
  const sa = new AI.Searcher(), sb = new AI.Searcher();
  for (let i = 0; i < games; i++) {
    const aWhite = i % 2 === 0;
    const g = new D.Game();
    sa.clear(); sb.clear();
    // açılışta çeşitlilik için ilk iki hamle rastgele
    for (let k = 0; k < 2; k++) g.play(g.legal[Math.floor(rand() * g.legal.length)]);
    while (!g.result && g.history.length < 300) {
      const aTurn = (g.side > 0) === aWhite;
      const cfg = aTurn ? cfgA : cfgB;
      const r = (aTurn ? sa : sb).think(g.b, g.side, cfg);
      const pick = AI.pickMove(r, cfg.noise, rand);
      g.playNotation(pick.n);
    }
    plyTotal += g.history.length;
    const w = g.result ? g.result.winner : 0;
    if (w === 0) score.draw++;
    else if ((w > 0) === aWhite) score.A++; else score.B++;
  }
  return { ...score, avgPly: Math.round(plyTotal / games) };
}

const L = (n) => AI.LEVELS[n - 1];
const fast = (lv, ms) => ({ ...lv, timeMs: Math.min(lv.timeMs, ms) });
console.log('seviye 7 (150ms) - seviye 3:', playMatch(fast(L(7), 150), L(3), 10));
console.log('seviye 5 - seviye 2:', playMatch(L(5), L(2), 10));
console.log('seviye 2 - seviye 1:', playMatch(L(2), L(1), 10));
console.log('derin (400ms) - sığ (100ms):', playMatch({ timeMs: 400 }, { timeMs: 100 }, 10));
