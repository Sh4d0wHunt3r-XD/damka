/* Motor arka planda çalışır, arayüz donmaz.
   Öncelik yeni Damka Motor (Rust → WebAssembly); yüklenemezse eski JavaScript motoru (ai.js). */
importScripts('rules.js', 'ai.js', 'damka-motor.js');

const oldEngine = new DamaAI.Searcher();
let motor = null;
const ready = DamkaMotor.load('damka-motor.wasm')
  .then((m) => { motor = m; })
  .catch(() => { motor = null; });

// İki motor da aynı biçimde sonuç verir: { list: [{ n, score }], depth, pv }
function think(board, side, opts) {
  return motor ? motor.think(board, side, opts) : oldEngine.think(board, side, opts);
}

self.onmessage = async (e) => {
  await ready;
  const q = e.data;
  if (q.type === 'clear') { if (motor) motor.clear(); oldEngine.clear(); return; }
  if (q.type === 'info') { self.postMessage({ id: q.id, engine: motor ? 'damka' : 'js' }); return; }
  const board = Int8Array.from(q.board);
  if (q.type === 'bot') {
    const lv = DamaAI.LEVELS[q.level - 1];
    const pick = DamaAI.chooseBotMove(think, board, q.side, lv, Math.random);
    self.postMessage({ id: q.id, n: pick ? pick.n : null, score: pick ? pick.score : 0 });
    return;
  }
  if (q.type === 'pv') {
    // bir konumda en iyi devam (koç, oynanan hamlenin sonrasını görmek için kullanır)
    const res = think(board, q.side, { timeMs: q.timeMs || 500, maxDepth: 64 });
    self.postMessage({ id: q.id, pv: res.pv || [], score: res.list.length ? res.list[0].score : 0 });
    return;
  }
  if (q.type === 'analyze') {
    const res = think(board, q.side, { timeMs: q.timeMs || 500, maxDepth: q.maxDepth || 64, exact: true });
    self.postMessage({
      id: q.id,
      list: res.list.map((x) => ({ n: x.n, score: x.score })),
      depth: res.depth,
      pv: res.pv || [],
    });
  }
};
