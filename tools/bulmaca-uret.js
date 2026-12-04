// Bulmaca üretici: botları kendi aralarında oynatır, kombinasyon fırsatı çıkan
// konumları bulur, çözümün her adımı tek doğru hamle olanları public/puzzles.json'a yazar.
//   node tools/bulmaca-uret.js [dakika] [işçi sayısı]
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path');
const fs = require('fs');

const D = require('../public/rules.js');
const AI = require('../public/ai.js');

const OUT = path.join(__dirname, '..', 'public', 'puzzles.json');
const CH = { 0: '.', 1: 'w', 2: 'W', '-1': 'b', '-2': 'B' };

function material(b, side) {
  let s = 0;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    s += (p > 0 ? 1 : -1) * (p === 2 || p === -2 ? 300 : 100);
  }
  return s * side;
}

if (isMainThread) {
  const minutes = Number(process.argv[2] || 12);
  const n = Number(process.argv[3] || 10);
  const found = new Map();
  if (fs.existsSync(OUT)) for (const p of JSON.parse(fs.readFileSync(OUT, 'utf8'))) found.set(p.b + p.s, p);
  const t0 = Date.now();
  let alive = n;
  const save = () => {
    const list = [...found.values()].sort((a, b) => a.r - b.r);
    list.forEach((p, i) => { p.id = i + 1; });
    fs.writeFileSync(OUT, JSON.stringify(list));
    const by = { kolay: 0, orta: 0, zor: 0 };
    for (const p of list) by[p.r < 1000 ? 'kolay' : p.r < 1400 ? 'orta' : 'zor']++;
    console.log(`${Math.round((Date.now() - t0) / 1000)} sn: ${list.length} bulmaca (kolay ${by.kolay}, orta ${by.orta}, zor ${by.zor})`);
  };
  for (let i = 0; i < n; i++) {
    const w = new Worker(__filename, { workerData: { seed: Date.now() + i * 7919, until: t0 + minutes * 60000 } });
    w.on('message', (p) => { if (!found.has(p.b + p.s)) found.set(p.b + p.s, p); });
    w.on('error', (e) => console.error('işçi hatası', e));
    w.on('exit', () => { if (--alive === 0) { save(); console.log('bitti'); } });
  }
  const iv = setInterval(() => { save(); if (!alive) clearInterval(iv); }, 30000);
} else {
  let seed = workerData.seed | 0;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const S = new AI.Searcher();
  const P = new AI.Searcher();
  const seen = new Set();

  function buildLine(b0, side) {
    const b = Int8Array.from(b0);
    const m0 = material(b, side);
    const sol = [];
    let mover = side, sac = 0, sm = 0, promoted = false, firstQuiet = false;
    for (let ply = 0; ply < 13; ply++) {
      const legal = D.genMoves(b, mover);
      if (!legal.length) return null;
      if (mover === side) {
        if (ply === 0 && legal.length === 1) return null;
        const r = S.think(b, mover, { exact: true, timeMs: 450, maxDepth: 16 });
        const best = r.list[0], second = r.list[1];
        if (second && best.score - second.score < 120) return null; // tek doğru hamle yok
        if (best.score < 90) return null;
        const m = legal.find((x) => D.notation(x) === best.n);
        if (ply === 0) firstQuiet = !m.caps.length;
        D.makeMove(b, m); sol.push(best.n); sm++;
        if (m.promote) promoted = true;
        const oppMoves = D.genMoves(b, -side);
        if (!oppMoves.length) return { sol, sm, sac, promoted, firstQuiet, win: true, gain: material(b, side) - m0 };
        const oppCap = oppMoves[0].caps.length > 0;
        if (oppCap) sac++;
        const gain = material(b, side) - m0;
        if (!oppCap && gain >= 100) {
          // kazanç kalıcı mı? rakibin en iyi savunmasında bile önde olmalı
          const chk = P.think(b, -side, { timeMs: 250, maxDepth: 14 });
          if (chk.list[0].score > -80) return null;
          return { sol, sm, sac, promoted, firstQuiet, win: false, gain };
        }
        if (sm >= 6) return null;
      } else {
        const r = P.think(b, mover, { timeMs: 250, maxDepth: 14 });
        const m = legal.find((x) => D.notation(x) === r.list[0].n);
        D.makeMove(b, m); sol.push(r.list[0].n);
      }
      mover = -mover;
    }
    return null;
  }

  function consider(b, side) {
    const key = D.posKey(b, side);
    if (seen.has(key)) return;
    seen.add(key);
    const m0 = material(b, side);
    if (Math.abs(m0) > 100) return;
    const c = D.countPieces(b);
    if (c.w + c.b < 6) return;
    const q = S.think(b, side, { exact: true, timeMs: 60, maxDepth: 4 });
    if (q.list.length < 2 || q.list[0].score < 120 || q.list[0].score - q.list[1].score < 150) return;
    const line = buildLine(b, side);
    if (!line) return;
    // boştaki taşı tek hamlede dama çıkarmak bulmaca sayılmaz
    if (line.sol.length === 1 && !line.sol[0].includes('x') && line.promoted) return;
    const r = Math.max(500, Math.min(2300, 700 + 230 * (line.sm - 1) + 170 * line.sac + (line.firstQuiet ? 130 : 0) + (line.promoted ? 40 : 0)));
    const th = [];
    if (line.sac) th.push('fedakarlik');
    if (line.promoted) th.push('dama');
    if (line.win) th.push('bitirici');
    if (line.sm === 1) th.push('tek');
    parentPort.postMessage({
      b: Array.prototype.map.call(b, (p) => CH[p]).join(''), s: side, sol: line.sol, r,
      g: Math.round(line.gain / 100), th,
    });
  }

  const cfg = [2, 3, 4, 5, 6].map((lv) => ({ ...AI.LEVELS[lv - 1], timeMs: 80, maxDepth: Math.min(AI.LEVELS[lv - 1].maxDepth, 5) }));
  while (Date.now() < workerData.until) {
    const g = new D.Game();
    const a = cfg[Math.floor(rand() * cfg.length)], z = cfg[Math.floor(rand() * cfg.length)];
    const opening = 2 + Math.floor(rand() * 5);
    while (!g.result && g.history.length < 160 && Date.now() < workerData.until) {
      if (g.history.length < opening) { g.play(g.legal[Math.floor(rand() * g.legal.length)]); continue; }
      if (g.history.length >= 6) consider(g.b, g.side);
      const lv = g.side > 0 ? a : z;
      const res = S.think(g.b, g.side, lv);
      g.playNotation(AI.pickMove(res, lv.noise, rand).n);
    }
  }
}
