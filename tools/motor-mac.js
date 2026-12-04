// Yeni Rust motoru (damka serve) ile eski JavaScript motoru (public/ai.js) arasında maç.
// Hamle başına eşit süre, dengeli açılışlar, her açılış iki kez (renkler değişerek).
//   node tools/motor-mac.js [oyun] [ms] [paralel] [yeniMs] [wasm]
//   yeniMs verilirse yeni motor o süreyle oynar.
//   5. argüman "wasm" ise yeni motor, tarayıcıdaki gibi public/damka-motor.wasm üzerinden oynar.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const ROK = path.join(ROOT, 'motor', 'target', 'release', process.platform === 'win32' ? 'damka.exe' : 'damka');
const OPEN = path.join(ROOT, 'motor', 'acilislar.txt');

if (isMainThread) {
  const games = Number(process.argv[2] || 100);
  const ms = Number(process.argv[3] || 200);
  const par = Number(process.argv[4] || 10);
  const newMs = Number(process.argv[5] || ms);
  const wasm = process.argv[6] === 'wasm';
  const opens = fs.readFileSync(OPEN, 'utf8').trim().split(/\r?\n/).map((l) => l.trim().split(/\s+/));
  let next = 0, done = 0, w = 0, d = 0, l = 0, plies = 0;
  const t0 = Date.now();
  const finish = () => {
    const n = w + d + l;
    const s = (w + d / 2) / n;
    const v = (w * (1 - s) ** 2 + d * (0.5 - s) ** 2 + l * s ** 2) / n;
    const se = Math.sqrt(v / n);
    const elo = (x) => -400 * Math.log10(1 / Math.min(0.999, Math.max(0.001, x)) - 1);
    console.log(`\nYENİ (${wasm ? 'WebAssembly' : 'Rust'}, ${newMs}ms) vs ESKİ (JS, ${ms}ms): +${w} =${d} -${l}  skor %${(s * 100).toFixed(1)}  ` +
      `Elo ${elo(s) >= 0 ? '+' : ''}${elo(s).toFixed(0)} (±${((elo(s + 1.96 * se) - elo(s - 1.96 * se)) / 2).toFixed(0)})  ` +
      `ort. ${Math.round(plies / n)} yarım hamle, ${Math.round((Date.now() - t0) / 1000)} sn`);
  };
  for (let i = 0; i < par; i++) {
    const wk = new Worker(__filename, { workerData: { ms, newMs, wasm } });
    const give = () => {
      if (next >= games) { wk.postMessage(null); return; }
      const k = next++;
      wk.postMessage({ k, open: opens[Math.floor(k / 2) % opens.length], newWhite: k % 2 === 0 });
    };
    wk.on('message', (r) => {
      done++; plies += r.plies;
      if (r.res > 0) w++; else if (r.res < 0) l++; else d++;
      if (done % 10 === 0 || done === games) console.log(`  ${done}/${games}: +${w} =${d} -${l}`);
      if (done === games) finish();
      give();
    });
    wk.on('error', (e) => console.error(e));
    give();
  }
} else {
  const { spawn } = require('child_process');
  const readline = require('readline');
  const D = require(path.join(ROOT, 'public', 'rules.js'));
  const AI = require(path.join(ROOT, 'public', 'ai.js'));
  const old = new AI.Searcher();
  let ask, send, motor = null;
  const motorReady = workerData.wasm
    ? require(path.join(ROOT, 'public', 'damka-motor.js')).load(fs.readFileSync(path.join(ROOT, 'public', 'damka-motor.wasm'))).then((m) => { motor = m; })
    : Promise.resolve();
  if (!workerData.wasm) {
    const proc = spawn(ROK, ['serve'], { stdio: ['pipe', 'pipe', 'inherit'] });
    const rl = readline.createInterface({ input: proc.stdout });
    const waiting = [];
    rl.on('line', (line) => { const f = waiting.shift(); if (f) f(line); });
    ask = (cmd) => new Promise((res) => { waiting.push(res); proc.stdin.write(cmd + '\n'); });
    send = (cmd) => proc.stdin.write(cmd + '\n');
  } else {
    send = () => {};
  }
  const CH = { 0: '.', 1: 'w', 2: 'W', '-1': 'b', '-2': 'B' };
  const PCH = { '.': 0, w: 1, W: 2, b: -1, B: -2 };
  const enc = (b) => Array.prototype.map.call(b, (p) => CH[p]).join('');

  parentPort.on('message', async (job) => {
    if (!job) { send('quit'); process.exit(0); }
    await motorReady;
    if (motor) motor.clear();
    const g = new D.Game();
    g.b = new Int8Array(64);
    for (let i = 0; i < 64; i++) g.b[i] = PCH[job.open[0][i]];
    g.side = job.open[1] === 'b' ? -1 : 1;
    g.reps.clear(); g._countRep(1); g._refresh();
    old.clear(); send('new');
    let plies = 0;
    while (!g.result && plies < 400) {
      const newTurn = (g.side > 0) === job.newWhite;
      let n;
      if (newTurn && motor) {
        n = motor.think(g.b, g.side, { timeMs: workerData.newMs, history: g.history.map((h) => ({ b: h.b, side: h.side })) }).list[0].n;
      } else if (newTurn) {
        send(`pos ${enc(g.b)} ${g.side > 0 ? 'w' : 'b'}`);
        const line = await ask(`go ${workerData.newMs}`);
        n = line.split(' ')[1];
      } else {
        n = old.think(g.b, g.side, { timeMs: workerData.ms }).list[0].n;
      }
      if (!g.playNotation(n)) { console.error('geçersiz hamle', n, newTurn ? 'yeni' : 'eski'); break; }
      plies++;
    }
    const r = g.result ? g.result.winner : 0;
    parentPort.postMessage({ k: job.k, res: job.newWhite ? r : -r, plies });
  });
}
