/* Damka — Türk daması kuralları.
   Tarayıcıda, Web Worker'da ve Node'da aynı dosya çalışır (globalThis.Dama).

   Tahta: 64 kare, kare = satır * 8 + sütun. Satır 0 = tahtanın 1. sırası (beyazın arkası).
   Taşlar: 1 beyaz taş, 2 beyaz dama, -1 siyah taş, -2 siyah dama, 0 boş.

   Kurallar (kullanıcıyla kararlaştırılan Türk daması):
   - Taşlar bir kare ileri ya da yana gider, geri gitmez. Yeme de ileri ve yana.
   - Dama dört yöne istediği kadar gider; aradaki kareler boşsa uzaktaki taşı yer,
     yediği taşın arkasındaki herhangi bir boş kareye konabilir.
   - Yeme zorunlu, en çok taşı alan yol oynanır (taş ve dama aynı sayılır).
   - Yenen taş hemen kalkar; aynı yeme içinde o kareden yeniden geçilebilir.
   - Çoklu yemede iki yeme arasında 180 derece geri dönülemez.
   - Son sıraya ulaşan taş dama olur ve hamle orada biter (yeme sırasında da).
   - Hamlesi kalmayan (taşı bitmiş ya da kilitlenmiş) taraf kaybeder.
   - Beraberlik: iki tarafta da tek taş kalırsa, aynı konum üçüncü kez gelirse,
     taş alınmadan ve taş oynanmadan üst üste 32 dama hamlesi yapılırsa, ya da anlaşmayla. */
