/* Damka Motor (Rust → WebAssembly) için ince JavaScript sarmalayıcı.
   Tarayıcıda, Web Worker'da ve Node'da çalışır.
     const m = await DamkaMotor.load(urlYaDaBaytlar);
     const r = m.think(board, side, { timeMs, maxDepth, exact, history });
     // r = { list: [{ n, score }], depth, nodes, ms, pv: [...] }   (ai.js think ile aynı biçim) */
(function (root) {
  'use strict';
  const CH = { 0: '.', 1: 'w', 2: 'W', '-1': 'b', '-2': 'B' };
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now();

  class DamkaMotor {
    static async load(src) {
      const imports = { env: { host_now: now } };
      let inst;
      if (typeof src === 'string') {
        const res = await fetch(src);
        if (WebAssembly.instantiateStreaming) {
          try {
            inst = (await WebAssembly.instantiateStreaming(res.clone(), imports)).instance;
          } catch (e) { inst = null; }
        }
        if (!inst) inst = (await WebAssembly.instantiate(await res.arrayBuffer(), imports)).instance;
      } else {
        inst = (await WebAssembly.instantiate(src, imports)).instance;
      }
      return new DamkaMotor(inst);
    }

    constructor(inst, ttBits) {
      this.ex = inst.exports;
      this.ex.damka_init(ttBits || 20);
      this.dec = new TextDecoder();
    }

    clear() { this.ex.damka_clear(); }

    _write(i, b, side) {
      const mem = new Uint8Array(this.ex.memory.buffer, this.ex.damka_in() + i * 65, 65);
      for (let k = 0; k < 64; k++) mem[k] = CH[b[k]].charCodeAt(0);
      mem[64] = side > 0 ? 119 : 98; // 'w' / 'b'
    }

    /* history: oyunun önceki konumları [{ b, side }] (tekrar = beraberlik için), en eskisi başta */
    think(board, side, opts) {
      opts = opts || {};
      this._write(0, board, side);
      const hist = (opts.history || []).slice(-400);
      hist.forEach((h, i) => this._write(i + 1, h.b, h.side));
      const len = this.ex.damka_think(hist.length, opts.timeMs || 1000, opts.maxDepth || 0, opts.exact ? 1 : 0);
      const bytes = new Uint8Array(this.ex.memory.buffer, this.ex.damka_out(), len);
      const r = JSON.parse(this.dec.decode(bytes.slice()));
      return { list: r.list.map((x) => ({ n: x.n, score: x.s })), depth: r.depth, nodes: r.nodes, ms: r.ms, pv: r.pv };
    }
  }

  root.DamkaMotor = DamkaMotor;
  if (typeof module !== 'undefined' && module.exports) module.exports = DamkaMotor;
})(typeof globalThis !== 'undefined' ? globalThis : this);
