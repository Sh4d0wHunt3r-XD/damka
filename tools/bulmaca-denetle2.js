// Bulmacaların yeni motorla derin denetimi.
// Girdi: public/puzzles.json (eski) + tools/bulmaca-yeni.json (yeni). Çıktı: public/puzzles.json
// Her bulmacada:
//   - çözenin her hamlesi en iyi hamle olmalı ve ikinciden en az 120 (1,2 taş) iyi olmalı
//   - rakibin her cevabı en iyi savunmaya 40 puan yakın olmalı (yoksa savunma mantıksız)
//   - sonunda en az 1 taş kazanç ya da oyunun bitmesi olmalı
//   node tools/bulmaca-denetle2.js [hamle başına ms] [paralel]
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');

if (isMainThread) {
  const ms = Number(process.argv[2] || 1000);
  const par = Number(process.argv[3] || 11);
  const old = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'puzzles.json'), 'utf8')).map((p) => ({ ...p, kaynak: 'eski' }));
  const yeniFile = path.join(__dirname, 'bulmaca-yeni.json');
  const yeni = fs.existsSync(yeniFile) ? JSON.parse(fs.readFileSync(yeniFile, 'utf8')).map((p) => ({ ...p, kaynak: 'yeni' })) : [];
  const seen = new Set();
  const all = [];
  for (const p of yeni.concat(old)) { const k = p.b + p.s; if (!seen.has(k)) { seen.add(k); all.push(p); } }
  const keep = [];
  const why = {};
  const by = { eski: [0, 0], yeni: [0, 0] };
  let next = 0, done = 0;
  const t0 = Date.now();
  const finish = () => {
    keep.sort((a, b) => a.r - b.r);
    keep.forEach((p, i) => { p.id = i + 1; delete p.kaynak; });
    fs.writeFileSync(path.join(ROOT, 'public', 'puzzles.json'), JSON.stringify(keep));
    const lv = { kolay: 0, orta: 0, zor: 0 };
    for (const p of keep) lv[p.r < 1000 ? 'kolay' : p.r < 1400 ? 'orta' : 'zor']++;
    console.log(`\n${all.length} bulmacadan ${keep.length} kaldı (kolay ${lv.kolay}, orta ${lv.orta}, zor ${lv.zor})`);
    console.log(`eski: ${by.eski[1]}/${by.eski[0]} geçti, yeni: ${by.yeni[1]}/${by.yeni[0]} geçti`);
    console.log('atılma sebepleri:', why, `${Math.round((Date.now() - t0) / 1000)} sn`);
  };
  for (let i = 0; i < par; i++) {
    const w = new Worker(__filename, { workerData: { ms } });
    const give = () => { if (next >= all.length) { w.postMessage(null); return; } w.postMessage(all[next++]); };
    w.on('message', ({ p, ok, reason }) => {
      by[p.kaynak][0]++;
      if (ok) { keep.push(p); by[p.kaynak][1]++; } else why[reason] = (why[reason] || 0) + 1;
      done++;
      if (done % 100 === 0) process.stderr.write(`  ${done}/${all.length}\n`);
      if (done === all.length) finish();
      give();
    });
    w.on('error', (e) => console.error(e));
    give();
  }
} else {
  const D = require(path.join(ROOT, 'public', 'rules.js'));
  const RM = require(path.join(ROOT, 'public', 'damka-motor.js'));
  const PCH = { '.': 0, w: 1, W: 2, b: -1, B: -2 };
  const material = (b, side) => { let s = 0; for (const x of b) if (x) s += (x > 0 ? 1 : -1) * (Math.abs(x) === 2 ? 300 : 100); return s * side; };
  const ready = RM.load(fs.readFileSync(path.join(ROOT, 'public', 'damka-motor.wasm')));
  parentPort.on('message', async (p) => {
    if (!p) process.exit(0);
    const m = await ready;
    m.clear();
    const b = new Int8Array(64);
    for (let i = 0; i < 64; i++) b[i] = PCH[p.b[i]];
    const m0 = material(b, p.s);
    let side = p.s;
    let reason = null;
    for (let k = 0; k < p.sol.length && !reason; k++) {
      const n = p.sol[k];
      const legal = D.genMoves(b, side);
      const mv = legal.find((x) => D.notation(x) === n);
      if (!mv) { reason = 'yasadışı'; break; }
      if (legal.length > 1) {
        const r = m.think(b, side, { exact: true, timeMs: workerData.ms });
        const best = r.list[0], mine = r.list.find((x) => x.n === n), second = r.list.find((x) => x.n !== n);
        if (side === p.s) {
          if (best.n !== n) reason = 'çözüm en iyi hamle değil';
          else if (second && best.score - second.score < 120) reason = 'birden çok doğru hamle';
        } else if (mine && best.score - mine.score > 40) reason = 'rakibin cevabı mantıksız';
      }
      D.makeMove(b, mv);
      side = -side;
    }
    if (!reason) {
      const over = !D.genMoves(b, -p.s).length && side === -p.s;
      if (!over && material(b, p.s) - m0 < 100) reason = 'kazanç yok';
    }
    parentPort.postMessage({ p, ok: !reason, reason });
  });
}