(function (root) {
  'use strict';

  const WM = 1, WK = 2, BM = -1, BK = -2;
  // Yönler: 0 = +satır (beyaz için ileri), 1 = -satır, 2 = +sütun, 3 = -sütun
  const DR = [1, -1, 0, 0];
  const DC = [0, 0, 1, -1];
  const OPP = [1, 0, 3, 2];
  const FILES = 'abcdefgh';
  const KING_QUIET_LIMIT = 32;

  function initialBoard() {
    const b = new Int8Array(64);
    for (let c = 0; c < 8; c++) {
      b[8 + c] = WM; b[16 + c] = WM;
      b[40 + c] = BM; b[48 + c] = BM;
    }
    return b;
  }

  const isKing = (p) => p === WK || p === BK;
  const sqName = (s) => FILES[s & 7] + ((s >> 3) + 1);
  function sqFromName(n) {
    const c = FILES.indexOf(n[0]), r = parseInt(n.slice(1), 10) - 1;
    if (c < 0 || !(r >= 0 && r < 8)) return -1;
    return r * 8 + c;
  }

  /* Yeme hamleleri: bütün tam yeme yollarını bulur, sadece en çok taş alanları döner. */
  function genCaptures(b, side) {
    const found = [];
    const path = [], caps = [], vals = [];
    let from = 0, piece = 0, max = 0;
    const fwd = side > 0 ? 0 : 1;
    const back = OPP[fwd];
    const prow = side > 0 ? 7 : 0;

    function record(promote) {
      const n = caps.length;
      if (n < max) return;
      if (n > max) { max = n; found.length = 0; }
      found.push({
        from, to: path[path.length - 1], path: path.slice(), caps: caps.slice(),
        vals: vals.slice(), piece, promote,
      });
    }

    function manDfs(s, last) {
      let ext = false;
      const r = s >> 3, c = s & 7;
      for (let d = 0; d < 4; d++) {
        if (d === back || (last >= 0 && d === OPP[last])) continue;
        const r2 = r + 2 * DR[d], c2 = c + 2 * DC[d];
        if (r2 < 0 || r2 > 7 || c2 < 0 || c2 > 7) continue;
        const s1 = (r + DR[d]) * 8 + c + DC[d], s2 = r2 * 8 + c2, v = b[s1];
        if (v * side >= 0 || b[s2] !== 0) continue;
        ext = true;
        b[s1] = 0; caps.push(s1); vals.push(v); path.push(s2);
        if (r2 === prow) record(true);
        else if (!manDfs(s2, d)) record(false);
        path.pop(); caps.pop(); vals.pop(); b[s1] = v;
      }
      return ext;
    }

    function kingDfs(s, last) {
      let ext = false;
      const r0 = s >> 3, c0 = s & 7;
      for (let d = 0; d < 4; d++) {
        if (last >= 0 && d === OPP[last]) continue;
        let r = r0 + DR[d], c = c0 + DC[d];
        while (r >= 0 && r < 8 && c >= 0 && c < 8 && b[r * 8 + c] === 0) { r += DR[d]; c += DC[d]; }
        if (r < 0 || r > 7 || c < 0 || c > 7) continue;
        const e = r * 8 + c, v = b[e];
        if (v * side >= 0) continue;
        let tr = r + DR[d], tc = c + DC[d];
        if (tr < 0 || tr > 7 || tc < 0 || tc > 7 || b[tr * 8 + tc] !== 0) continue;
        b[e] = 0; caps.push(e); vals.push(v);
        while (tr >= 0 && tr < 8 && tc >= 0 && tc < 8 && b[tr * 8 + tc] === 0) {
          const t = tr * 8 + tc;
          ext = true;
          path.push(t);
          if (!kingDfs(t, d)) record(false);
          path.pop();
          tr += DR[d]; tc += DC[d];
        }
        caps.pop(); vals.pop(); b[e] = v;
      }
      return ext;
    }

    for (let s = 0; s < 64; s++) {
      const p = b[s];
      if (p * side <= 0) continue;
      from = s; piece = p;
      b[s] = 0;
      path.length = 0; path.push(s);
      if (isKing(p)) kingDfs(s, -1); else manDfs(s, -1);
      b[s] = p;
    }

    if (found.length < 2) return found;
    // Aynı taşı aynı kareye götürüp aynı taşları alan farklı yollar tek hamle sayılır.
    const seen = new Set(), out = [];
    for (const m of found) {
      const key = m.from + '|' + m.to + '|' + m.caps.slice().sort((a, b2) => a - b2).join(',');
      if (seen.has(key)) continue;
      seen.add(key); out.push(m);
    }
    return out;
  }

  function genQuiet(b, side) {
    const out = [];
    const fwd = side > 0 ? 0 : 1;
    const prow = side > 0 ? 7 : 0;
    const manDirs = [fwd, 2, 3];
    for (let s = 0; s < 64; s++) {
      const p = b[s];
      if (p * side <= 0) continue;
      const r0 = s >> 3, c0 = s & 7;
      if (!isKing(p)) {
        for (const d of manDirs) {
          const r = r0 + DR[d], c = c0 + DC[d];
          if (r < 0 || r > 7 || c < 0 || c > 7) continue;
          const t = r * 8 + c;
          if (b[t] !== 0) continue;
          out.push({ from: s, to: t, path: [s, t], caps: [], vals: [], piece: p, promote: r === prow });
        }
      } else {
        for (let d = 0; d < 4; d++) {
          let r = r0 + DR[d], c = c0 + DC[d];
          while (r >= 0 && r < 8 && c >= 0 && c < 8 && b[r * 8 + c] === 0) {
            const t = r * 8 + c;
            out.push({ from: s, to: t, path: [s, t], caps: [], vals: [], piece: p, promote: false });
            r += DR[d]; c += DC[d];
          }
        }
      }
    }
    return out;
  }

  /* Yemesiz en az bir hamle var mı (aramanın yaprakları için hızlı kontrol). */
  function hasQuiet(b, side) {
    const fwd = side > 0 ? 0 : 1;
    for (let s = 0; s < 64; s++) {
      const p = b[s];
      if (p * side <= 0) continue;
      const r0 = s >> 3, c0 = s & 7;
      for (let d = 0; d < 4; d++) {
        if (!isKing(p) && d === OPP[fwd]) continue;
        const r = r0 + DR[d], c = c0 + DC[d];
        if (r >= 0 && r < 8 && c >= 0 && c < 8 && b[r * 8 + c] === 0) return true;
      }
    }
    return false;
  }

  function genMoves(b, side) {
    const caps = genCaptures(b, side);
    return caps.length ? caps : genQuiet(b, side);
  }

  function makeMove(b, m) {
    b[m.from] = 0;
    for (let i = 0; i < m.caps.length; i++) b[m.caps[i]] = 0;
    b[m.to] = m.promote ? (m.piece > 0 ? WK : BK) : m.piece;
  }

  function unmakeMove(b, m) {
    b[m.to] = 0;
    for (let i = 0; i < m.caps.length; i++) b[m.caps[i]] = m.vals[i];
    b[m.from] = m.piece;
  }

  function notation(m) {
    const sep = m.caps.length ? 'x' : '-';
    return m.path.map(sqName).join(sep);
  }

  function countPieces(b) {
    let w = 0, bl = 0, wk = 0, bk = 0;
    for (let s = 0; s < 64; s++) {
      const p = b[s];
      if (p > 0) { w++; if (p === WK) wk++; } else if (p < 0) { bl++; if (p === BK) bk++; }
    }
    return { w, b: bl, wk, bk };
  }

  const posKey = (b, side) => side + ':' + Array.prototype.join.call(b, ',');

  /* Bir oyunun tamamı: hamle geçmişi, geri alma, sonuç. */
  class Game {
    constructor() { this.reset(); }

    reset() {
      this.b = initialBoard();
      this.side = 1;
      this.kingQuiet = 0;
      this.history = [];
      this.reps = new Map();
      this.result = null;
      this._countRep(1);
      this._refresh();
    }

    _countRep(delta) {
      const k = posKey(this.b, this.side);
      const n = (this.reps.get(k) || 0) + delta;
      if (n <= 0) this.reps.delete(k); else this.reps.set(k, n);
      return n;
    }

    _refresh() {
      this.legal = genMoves(this.b, this.side);
      this.result = this._status();
    }

    _status() {
      const c = countPieces(this.b);
      const mine = this.side > 0 ? c.w : c.b;
      if (!this.legal.length) {
        return { winner: -this.side, reason: mine === 0 ? 'taskalmadi' : 'kilit' };
      }
      if (c.w === 1 && c.b === 1) return { winner: 0, reason: 'tektas' };
      if ((this.reps.get(posKey(this.b, this.side)) || 0) >= 3) return { winner: 0, reason: 'tekrar' };
      if (this.kingQuiet >= KING_QUIET_LIMIT) return { winner: 0, reason: 'hamlesiniri' };
      return null;
    }

    play(m) {
      if (this.result) throw new Error('Oyun bitti');
      this.history.push({ b: Int8Array.from(this.b), side: this.side, kingQuiet: this.kingQuiet, move: m, san: notation(m) });
      makeMove(this.b, m);
      if (m.caps.length || !isKing(m.piece)) this.kingQuiet = 0; else this.kingQuiet++;
      this.side = -this.side;
      this._countRep(1);
      this._refresh();
    }

    playNotation(n) {
      const m = this.legal.find((x) => notation(x) === n);
      if (!m) return null;
      this.play(m);
      return m;
    }

    undo() {
      const h = this.history.pop();
      if (!h) return null;
      this._countRep(-1);
      this.b = h.b; this.side = h.side; this.kingQuiet = h.kingQuiet;
      this._refresh();
      return h.move;
    }

    /* Oyuncu terk ederse ya da beraberlik kabul edilirse. */
    finish(result) { this.result = result; }

    sans() { return this.history.map((h) => h.san); }
  }

  const api = {
    WM, WK, BM, BK, DR, DC, OPP, FILES, KING_QUIET_LIMIT,
    initialBoard, isKing, sqName, sqFromName,
    genMoves, genCaptures, genQuiet, hasQuiet, makeMove, unmakeMove,
    notation, countPieces, posKey, Game,
  };
  root.Dama = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
