// Bulmaca üretici, ikinci sürüm: yeni Damka Motor (WebAssembly) ile.
// Güçlü botların (seviye ~8-12 ayarları) kendi aralarındaki oyunlarından doğal konumlar alır,
// çözümün her adımında tek doğru hamle olanları tools/bulmaca-yeni.json'a yazar.
//   node tools/bulmaca-uret2.js [dakika] [işçi sayısı]
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'bulmaca-yeni.json');
const CH = { 0: '.', 1: 'w', 2: 'W', '-1': 'b', '-2': 'B' };
const material = (b, side) => { let s = 0; for (const p of b) if (p) s += (p > 0 ? 1 : -1) * (Math.abs(p) === 2 ? 300 : 100); return s * side; };

if (isMainThread) {
  const minutes = Number(process.argv[2] || 20);
  const n = Number(process.argv[3] || 11);
  const found = new Map();
  if (fs.existsSync(OUT)) for (const p of JSON.parse(fs.readFileSync(OUT, 'utf8'))) found.set(p.b + p.s, p);
  const t0 = Date.now();
  let alive = n;
  const save = () => {
    fs.writeFileSync(OUT, JSON.stringify([...found.values()]));
    console.log(`${Math.round((Date.now() - t0) / 1000)} sn: ${found.size} bulmaca`);
  };
  for (let i = 0; i < n; i++) {
    const w = new Worker(__filename, { workerData: { seed: Date.now() + i * 7919, until: t0 + minutes * 60000 } });
    w.on('message', (p) => { if (!found.has(p.b + p.s)) found.set(p.b + p.s, p); });
    w.on('error', (e) => console.error('işçi hatası', e));
    w.on('exit', () => { if (--alive === 0) { save(); console.log('bitti'); } });
  }
  const iv = setInterval(() => { save(); if (!alive) clearInterval(iv); }, 60000);
} else {
  const D = require(path.join(ROOT, 'public', 'rules.js'));
  const AI = require(path.join(ROOT, 'public', 'ai.js'));
  const RM = require(path.join(ROOT, 'public', 'damka-motor.js'));
  let seed = workerData.seed | 0;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

  (async () => {
    const wasm = fs.readFileSync(path.join(ROOT, 'public', 'damka-motor.wasm'));
    const S = await RM.load(wasm); // çözen taraf
    const P = await RM.load(wasm); // savunan taraf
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
          const r = S.think(b, mover, { exact: true, timeMs: 700 });
          const best = r.list[0], second = r.list[1];
          if (second && best.score - second.score < 150) return null; // tek doğru hamle yok
          if (best.score < 100) return null;
          const m = legal.find((x) => D.notation(x) === best.n);
          if (ply === 0) firstQuiet = !m.caps.length;
          D.makeMove(b, m); sol.push(best.n); sm++;
          if (m.promote) promoted = true;
          const opp = D.genMoves(b, -side);
          if (!opp.length) return { sol, sm, sac, promoted, firstQuiet, win: true, gain: material(b, side) - m0 };
          const oppCap = opp[0].caps.length > 0;
          if (oppCap) sac++;
          const gain = material(b, side) - m0;
          if (!oppCap && gain >= 100) {
            const chk = P.think(b, -side, { timeMs: 400 });
            if (chk.list[0].score > -100) return null; // kazanç kalıcı değil
            return { sol, sm, sac, promoted, firstQuiet, win: false, gain };
          }
          if (sm >= 6) return null;
        } else {
          const r = P.think(b, mover, { timeMs: 400 });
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
      if (Math.abs(material(b, side)) > 100) return;
      const c = D.countPieces(b);
      if (c.w + c.b < 8) return;
      const q = S.think(b, side, { exact: true, timeMs: 200, maxDepth: 5 });
      if (q.list.length < 2 || q.list[0].score < 120 || q.list[0].score - q.list[1].score < 150) return;
      const line = buildLine(b, side);
      if (!line) return;
      // tek hamlelik bulmaca sadece sessiz (tehdit) hamleyse ve dama çıkarmaktan ibaret değilse
      if (line.sol.length === 1 && (line.sol[0].includes('x') || line.promoted)) return;
      const r = Math.max(500, Math.min(2300, 700 + 230 * (line.sm - 1) + 170 * line.sac + (line.firstQuiet ? 130 : 0) + (line.promoted ? 40 : 0)));
      const th = [];
      if (line.sac) th.push('fedakarlik');
      if (line.promoted) th.push('dama');
      if (line.win) th.push('bitirici');
      if (line.sm === 1) th.push('tek');
      parentPort.postMessage({ b: Array.prototype.map.call(b, (p) => CH[p]).join(''), s: side, sol: line.sol, r, g: Math.round(line.gain / 100), th, v: 2 });
    }

    // Doğal konumlar: orta-güçlü botların (hata paylı) birbirine karşı oyunları
    const cfg = [7, 8, 9, 10, 11].map((lv) => AI.LEVELS[lv - 1]);
    const G = await RM.load(wasm);
    while (Date.now() < workerData.until) {
      const g = new D.Game();
      const a = cfg[Math.floor(rand() * cfg.length)], z = cfg[Math.floor(rand() * cfg.length)];
      const opening = 2 + Math.floor(rand() * 4);
      while (!g.result && g.history.length < 160 && Date.now() < workerData.until) {
        if (g.history.length < opening) { g.play(g.legal[Math.floor(rand() * g.legal.length)]); continue; }
        if (g.history.length >= 8) consider(g.b, g.side);
        const lv = g.side > 0 ? a : z;
        const res = G.think(g.b, g.side, { exact: true, maxDepth: lv.maxDepth, timeMs: 300 });
        g.playNotation(AI.pickMove(res, lv.noise, rand).n);
      }
    }
    process.exit(0);
  })();
}
