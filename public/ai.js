/* Damka — arama motoru.
   Alfa-beta (PVS), yinelemeli derinleştirme, geçiş tablosu, öldürücü hamle ve geçmiş sıralaması.
   Yeme zorunlu olduğu için ufukta bekleyen yemeler sonuna kadar aranır.
   Puanlar yüzde taş birimidir: 100 = bir taş. */
(function (root) {
  'use strict';
  const D = root.Dama || (typeof require !== 'undefined' ? require('./rules.js') : null);

  const INF = 1000000;
  const WIN = 100000;
  const MAN = 100;
  const KING = 330;
  const ADV = [0, 0, 3, 8, 15, 25, 42, 0]; // beyaz taşın satırına göre ilerleme bonusu
  const TT_BITS = 20, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
  const EXACT = 1, LOWER = 2, UPPER = 3;

  // Zobrist anahtarları (sabit tohum: her çalıştırmada aynı)
  let seed = 0x9e3779b9;
  const rnd32 = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
  const ZH = new Int32Array(4 * 64), ZL = new Int32Array(4 * 64);
  for (let i = 0; i < 256; i++) { ZH[i] = rnd32(); ZL[i] = rnd32(); }
  const SIDE_H = rnd32(), SIDE_L = rnd32();
  const pidx = (p) => (p === 1 ? 0 : p === 2 ? 64 : p === -1 ? 128 : 192);

  class Searcher {
    constructor() {
      this.ttH = new Int32Array(TT_SIZE);
      this.ttL = new Int32Array(TT_SIZE);
      this.ttScore = new Int32Array(TT_SIZE);
      this.ttDepth = new Int8Array(TT_SIZE);
      this.ttFlag = new Int8Array(TT_SIZE);
      this.ttMove = new Int16Array(TT_SIZE);
      this.hist = new Int32Array(64 * 64);
      this.killers = new Int16Array(128 * 2).fill(-1);
      this.b = new Int8Array(64);
    }

    clear() {
      this.ttFlag.fill(0);
      this.hist.fill(0);
      this.killers.fill(-1);
    }

    setPosition(b, side) {
      this.b = Int8Array.from(b);
      this.side = side;
      let h = 0, l = 0;
      this.wc = 0; this.bc = 0;
      for (let s = 0; s < 64; s++) {
        const p = this.b[s];
        if (!p) continue;
        h ^= ZH[pidx(p) + s]; l ^= ZL[pidx(p) + s];
        if (p > 0) this.wc++; else this.bc++;
      }
      if (side < 0) { h ^= SIDE_H; l ^= SIDE_L; }
      this.h = h; this.l = l;
    }

    make(m) {
      const b = this.b;
      const np = m.promote ? (m.piece > 0 ? 2 : -2) : m.piece;
      let h = this.h ^ ZH[pidx(m.piece) + m.from] ^ ZH[pidx(np) + m.to] ^ SIDE_H;
      let l = this.l ^ ZL[pidx(m.piece) + m.from] ^ ZL[pidx(np) + m.to] ^ SIDE_L;
      for (let i = 0; i < m.caps.length; i++) {
        const k = pidx(m.vals[i]) + m.caps[i];
        h ^= ZH[k]; l ^= ZL[k];
      }
      D.makeMove(b, m);
      if (m.piece > 0) this.bc -= m.caps.length; else this.wc -= m.caps.length;
      this.h = h; this.l = l;
      this.side = -this.side;
    }

    unmake(m, h, l) {
      D.unmakeMove(this.b, m);
      if (m.piece > 0) this.bc += m.caps.length; else this.wc += m.caps.length;
      this.h = h; this.l = l;
      this.side = -this.side;
    }

    /* Konum değerlendirmesi, sırası gelen tarafın gözünden. */
    evaluate() {
      const b = this.b;
      const wTop = [-1, -1, -1, -1, -1, -1, -1, -1]; // her sütundaki en ileri siyah taş satırı
      const bBot = [8, 8, 8, 8, 8, 8, 8, 8];        // her sütundaki en geri beyaz taş satırı
      let wk = 0, bk = 0;
      for (let s = 0; s < 64; s++) {
        const p = b[s];
        if (!p) continue;
        const r = s >> 3, c = s & 7;
        if (p < 0) { if (r > wTop[c]) wTop[c] = r; if (p === -2) bk++; }
        else { if (r < bBot[c]) bBot[c] = r; if (p === 2) wk++; }
      }
      let sc = 0;
      for (let s = 0; s < 64; s++) {
        const p = b[s];
        if (!p) continue;
        const r = s >> 3, c = s & 7;
        if (p === 1) {
          sc += MAN + ADV[r];
          let free = true;
          for (let cc = c - 1; cc <= c + 1; cc++) if (cc >= 0 && cc < 8 && wTop[cc] > r) { free = false; break; }
          if (free) sc += (bk ? 15 : 35) + r * (bk ? 6 : 14);
        } else if (p === -1) {
          sc -= MAN + ADV[7 - r];
          let free = true;
          for (let cc = c - 1; cc <= c + 1; cc++) if (cc >= 0 && cc < 8 && bBot[cc] < r) { free = false; break; }
          if (free) sc -= (wk ? 15 : 35) + (7 - r) * (wk ? 6 : 14);
        } else if (p === 2) sc += KING;
        else sc -= KING;
      }
      if (wk && !bk) sc += 40;
      else if (bk && !wk) sc -= 40;
      return this.side > 0 ? sc : -sc;
    }

    orderMoves(moves, ttMove, ply) {
      const k1 = this.killers[ply * 2], k2 = this.killers[ply * 2 + 1];
      const keys = new Array(moves.length);
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i], key = m.from * 64 + m.to;
        let s = this.hist[key];
        if (key === ttMove) s += 1 << 30;
        else if (key === k1) s += 1 << 28;
        else if (key === k2) s += 1 << 27;
        if (m.promote) s += 1 << 26;
        keys[i] = s;
      }
      const idx = moves.map((_, i) => i).sort((a, b) => keys[b] - keys[a]);
      return idx.map((i) => moves[i]);
    }

    negamax(depth, alpha, beta, ply) {
      if ((++this.nodes & 2047) === 0 && this.canStop && Date.now() > this.deadline) this.stop = true;
      if (this.stop) return 0;
      if (this.wc === 1 && this.bc === 1) return 0; // tek taşa tek taş: berabere

      const idx = this.l & TT_MASK;
      let ttMove = -1;
      if (this.ttFlag[idx] && this.ttH[idx] === this.h && this.ttL[idx] === this.l) {
        ttMove = this.ttMove[idx];
        if (this.ttDepth[idx] >= depth) {
          let s = this.ttScore[idx];
          if (s > WIN - 1000) s -= ply; else if (s < -WIN + 1000) s += ply;
          const f = this.ttFlag[idx];
          if (f === EXACT) return s;
          if (f === LOWER && s >= beta) return s;
          if (f === UPPER && s <= alpha) return s;
        }
      }

      let moves;
      if (depth <= 0) {
        moves = D.genCaptures(this.b, this.side);
        if (!moves.length) return D.hasQuiet(this.b, this.side) ? this.evaluate() : -WIN + ply;
      } else {
        moves = D.genMoves(this.b, this.side);
        if (!moves.length) return -WIN + ply;
      }
      if (depth < -20 || ply >= 100) return this.evaluate();

      let nd = depth - 1;
      if (moves.length === 1 && depth > 0) nd = depth; // tek hamle: derinlik harcama

      const ordered = this.orderMoves(moves, ttMove, ply);
      const a0 = alpha;
      let best = -INF, bestKey = -1;
      const h = this.h, l = this.l;
      for (let i = 0; i < ordered.length; i++) {
        const m = ordered[i];
        this.make(m);
        let sc;
        if (i === 0) sc = -this.negamax(nd, -beta, -alpha, ply + 1);
        else {
          sc = -this.negamax(nd, -alpha - 1, -alpha, ply + 1);
          if (sc > alpha && sc < beta) sc = -this.negamax(nd, -beta, -alpha, ply + 1);
        }
        this.unmake(m, h, l);
        if (this.stop) return 0;
        if (sc > best) {
          best = sc; bestKey = m.from * 64 + m.to;
          if (sc > alpha) {
            alpha = sc;
            if (alpha >= beta) {
              if (!m.caps.length) {
                if (this.killers[ply * 2] !== bestKey) {
                  this.killers[ply * 2 + 1] = this.killers[ply * 2];
                  this.killers[ply * 2] = bestKey;
                }
                if (depth > 0) this.hist[bestKey] += depth * depth;
              }
              break;
            }
          }
        }
      }

      let st = best;
      if (st > WIN - 1000) st += ply; else if (st < -WIN + 1000) st -= ply;
      this.ttH[idx] = this.h; this.ttL[idx] = this.l;
      this.ttScore[idx] = st;
      this.ttDepth[idx] = Math.max(-100, Math.min(100, depth));
      this.ttMove[idx] = bestKey;
      this.ttFlag[idx] = best <= a0 ? UPPER : best >= beta ? LOWER : EXACT;
      return best;
    }

    /* En iyi devamı geçiş tablosundan çıkarır. */
    pv(first, maxLen) {
      const line = [D.notation(first)];
      const saved = [];
      let h = this.h, l = this.l;
      this.make(first); saved.push([first, h, l]);
      for (let i = 1; i < maxLen; i++) {
        const idx = this.l & TT_MASK;
        if (!(this.ttFlag[idx] && this.ttH[idx] === this.h && this.ttL[idx] === this.l)) break;
        const key = this.ttMove[idx];
        const moves = D.genMoves(this.b, this.side);
        const m = moves.find((x) => x.from * 64 + x.to === key);
        if (!m) break;
        line.push(D.notation(m));
        h = this.h; l = this.l;
        this.make(m); saved.push([m, h, l]);
      }
      while (saved.length) { const [m, hh, ll] = saved.pop(); this.unmake(m, hh, ll); }
      return line;
    }

    /* Kökte arama.
       opts.exact = true: her kök hamlenin gerçek puanını hesaplar (inceleme, koç ve zayıf botlar için). */
    think(board, side, opts) {
      const maxDepth = opts.maxDepth || 64;
      const timeMs = opts.timeMs || 1000;
      const exact = !!opts.exact;
      this.setPosition(board, side);
      this.nodes = 0; this.stop = false; this.canStop = false;
      const t0 = Date.now();
      this.deadline = t0 + timeMs;
      const rootMoves = D.genMoves(this.b, this.side);
      if (!rootMoves.length) return { list: [], depth: 0, nodes: 0 };
      if (rootMoves.length === 1 && !exact) {
        return { list: [{ move: rootMoves[0], n: D.notation(rootMoves[0]), score: 0 }], depth: 0, nodes: 0, pv: [D.notation(rootMoves[0])] };
      }
      let order = rootMoves.slice();
      let done = null;
      const h = this.h, l = this.l;
      for (let depth = 1; depth <= maxDepth; depth++) {
        const cur = [];
        let alpha = -INF;
        for (let i = 0; i < order.length; i++) {
          const m = order[i];
          this.make(m);
          let sc;
          if (exact || i === 0) sc = -this.negamax(depth - 1, -INF, INF, 1);
          else {
            sc = -this.negamax(depth - 1, -alpha - 1, -alpha, 1);
            if (sc > alpha) sc = -this.negamax(depth - 1, -INF, -alpha, 1);
          }
          this.unmake(m, h, l);
          if (this.stop) break;
          cur.push({ move: m, n: D.notation(m), score: sc });
          if (sc > alpha) alpha = sc;
        }
        if (this.stop && done) break;
        cur.sort((a, b) => b.score - a.score);
        done = { list: cur, depth };
        order = cur.map((x) => x.move);
        this.canStop = true;
        if (Math.abs(cur[0].score) > WIN - 1000) break;
        if (Date.now() - t0 > timeMs * 0.55) break; // bir sonraki derinlik yetişmez
      }
      done.nodes = this.nodes;
      done.ms = Date.now() - t0;
      // Geçiş tablosundaki kök kaydı son aramadan gelsin diye en iyi hamleyi pv için kullan
      done.pv = this.pv(done.list[0].move, 12);
      return done;
    }
  }

  /* Bot seviyeleri. noise: kök puanlarına eklenen rastgele hata (yüzde taş). */
  /* 15 seviye. 1–12 "insan gibi" hata yapar, 13–15 tam güç (sadece düşünme süresi farklı).
     İnsan modeli: her aday hamle üç gözle değerlendirilir ve seviyeye göre karıştırılır:
       w0 · anlık bakış  (hamleyi yap, rakibin cevabını düşünme: acemi)
       ws · kısa bakış   (1 hamle derinlik + rakibin zorunlu yemeleri: orta seviye)
       wd · derin hesap  (maxDepth derinliğinde motorun gerçek değeri)
     + biraz dikkat dağınıklığı (noise). Zayıf seviye, kısa vadede iyi görünen ama derinde
     kaybettiren hamleye kanar (taş verip toplu alma tuzakları), kendi kombinasyonlarını kaçırır. */
  const LEVELS = [
    { level: 1, human: true, maxDepth: 1, timeMs: 300, w0: 0.7, ws: 0.3, wd: 0, noise: 120 },
    { level: 2, human: true, maxDepth: 1, timeMs: 300, w0: 0.6, ws: 0.4, wd: 0, noise: 110 },
    { level: 3, human: true, maxDepth: 2, timeMs: 400, w0: 0.4, ws: 0.45, wd: 0.15, noise: 70 },
    { level: 4, human: true, maxDepth: 3, timeMs: 400, w0: 0.3, ws: 0.5, wd: 0.2, noise: 70 },
    { level: 5, human: true, maxDepth: 3, timeMs: 500, w0: 0.2, ws: 0.45, wd: 0.35, noise: 55 },
    { level: 6, human: true, maxDepth: 4, timeMs: 500, w0: 0.1, ws: 0.4, wd: 0.5, noise: 40 },
    { level: 7, human: true, maxDepth: 4, timeMs: 600, w0: 0.05, ws: 0.35, wd: 0.6, noise: 35 },
    { level: 8, human: true, maxDepth: 5, timeMs: 600, w0: 0, ws: 0.3, wd: 0.7, noise: 30 },
    { level: 9, human: true, maxDepth: 6, timeMs: 800, w0: 0, ws: 0.25, wd: 0.75, noise: 25 },
    { level: 10, human: true, maxDepth: 7, timeMs: 900, w0: 0, ws: 0.1, wd: 0.9, noise: 18 },
    { level: 11, human: true, maxDepth: 8, timeMs: 1000, w0: 0, ws: 0.08, wd: 0.92, noise: 15 },
    { level: 12, human: true, maxDepth: 9, timeMs: 1000, w0: 0, ws: 0, wd: 1, noise: 8 },
    { level: 13, maxDepth: 64, timeMs: 300, noise: 0, exact: false },
    { level: 14, maxDepth: 64, timeMs: 1500, noise: 0, exact: false },
    { level: 15, maxDepth: 64, timeMs: 6000, noise: 0, exact: false },
  ];

  function gauss(rand) {
    let u = 0, v = 0;
    while (u === 0) u = rand();
    while (v === 0) v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function pickMove(res, noise, rand) {
    if (!noise || res.list.length < 2) return res.list[0];
    let best = null, bestS = -Infinity;
    for (const x of res.list) {
      const s = Math.max(-3000, Math.min(3000, x.score)) + gauss(rand) * noise;
      if (s > bestS) { bestS = s; best = x; }
    }
    return best;
  }

  /* Bot hamlesi seçimi. think: (board, side, opts) => { list: [{ n, score }] } (yeni ya da eski motor).
     İnsan modelli seviyelerde üç bakış karıştırılır (yukarıdaki açıklama). */
  const clampS = (s) => Math.max(-3000, Math.min(3000, s));
  function staticGain(b, side, m) {
    // anlık bakış: hamleden hemen sonraki malzeme kazancı (taş 100, dama 300), rakibin cevabı yok
    let g = 0;
    for (let i = 0; i < m.caps.length; i++) g += Math.abs(m.vals[i]) === 2 ? 300 : 100;
    if (m.promote) g += 200;
    return g;
  }
  function chooseBotMove(think, board, side, lv, rand) {
    if (!lv.human) return pickMove(think(board, side, lv), lv.noise || 0, rand);
    const deep = think(board, side, { exact: true, maxDepth: lv.maxDepth, timeMs: lv.timeMs });
    if (deep.list.length < 2) return deep.list[0];
    const shallow = lv.ws > 0 && lv.maxDepth > 1 ? think(board, side, { exact: true, maxDepth: 1, timeMs: 200 }) : deep;
    const sh = new Map(shallow.list.map((x) => [x.n, x.score]));
    const moves = new Map(D.genMoves(board, side).map((m) => [D.notation(m), m]));
    let best = null, bestS = -Infinity;
    for (const x of deep.list) {
      const m = moves.get(x.n);
      const s0 = m ? staticGain(board, side, m) : 0;
      const s1 = sh.has(x.n) ? sh.get(x.n) : x.score;
      const p = lv.w0 * s0 + lv.ws * clampS(s1) + lv.wd * clampS(x.score) + gauss(rand) * lv.noise;
      if (p > bestS) { bestS = p; best = x; }
    }
    return best;
  }

  const api = { Searcher, LEVELS, pickMove, chooseBotMove, WIN };
  root.DamaAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
