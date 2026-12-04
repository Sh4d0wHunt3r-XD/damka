// Bot seviye merdiveni ölçümü: her seviye bir üstüyle oynar, aradaki Elo farkı çıkar.
// Botlar tarayıcıdaki gibi oynar: WebAssembly motoru + (zayıf seviyelerde) hata payı.
//   node tools/seviye-olc.js <seviyeler.json | ai> [her çift için oyun] [paralel] [ilk] [son]
// "ai": uygulamanın kullandığı public/ai.js LEVELS (insan modeli dahil) ölçülür.
// seviyeler.json: [{ "name", "maxDepth", "timeMs", "noise", "exact" }, …]
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');

if (isMainThread) {
  require(path.join(ROOT, 'public', 'rules.js'));
  const AIm = require(path.join(ROOT, 'public', 'ai.js'));
  const levels = process.argv[2] === 'ai'
    ? AIm.LEVELS.map((l, i) => ({ ...l, name: 'Seviye ' + (i + 1) }))
    : JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const per = Number(process.argv[3] || 100);
  const par = Number(process.argv[4] || 10);
  const first = Number(process.argv[5] || 0);
  const last = Math.min(levels.length - 1, Number(process.argv[6] || levels.length - 1));
  const opens = fs.readFileSync(path.join(ROOT, 'motor', 'acilislar.txt'), 'utf8').trim().split(/\r?\n/).map((l) => l.trim().split(/\s+/));
  const jobs = [];
  for (let i = first; i < last; i++) for (let k = 0; k < per; k++) jobs.push({ i, k, open: opens[(Math.floor(k / 2) * 7 + i) % opens.length], upWhite: k % 2 === 0 });
  const res = {};
  let next = 0, done = 0;
  const t0 = Date.now();
  const report = () => {
    const elo = (s) => -400 * Math.log10(1 / Math.min(0.995, Math.max(0.005, s)) - 1);
    let cum = 0;
    console.log('\nseviye çifti                    üst seviyenin skoru   fark (Elo)   toplam');
    for (let i = first; i < last; i++) {
      const r = res[i] || { w: 0, d: 0, l: 0 };
      const n = r.w + r.d + r.l;
      const s = (r.w + r.d / 2) / n;
      const e = elo(s);
      cum += e;
      console.log(`${String(i + 1).padStart(2)} ${levels[i].name.padEnd(14)} → ${String(i + 2).padStart(2)} ${levels[i + 1].name.padEnd(14)}  +${r.w} =${r.d} -${r.l}  %${(s * 100).toFixed(0).padStart(3)}   ${e >= 0 ? '+' : ''}${e.toFixed(0).padStart(4)}   ${cum.toFixed(0).padStart(5)}`);
    }
    console.log(`süre ${Math.round((Date.now() - t0) / 1000)} sn`);
  };
  for (let w = 0; w < par; w++) {
    const wk = new Worker(__filename, { workerData: { levels } });
    const give = () => { if (next >= jobs.length) { wk.postMessage(null); return; } wk.postMessage(jobs[next++]); };
    wk.on('message', (m) => {
      const r = res[m.i] || (res[m.i] = { w: 0, d: 0, l: 0 });
      if (m.res > 0) r.w++; else if (m.res < 0) r.l++; else r.d++;
      done++;
      if (done % 50 === 0) process.stderr.write(`  ${done}/${jobs.length}\n`);
      if (done === jobs.length) report();
      give();
    });
    wk.on('error', (e) => console.error(e));
    give();
  }
} else {
  const D = require(path.join(ROOT, 'public', 'rules.js'));
  const AI = require(path.join(ROOT, 'public', 'ai.js'));
  const RM = require(path.join(ROOT, 'public', 'damka-motor.js'));
  const PCH = { '.': 0, w: 1, W: 2, b: -1, B: -2 };
  const ready = RM.load(fs.readFileSync(path.join(ROOT, 'public', 'damka-motor.wasm')));
  parentPort.on('message', async (job) => {
    if (!job) process.exit(0);
    const m = await ready;
    const lo = workerData.levels[job.i], hi = workerData.levels[job.i + 1];
    const g = new D.Game();
    g.b = new Int8Array(64);
    for (let i = 0; i < 64; i++) g.b[i] = PCH[job.open[0][i]];
    g.side = job.open[1] === 'b' ? -1 : 1;
    g.reps.clear(); g._countRep(1); g._refresh();
    m.clear();
    let plies = 0;
    while (!g.result && plies < 300) {
      const upTurn = (g.side > 0) === job.upWhite;
      const lv = upTurn ? hi : lo;
      const think = (b, s, o) => m.think(b, s, o);
      const pick = AI.chooseBotMove(think, g.b, g.side, { ...lv, timeMs: lv.timeMs || 1000, maxDepth: lv.maxDepth || 0 }, Math.random);
      if (!g.playNotation(pick.n)) break;
      plies++;
    }
    const w = g.result ? g.result.winner : 0;
    parentPort.postMessage({ i: job.i, res: job.upWhite ? w : -w });
  });
}
