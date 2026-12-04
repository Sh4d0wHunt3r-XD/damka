/* Damka — arayüz: tahta, bota karşı oyun, koç, inceleme, kayıtlar, ayarlar. */
(() => {
  'use strict';
  const D = window.Dama;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const WIN = 100000;

  /* ---------------- kayıt ---------------- */
  const store = {
    get(k, def) { try { const v = localStorage.getItem('rokdama.' + k); return v == null ? def : JSON.parse(v); } catch { return def; } },
    set(k, v) { try { localStorage.setItem('rokdama.' + k, JSON.stringify(v)); } catch { /* yer yok */ } },
    del(k) { try { localStorage.removeItem('rokdama.' + k); } catch { /* yok */ } },
  };
  const settings = Object.assign({
    board: 'classic', pieces: 'wood', skin: 'kahve', view: '2d', coords: true, hints: true, sound: true, anim: true,
    coach: true, evalbar: false, level: 3, color: 1,
  }, store.get('settings', {}));
  const saveSettings = () => store.set('settings', settings);
  let games = store.get('games', []);
  const saveGames = () => store.set('games', games.slice(0, 300));

  // 9 seviyeden 15 seviyeye geçiş: eski kayıtlar aynı güçteki yeni seviyeye taşınır (bir kez)
  (function migrateLevels() {
    if (store.get('lv15', false)) return;
    const MAP = [0, 1, 4, 6, 8, 10, 12, 13, 14, 15];
    const mv = (lv) => (lv >= 1 && lv <= 9 ? MAP[lv] : lv);
    games.forEach((g) => { if (g.level) g.level = mv(g.level); });
    store.set('games', games);
    if (settings.level) { settings.level = mv(settings.level); store.set('settings', settings); }
    const cur = store.get('current', null);
    if (cur && cur.level) { cur.level = mv(cur.level); store.set('current', cur); }
    const t = store.get('tour', null);
    if (t && Array.isArray(t.slots)) { t.slots = t.slots.map((x) => (x ? mv(x) : 0)); store.set('tour', t); }
    store.set('lv15', true);
  })();

  const BOTS = [
    { lv: 1, name: 'Minik Efe', color: '#7fb069', desc: 'Damayı yeni öğrendi. Sık sık taş verir.' },
    { lv: 2, name: 'Çaycı Cemil', color: '#9bb85a', desc: 'Bir gözü ocakta. Hamlelerinin çoğu rastgele.' },
    { lv: 3, name: 'Berber Yusuf', color: '#c9a44a', desc: 'İki hamle sonrasına bakar ama sık sık yanılır.' },
    { lv: 4, name: 'Bakkal Remzi', color: '#d9a441', desc: 'Bir hamle ötesini görür, gerisini pek düşünmez.' },
    { lv: 5, name: 'Terzi Fikret', color: '#c7864a', desc: 'Üç hamle hesaplar, dikkati çabuk dağılır.' },
    { lv: 6, name: 'Kahveci Hasan', color: '#b5733a', desc: 'Basit tuzakları görür, kombinasyonları kaçırır.' },
    { lv: 7, name: 'Postacı Zeki', color: '#6f9cc0', desc: 'Dört hamle görür ama acelecidir.' },
    { lv: 8, name: 'Muhtar Kemal', color: '#5f8fb4', desc: 'Birkaç hamle hesaplar, arada bir yanılır.' },
    { lv: 9, name: 'İmam Bayram', color: '#7d6fae', desc: 'Derin bakar, sabırsızlıktan hata yapar.' },
    { lv: 10, name: 'Nuri Hoca', color: '#8a6bb0', desc: 'Kolay kolay taş vermez, kombinasyonları görür.' },
    { lv: 11, name: 'Hakem Rıfat', color: '#a8584a', desc: 'Oyunu iyi okur, nadiren şaşar.' },
    { lv: 12, name: 'Pehlivan Selim', color: '#c0573f', desc: 'Derin hesaplar, çok nadir hata yapar.' },
    { lv: 13, name: 'Ayten Hanım', color: '#2f7f6f', desc: 'Hata yapmaz. Hamle başına 0,3 saniye düşünür.' },
    { lv: 14, name: 'Usta Hüseyin', color: '#3d4f7a', desc: 'Hamle başına 1,5 saniye hesaplar. Çok zor.' },
    { lv: 15, name: 'Damka', color: '#2b1d12', desc: 'Makine. Hamle başına 6 saniye, tam güç.' },
  ];
  const botName = (lv) => (BOTS[lv - 1] || BOTS[0]).name;

  /* ---------------- Elo ----------------
     Botlar: komşu seviyeler arasında maçlarla ölçülen farkların toplamı (tools/seviye-olc.js ai),
     tam güçteki seviye 13 = 2460'ta sabit. 13→14→15 ölçülmedi; düşünme süresinin 5 ve 4 katına
     çıkmasından tahmin (~+150, ~+130). Satırı tools/elo-guncelle.js ölçüm sonucundan yazar.
     Oyuncu: 1200'den başlar, her bot maçından sonra standart Elo (ilk 20 maç K=40, sonra K=20).
     Puan, kayıtlı oyunlardan her seferinde yeniden hesaplanır; ayrıca saklanmaz. */
  const BOT_ELO = [0, 110, 260, 740, 1060, 1190, 1440, 1500, 1740, 1920, 2100, 2250, 2360, 2460, 2610, 2740];
  const botElo = (lv) => BOT_ELO[lv] || 1200;
  const RATING_START = 1200;
  // puana sayılan oyunlar: bota karşı, baştan başlayan, en az 6 yarım hamle süren
  const isRated = (g) => g.mode === 'bot' && !g.start && g.level >= 1 && Array.isArray(g.sans) && g.sans.length >= 6;
  function ratingInfo() {
    const list = games.filter(isRated).slice().sort((a, b) => a.id - b.id);
    let r = RATING_START, n = 0;
    const by = {}, hist = [r];
    for (const g of list) {
      const exp = 1 / (1 + Math.pow(10, (botElo(g.level) - r) / 400));
      const s = g.winner === 0 ? 0.5 : g.winner === g.human ? 1 : 0;
      const d = Math.round((n < 20 ? 40 : 20) * (s - exp));
      by[g.id] = { before: r, delta: d };
      r += d; n++;
      hist.push(r);
    }
    return { rating: r, n, by, hist };
  }
  const fmtDelta = (d) => `<span class="delta ${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : '−'}${Math.abs(d)}</span>`;
  function ratingLine(rec) {
    if (!isRated(rec)) return rec.mode === 'bot' ? '<p class="muted small">Bu oyun Elo puanına sayılmadı.</p>' : '';
    const x = ratingInfo().by[rec.id];
    if (!x) return '';
    return `<p>Elo: <b class="mono">${x.before}</b> → <b class="mono">${x.before + x.delta}</b> ${fmtDelta(x.delta)}</p>`;
  }

  /* ---------------- motor ---------------- */
  class Engine {
    constructor() {
      this.w = new Worker('worker.js');
      this.seq = 0;
      this.pending = new Map();
      this.w.onmessage = (e) => {
        const p = this.pending.get(e.data.id);
        if (p) { this.pending.delete(e.data.id); p(e.data); }
      };
    }
    ask(msg) {
      return new Promise((res) => {
        const id = ++this.seq;
        this.pending.set(id, res);
        this.w.postMessage(Object.assign({}, msg, { id, board: Array.from(msg.board) }));
      });
    }
    clear() { this.w.postMessage({ type: 'clear' }); }
  }
  const botEngine = new Engine();
  const anaEngine = new Engine();
  const anaCache = new Map();
  function analyze(b, side, ms) {
    const key = D.posKey(b, side) + '@' + ms;
    if (!anaCache.has(key)) {
      if (anaCache.size > 400) anaCache.clear();
      anaCache.set(key, anaEngine.ask({ type: 'analyze', board: b, side, timeMs: ms }));
    }
    return anaCache.get(key);
  }

  /* ---------------- ses ---------------- */
  let actx = null;
  function sound(kind) {
    if (!settings.sound) return;
    try {
      actx = actx || new AudioContext();
      const t = actx.currentTime;
      const len = 0.07;
      const buf = actx.createBuffer(1, Math.floor(actx.sampleRate * len), actx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 4);
      const src = actx.createBufferSource(); src.buffer = buf;
      const f = actx.createBiquadFilter(); f.type = 'bandpass';
      f.frequency.value = kind === 'cap' ? 650 : kind === 'end' ? 420 : 1100; f.Q.value = 4;
      const g = actx.createGain(); g.gain.value = kind === 'cap' ? 1.6 : 1.1;
      src.connect(f).connect(g).connect(actx.destination);
      src.start(t);
    } catch { /* ses yok */ }
  }

  /* ---------------- yardımcılar ---------------- */
  function toast(msg, ms = 2200) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.h);
    toast.h = setTimeout(() => { t.hidden = true; }, ms);
  }
  function modal(html, bind) {
    const m = $('#modal'), c = $('#modal-card');
    c.innerHTML = html; m.hidden = false;
    const close = () => { m.hidden = true; c.innerHTML = ''; };
    if (bind) bind(c, close);
    return close;
  }
  const clampS = (s) => Math.max(-1500, Math.min(1500, s));
  // Kazanma yüzdesi: ölçek yumuşak tutuldu ki önde olan tarafın hataları da isabeti düşürsün
  const winp = (s) => 50 + 50 * Math.tanh(0.002 * clampS(s));
  function fmtScore(s) {
    if (s > WIN - 1000) return 'Kazanç';
    if (s < -WIN + 1000) return 'Kayıp';
    const v = s / 100;
    return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function newGame(start) {
    const g = new D.Game();
    if (start) {
      g.b = Int8Array.from(start.b); g.side = start.side; g.kingQuiet = 0;
      g.reps.clear(); g._countRep(1); g._refresh();
    }
    return g;
  }
  const pieceClass = (side) => (side > 0 ? 'w' : 'b') + (side < 0 && settings.pieces === 'wr' ? ' wr' : '') + (settings.pieces === 'wood' ? ' wood' : '');
  function applyTheme() { document.documentElement.dataset.skin = settings.skin; }

  /* ---------------- tahta görünümü ---------------- */
  class BoardView {
    constructor(el) {
      this.el = el;
      el.innerHTML = '<div class="grid"></div><div class="pieces"></div><svg class="overlay" viewBox="0 0 800 800"></svg>';
      this.grid = $('.grid', el); this.layer = $('.pieces', el); this.svg = $('.overlay', el);
      this.flipped = false;
      this.b = new Int8Array(64);
      this.pcEls = new Map();
      this.marks = {};
      this.sqEls = [];
      for (let i = 0; i < 64; i++) { const d = document.createElement('div'); this.grid.appendChild(d); this.sqEls.push(d); }
      this.onPress = null; this.onDrop = null;
      this.drag = null;
      el.addEventListener('pointerdown', (e) => this.down(e));
      el.addEventListener('pointermove', (e) => this.move(e));
      el.addEventListener('pointerup', (e) => this.up(e, true));
      el.addEventListener('pointercancel', (e) => this.up(e, false));
      this.applyLook();
    }
    sqAt(i) {
      const dr = i >> 3, dc = i & 7;
      return (this.flipped ? dr : 7 - dr) * 8 + (this.flipped ? 7 - dc : dc);
    }
    disp(s) {
      const r = s >> 3, c = s & 7;
      return [this.flipped ? r : 7 - r, this.flipped ? 7 - c : c];
    }
    sqFromPoint(x, y) {
      // Tarayıcının isabet testi 3D eğimi de hesaba katar
      const el = document.elementFromPoint(x, y);
      const sq = el && el.closest ? el.closest('.sq') : null;
      if (!sq || !this.el.contains(sq)) return -1;
      return +sq.dataset.sq;
    }
    applyLook() {
      this.el.dataset.look = settings.board;
      this.el.dataset.pieces = settings.pieces;
      const v3 = settings.view === '3d';
      this.el.classList.toggle('v3d', v3);
      if (this.el.parentElement) this.el.parentElement.classList.toggle('v3d', v3);
      for (let i = 0; i < 64; i++) {
        const s = this.sqAt(i), d = this.sqEls[i];
        d.dataset.sq = s;
        d.innerHTML = '';
        if (settings.coords) {
          if ((i >> 3) === 7) d.insertAdjacentHTML('beforeend', `<span class="coord f">${D.FILES[s & 7]}</span>`);
          if ((i & 7) === 0) d.insertAdjacentHTML('beforeend', `<span class="coord r">${(s >> 3) + 1}</span>`);
        }
      }
      this.paint();
      this.setPosition(this.b);
    }
    setFlipped(f) { if (this.flipped !== f) { this.flipped = f; this.applyLook(); } }
    pieceHTML(p) {
      const k = D.isKing(p);
      const top = `<div class="disc ${p > 0 ? 'w' : 'b'}${k ? ' k' : ''}">${k ? '<svg viewBox="0 0 24 24"><use href="#crown"/></svg>' : ''}</div>`;
      if (settings.view !== '3d') return top;
      // 3D: taş, üst üste dizilmiş ince katmanlardan oluşan bir silindir. Dama iki taş yüksekliğinde.
      const h = k ? 18 : 9;
      let layers = '<i class="sh"></i>';
      for (let z = 1; z < h; z++) layers += `<i class="ly" style="transform:translateZ(${z}px)"></i>`;
      if (k) layers += '<i class="seam" style="transform:translateZ(9px)"></i>';
      return `<div class="stk ${p > 0 ? 'w' : 'b'}" style="--h:${h}px">${layers}${top}</div>`;
    }
    place(el, s) {
      const [dr, dc] = this.disp(s);
      el.style.transform = `translate(${dc * 100}%, ${dr * 100}%)`;
    }
    setPosition(b) {
      this.b = Int8Array.from(b);
      this.layer.innerHTML = '';
      this.pcEls.clear();
      for (let s = 0; s < 64; s++) {
        const p = this.b[s];
        if (!p) continue;
        const el = document.createElement('div');
        el.className = 'pc';
        el.innerHTML = this.pieceHTML(p);
        this.place(el, s);
        this.layer.appendChild(el);
        this.pcEls.set(s, el);
      }
      this.paint();
    }
    async animate(m, after) {
      const el = this.pcEls.get(m.from);
      if (!settings.anim || !el) { this.setPosition(after); return; }
      el.style.zIndex = 4;
      el.classList.add('anim');
      void el.offsetWidth; // geçiş, ilk adımda da kesin çalışsın
      for (let i = 1; i < m.path.length; i++) {
        const a = m.path[i - 1], t = m.path[i];
        const dist = Math.abs((a >> 3) - (t >> 3)) + Math.abs((a & 7) - (t & 7));
        const dur = 150 + 45 * Math.sqrt(dist);
        el.style.setProperty('--mv', dur + 'ms');
        this.place(el, t);
        await sleep(dur + 20);
        if (m.caps.length) {
          const ce = this.pcEls.get(m.caps[i - 1]);
          if (ce) ce.classList.add('gone');
          sound('cap');
        }
      }
      if (!m.caps.length) sound('move');
      await sleep(m.caps.length ? 120 : 0);
      this.setPosition(after);
    }
    /* Sürükleyip bırakılan taş: bırakıldığı yerden hedef karenin ortasına kayar,
       yenen taşlar sırayla kaybolur. */
    async glide(m, after) {
      const el = this.pcEls.get(m.from);
      if (!settings.anim || !el) { this.setPosition(after); sound(m.caps.length ? 'cap' : 'move'); return; }
      el.classList.remove('drag');
      el.style.zIndex = 4;
      el.style.setProperty('--mv', '170ms');
      el.classList.add('anim');
      void el.offsetWidth;
      this.place(el, m.to);
      if (!m.caps.length) { await sleep(180); sound('move'); }
      for (let i = 0; i < m.caps.length; i++) {
        await sleep(i ? 110 : 150);
        const ce = this.pcEls.get(m.caps[i]);
        if (ce) ce.classList.add('gone');
        sound('cap');
      }
      await sleep(m.caps.length ? 170 : 0);
      this.setPosition(after);
    }
    clearAim() {
      if (this.aimSq !== undefined && this.aimSq !== null) {
        const d = this.sqEls.find((x) => +x.dataset.sq === this.aimSq);
        if (d) d.classList.remove('aim');
      }
      this.aimSq = null;
    }
    setAim(s) {
      if (s === this.aimSq) return;
      this.clearAim();
      if (s === null) return;
      const d = this.sqEls.find((x) => +x.dataset.sq === s);
      if (d) d.classList.add('aim');
      this.aimSq = s;
    }
    setMarks(marks) { this.marks = marks || {}; this.paint(); }
    paint() {
      const mk = this.marks;
      for (let i = 0; i < 64; i++) {
        const s = this.sqAt(i);
        let c = 'sq ' + (((s >> 3) + (s & 7)) % 2 ? 'l' : 'd');
        for (const k of ['last', 'lastpath', 'sel', 'bad', 'can', 'step', 'dest']) if (mk[k] && mk[k].has(s)) c += ' ' + k;
        if (s === this.aimSq) c += ' aim';
        this.sqEls[i].className = c;
      }
      for (const [s, el] of this.pcEls) el.classList.toggle('can', !!(mk.can && mk.can.has(s)));
    }
    arrows(list) {
      // list: [{path:[...], color}]
      let h = '<defs>';
      list.forEach((a, i) => { h += `<marker id="ah${i}${this.el.id}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="${a.color}"/></marker>`; });
      h += '</defs>';
      list.forEach((a, i) => {
        const pts = a.path.map((s) => { const [dr, dc] = this.disp(s); return `${dc * 100 + 50},${dr * 100 + 50}`; }).join(' ');
        h += `<polyline points="${pts}" fill="none" stroke="${a.color}" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" opacity=".82" marker-end="url(#ah${i}${this.el.id})"/>`;
      });
      this.svg.innerHTML = list.length ? h : '';
    }
    down(e) {
      if (e.button !== 0) return;
      const s = this.sqFromPoint(e.clientX, e.clientY);
      if (s < 0) return;
      const drag = this.onPress ? this.onPress(s) : false;
      const el = this.pcEls.get(s);
      if (drag && el) {
        this.drag = { s, el, x0: e.clientX, y0: e.clientY, moved: false };
        try { this.el.setPointerCapture(e.pointerId); } catch { /* yok */ }
      }
    }
    move(e) {
      const d = this.drag;
      if (!d) return;
      if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return;
      d.moved = true;
      const targets = this.targetsFor ? this.targetsFor(d.s) : [];
      if (settings.view === '3d') {
        // eğik tahtada taş, imlecin altındaki kareye kayarak geçer
        const s = this.sqFromPoint(e.clientX, e.clientY);
        if (s >= 0 && s !== d.at) {
          d.at = s;
          d.el.classList.remove('drag');
          d.el.style.setProperty('--mv', '110ms');
          d.el.classList.add('anim');
          this.place(d.el, s);
        }
        this.setAim(s >= 0 && targets.includes(s) ? s : null);
        return;
      }
      d.el.classList.remove('anim');
      d.el.classList.add('drag');
      const r = this.el.getBoundingClientRect(), size = r.width / 8;
      let x = e.clientX - r.left, y = e.clientY - r.top;
      // Mıknatıs: gidilebilir bir kareye yaklaşınca taş o karenin ortasına doğru çekilir
      let best = null, bd = Infinity;
      for (const t of targets) {
        const [dr, dc] = this.disp(t);
        const cx = (dc + 0.5) * size, cy = (dr + 0.5) * size;
        const dd = Math.hypot(cx - x, cy - y);
        if (dd < bd) { bd = dd; best = { cx, cy, t }; }
      }
      const R = size * 0.85;
      if (best && bd < R) {
        const k = Math.pow(1 - bd / R, 0.55) * 0.9;
        x += (best.cx - x) * k; y += (best.cy - y) * k;
        this.setAim(best.t);
      } else this.setAim(null);
      d.el.style.transform = `translate(${x - size / 2}px, ${y - size / 2}px)`;
    }
    up(e, ok) {
      const d = this.drag;
      if (!d) return;
      this.drag = null;
      const aim = this.aimSq;
      this.clearAim();
      if (!d.moved) { d.el.classList.remove('drag'); return; }
      // mıknatısın yakaladığı kare öncelikli, yoksa imlecin altındaki kare
      const s = !ok ? -1 : (aim !== null && aim !== undefined ? aim : this.sqFromPoint(e.clientX, e.clientY));
      const played = s >= 0 && this.onDrop ? this.onDrop(d.s, s) : false;
      if (!played) {
        // geçersiz yer: taş yerine kayarak döner
        d.el.classList.remove('drag');
        d.el.style.setProperty('--mv', '160ms');
        d.el.classList.add('anim');
        void d.el.offsetWidth;
        this.place(d.el, d.s);
      }
    }
  }

  /* ---------------- sekmeler ---------------- */
  const panes = ['play', 'train', 'lesson', 'tour', 'puzzles', 'puzzle', 'games', 'rules', 'settings', 'game', 'review'];
  function show(name) {
    for (const p of panes) $('#pane-' + p).hidden = p !== name;
    $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    document.body.classList.toggle('in-game', name === 'game' || name === 'review' || name === 'puzzle');
    if (name === 'play') renderPlay();
    if (name === 'games') renderGames();
    if (name === 'tour') renderTour();
    if (name === 'puzzles') renderPuzzles();
    if (name === 'train') renderTrain();
    if (name === 'lesson') $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === 'train'));
    if (name !== 'puzzle' && typeof PZ !== 'undefined') PZ.token++;
    if (name !== 'review') R.token++;
    window.scrollTo(0, 0);
  }
  $$('.tab').forEach((t) => t.addEventListener('click', () => show(t.dataset.tab)));

  /* ---------------- oyna sekmesi ---------------- */
  function botRecord(lv) {
    const r = { w: 0, d: 0, l: 0 };
    for (const g of games) {
      if (g.mode !== 'bot' || g.level !== lv) continue;
      if (g.winner === 0) r.d++; else if (g.winner === g.human) r.w++; else r.l++;
    }
    return r;
  }
  let homeBoard = null;
  function renderPlay() {
    // ana ekrandaki tahta: seçilen tahta/taş görünümüyle başlangıç dizilişi, seçilen renk altta
    if (!homeBoard) homeBoard = new BoardView($('#home-board'));
    homeBoard.setFlipped(settings.color === -1);
    homeBoard.setPosition(D.initialBoard());
    const grid = $('#bot-grid');
    grid.innerHTML = BOTS.map((b) => {
      const r = botRecord(b.lv);
      const rec = r.w + r.d + r.l ? `${r.w}G ${r.d}B ${r.l}M` : '';
      const on = settings.level === b.lv;
      return `<li><button class="bot${on ? ' on' : ''}" data-lv="${b.lv}">
        <span class="bot-lv">${b.lv}</span><span class="bot-name">${b.name}</span><span class="bot-rec">${rec ? rec + ' · ' : ''}<b>${botElo(b.lv)}</b></span></button>
        ${on ? `<p class="bot-desc">${b.desc}</p>` : ''}</li>`;
    }).join('');
    $$('.bot', grid).forEach((el) => el.addEventListener('click', () => {
      settings.level = +el.dataset.lv; saveSettings(); renderPlay();
    }));
    $$('#color-seg button').forEach((b) => b.classList.toggle('on', +b.dataset.color === settings.color));
    $('#opt-coach').checked = settings.coach;
    $('#opt-evalbar').checked = settings.evalbar;
    // devam eden oyun
    const cur = store.get('current', null);
    let banner = $('#resume');
    if (cur && cur.sans && cur.sans.length) {
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'resume'; banner.className = 'resume-line';
        const g = $('#bot-grid');
        g.parentNode.insertBefore(banner, g);
      }
      const who = cur.mode === 'bot' ? botName(cur.level) : 'iki kişilik';
      banner.innerHTML = `<span>Yarım kalan oyun: <b>${esc(who)}</b>, ${cur.sans.length}. hamle</span>
        <button class="btn small primary" id="resume-go">Devam et</button><button class="btn small ghost" id="resume-drop">Bırak</button>`;
      $('#resume-go').onclick = () => resumeGame(cur);
      $('#resume-drop').onclick = () => { store.del('current'); renderPlay(); };
    } else if (banner) banner.remove();
  }
  $$('#color-seg button').forEach((b) => b.addEventListener('click', () => { settings.color = +b.dataset.color; saveSettings(); renderPlay(); }));
  $('#opt-coach').addEventListener('change', (e) => { settings.coach = e.target.checked; saveSettings(); });
  $('#opt-evalbar').addEventListener('change', (e) => { settings.evalbar = e.target.checked; saveSettings(); });
  $('#start-bot').addEventListener('click', () => {
    const human = settings.color === 0 ? (Math.random() < 0.5 ? 1 : -1) : settings.color;
    startGame({ mode: 'bot', level: settings.level, human, coach: settings.coach, evalbar: settings.evalbar });
  });
  $('#start-local').addEventListener('click', () => startGame({ mode: 'local', human: 1, coach: false, evalbar: settings.evalbar }));

  /* ---------------- oyun ---------------- */
  const gameBoard = new BoardView($('#game-board'));
  const G = { game: null, token: 0, busy: false, sel: null, hint: null, coachWait: null, hintsUsed: 0, takebacks: 0 };

  function startGame(o, sans) {
    G.token++;
    Object.assign(G, {
      mode: o.mode, level: o.level || 0, human: o.human, coach: !!o.coach, evalbar: !!o.evalbar,
      start: o.start || null, game: newGame(o.start), busy: false, sel: null, hint: null, hintsUsed: 0, takebacks: 0,
      startCounts: null, t0: Date.now() - (o.elapsed || 0), tEnd: null, tour: o.tour || null,
    });
    if (G.tour) G.coach = false; // turnuvada koç, ipucu ve geri alma yok
    G.startCounts = D.countPieces(G.game.b);
    botEngine.clear();
    if (sans) for (const n of sans) if (!G.game.playNotation(n)) break;
    gameBoard.setFlipped(G.mode === 'bot' ? G.human < 0 : false);
    gameBoard.setPosition(G.game.b);
    $('#coach-box').hidden = true;
    $('#game-evalbar').hidden = !G.evalbar;
    $('#game-title').textContent = G.tour ? `Turnuva · ${ROUNDS[G.tour.round]} · ${botName(G.level)}`
      : G.mode === 'bot' ? `${botName(G.level)} · seviye ${G.level}` : 'İki kişilik';
    $('#b-hint').hidden = G.mode !== 'bot' || !!G.tour;
    $('#b-undo').hidden = !!G.tour;
    show('game');
    saveCurrent();
    renderGame();
    if (G.game.result) endGame();
    else if (G.mode === 'bot' && G.game.side !== G.human) botMove();
    else afterTurnChange();
  }
  function resumeGame(cur) { startGame(cur, cur.sans); }
  function saveCurrent() {
    if (!G.game || G.game.result) { store.del('current'); return; }
    store.set('current', {
      mode: G.mode, level: G.level, human: G.human, coach: G.coach, evalbar: G.evalbar, tour: G.tour,
      start: G.start ? { b: Array.from(G.start.b), side: G.start.side } : null, sans: G.game.sans(),
      elapsed: Date.now() - G.t0,
    });
  }
  function fmtClock(ms) {
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    const two = (n) => String(n).padStart(2, '0');
    return (h ? h + ':' + two(m) : two(m)) + ':' + two(s % 60);
  }
  setInterval(() => {
    if (!G.game || $('#pane-game').hidden) return;
    $('#game-clock').textContent = fmtClock((G.tEnd || Date.now()) - G.t0);
  }, 500);

  const humanTurn = () => G.game && !G.game.result && !G.busy && (G.mode === 'local' || G.game.side === G.human);
  const pathStarts = (p, pre) => pre.every((s, i) => p[i] === s);
  function candidates() { return G.sel ? G.game.legal.filter((m) => pathStarts(m.path, G.sel)) : []; }

  function renderGame() {
    const g = G.game;
    const last = g.history[g.history.length - 1];
    const marks = {};
    if (last) {
      marks.last = new Set([last.move.from, last.move.to]);
      marks.lastpath = new Set(last.move.path.slice(1, -1));
    }
    if (humanTurn()) {
      const forced = g.legal.length && g.legal[0].caps.length > 0;
      if (G.sel) {
        const c = candidates();
        marks.sel = new Set(G.sel);
        if (settings.hints) {
          marks.step = new Set(c.map((m) => m.path[G.sel.length]).filter((s) => s !== undefined));
          marks.dest = new Set(c.map((m) => m.to));
          for (const s of marks.step) marks.dest.delete(s);
        }
      } else if (forced) {
        marks.can = new Set(g.legal.map((m) => m.from));
      }
    }
    gameBoard.setMarks(marks);
    gameBoard.arrows(G.hint ? [{ path: G.hint, color: '#5aa7d6' }] : []);
    renderPlayers();
    renderStatus();
    renderMoveList($('#game-moves'), g.history.map((h) => h.san), g.history.length, null, G.start ? G.start.side : 1);
    $('#b-undo').disabled = !!G.tour || !g.history.length || !!g.result || (G.mode === 'bot' && !g.history.some((h) => h.side === G.human));
    $('#b-hint').disabled = !humanTurn();
    $('#b-draw').disabled = !!g.result || G.busy;
    $('#b-resign').disabled = !!g.result;
    if (G.evalbar) updateEvalbar();
  }

  function playerRowHTML(side, game, startCounts, label, sub) {
    const c = D.countPieces(game.b);
    const lost = side > 0 ? startCounts.b - c.b : startCounts.w - c.w; // bu tarafın aldığı taş
    const active = !game.result && game.side === side;
    return [active, `<span class="chip-disc ${pieceClass(side)}"></span>
      <span class="pname">${esc(label)}</span>${sub ? `<span class="plv">${esc(sub)}</span>` : ''}
      <span class="caps" title="Aldığı taş">${lost ? '+' + lost : ''}</span>`];
  }
  function renderPlayers() {
    const bottom = gameBoard.flipped ? -1 : 1;
    for (const [id, side] of [['#p-bottom', bottom], ['#p-top', -bottom]]) {
      let label, sub = '';
      if (G.mode === 'bot') {
        if (side === G.human) { label = 'Sen'; sub = ratingInfo().rating + ' Elo' + (G.coach ? ' · koç açık' : ''); }
        else { label = botName(G.level); sub = botElo(G.level) + ' Elo'; }
      } else label = side > 0 ? 'Beyaz' : 'Siyah';
      const [active, html] = playerRowHTML(side, G.game, G.startCounts, label, sub);
      const el = $(id); el.innerHTML = html; el.classList.toggle('active', active);
    }
  }

  const REASONS = {
    taskalmadi: 'Bütün taşlar alındı.', kilit: 'Hamle yapacak taş kalmadı.', tektas: 'İki tarafta da tek taş kaldı.',
    tekrar: 'Aynı konum üçüncü kez geldi.', hamlesiniri: '32 dama hamlesi boyunca taş alınmadı.',
    terk: 'Terk edildi.', anlasma: 'Beraberlikte anlaşıldı.',
  };
  function renderStatus() {
    const g = G.game, el = $('#game-status');
    el.className = 'status';
    if (g.result) {
      const w = g.result.winner;
      el.innerHTML = (w === 0 ? 'Berabere' : (w > 0 ? 'Beyaz' : 'Siyah') + ' kazandı') + `<span class="sub">${REASONS[g.result.reason] || ''}</span>`;
      return;
    }
    const forced = g.legal[0] && g.legal[0].caps.length;
    const sideName = g.side > 0 ? 'Beyaz' : 'Siyah';
    let main;
    if (G.mode === 'bot') main = g.side === G.human ? 'Sıra sende' : `${botName(G.level)} düşünüyor…`;
    else main = `Sıra ${sideName.toLowerCase()}da`;
    if (G.coachWait) main = 'Koç hamleye bakıyor…';
    let sub = '';
    if (forced && (G.mode === 'local' || g.side === G.human)) {
      el.classList.add('forced');
      sub = `Yeme zorunlu: en çok taş alan yol ${g.legal[0].caps.length} taş alıyor.`;
    } else if (G.sel && G.sel.length > 1) sub = 'Yemeye devam et: sıradaki kareyi seç.';
    el.innerHTML = main + (sub ? `<span class="sub">${sub}</span>` : '');
  }

  function renderMoveList(el, sans, cur, badges, firstSide, onClick) {
    let h = '';
    let ply = 0, no = 1;
    const cells = [];
    if (firstSide < 0) cells.push(null);
    for (let i = 0; i < sans.length; i++) cells.push(i);
    for (let k = 0; k < cells.length; k += 2) {
      h += `<div class="no">${no++}.</div>`;
      for (const i of [cells[k], cells[k + 1]]) {
        if (i === null || i === undefined) { h += '<div class="mv"></div>'; continue; }
        const b = badges && badges[i];
        h += `<div class="mv${i + 1 === cur ? ' cur' : ''}" data-i="${i + 1}">${b ? `<span class="badge ${b.c}" title="${CLS[b.c].t}">${CLS[b.c].s}</span>` : ''}${esc(sans[i])}</div>`;
        ply++;
      }
    }
    el.innerHTML = h;
    el.classList.toggle('clickable', !!onClick);
    if (onClick) $$('.mv[data-i]', el).forEach((m) => m.addEventListener('click', () => onClick(+m.dataset.i)));
    const c = $('.mv.cur', el);
    if (c) {
      // scrollIntoView bütün sayfayı da kaydırır; sadece listenin kendisini kaydır
      const cr = c.getBoundingClientRect(), er = el.getBoundingClientRect();
      if (cr.top < er.top) el.scrollTop += cr.top - er.top - 4;
      else if (cr.bottom > er.bottom) el.scrollTop += cr.bottom - er.bottom + 4;
    }
    else el.scrollTop = el.scrollHeight;
  }

  async function updateEvalbar() {
    const g = G.game, tok = G.token, len = g.history.length;
    if (g.result) {
      setEvalbar($('#game-evalbar'), g.result.winner * WIN, gameBoard.flipped);
      return;
    }
    const r = await analyze(g.b, g.side, 400);
    if (tok !== G.token || len !== G.game.history.length || !r.list.length) return;
    setEvalbar($('#game-evalbar'), r.list[0].score * g.side, gameBoard.flipped);
  }
  function setEvalbar(el, sW, flipped) {
    const v = winp(sW);
    $('.evalbar-fill', el).style.height = v + '%';
    el.classList.toggle('flip', flipped);
    el.classList.toggle('black-ahead', sW < 0);
    $('.evalbar-num', el).textContent = fmtScore(Math.abs(sW)).replace('+', '');
  }

  /* --- hamle girişi --- */
  gameBoard.onPress = (s) => {
    if (!$('#pane-game').hidden && humanTurn()) {
      const g = G.game;
      if (G.sel) {
        const c = candidates();
        if (c.some((m) => m.path[G.sel.length] === s || m.to === s)) { tryTarget(s); return false; }
      }
      if (G.sel && G.sel.length > 1 && G.sel[0] === s) { G.sel = null; renderGame(); return false; }
      if (g.legal.some((m) => m.from === s)) {
        G.sel = [s]; G.hint = null; renderGame(); return true;
      }
      if (g.b[s] * g.side > 0 && g.legal.length && g.legal[0].caps.length) toast('Yeme zorunlu: yanıp sönen taşlardan biriyle oyna.');
      G.sel = null; renderGame();
    }
    return false;
  };
  // Sürüklerken mıknatısın çekeceği kareler: sıradaki yeme adımları ve varış kareleri
  const dragTargets = (sel, cands) => {
    if (!sel) return [];
    const set = new Set();
    for (const m of cands) { if (m.path[sel.length] !== undefined) set.add(m.path[sel.length]); set.add(m.to); }
    return [...set];
  };
  gameBoard.targetsFor = (from) => (G.sel && G.sel[0] === from ? dragTargets(G.sel, candidates()) : []);
  gameBoard.onDrop = (from, s) => {
    if (!humanTurn() || !G.sel || G.sel[0] !== from || from === s) return false;
    return tryTarget(s, true);
  };

  function tryTarget(s, dragged) {
    const c = candidates();
    const k = G.sel.length;
    // Önce bir sonraki yeme adımı mı diye bak (yemeyi kare kare oynamak)
    if (c.some((m) => m.path[k] === s)) {
      G.sel = G.sel.concat([s]);
      const c2 = candidates();
      if (c2.length === 1 && c2[0].path.length === G.sel.length) { commit(c2[0], dragged); return true; }
      renderGame();
      return false;
    }
    // Yoksa doğrudan varış karesi mi (yemeyi tek seferde oynamak)
    const atDest = c.filter((m) => m.to === s);
    if (atDest.length === 1) { commit(atDest[0], dragged); return true; }
    if (atDest.length > 1) {
      // aynı kareye birden çok yol: ortak başlangıca kadar ilerle, gerisini kullanıcı seçsin
      let pre = atDest[0].path.slice();
      for (const m of atDest) { let k = 0; while (k < pre.length && m.path[k] === pre[k]) k++; pre = pre.slice(0, k); }
      G.sel = pre;
      toast('Bu kareye birden çok yoldan gidiliyor; yolu kare kare seç.');
      renderGame();
    }
    return false;
  }

  async function commit(m, dragged) {
    G.sel = null;
    if (G.mode === 'bot' && G.coach && G.game.legal.length > 1) {
      const tok = G.token;
      G.busy = true; G.coachWait = true; renderGame();
      gameBoard.setMarks({ sel: new Set([m.from]), dest: new Set([m.to]) });
      const warn = await coachCheck(m, tok);
      if (tok !== G.token) return;
      G.coachWait = null; G.busy = false;
      if (warn) { showCoach(m, warn, dragged); return; }
    }
    play(m, dragged);
  }

  // Koç sadece gerçek taş kaybında (ya da oyunu kaybettiren hamlede) uyarır.
  // Puan farkına değil, hamleden sonraki olası devamda taş sayısının ne olduğuna bakar;
  // dama çıkmak ya da daha yavaş ilerlemek taş kaybı sayılmaz.
  const pieceDiff = (b, side) => { let d = 0; for (let i = 0; i < 64; i++) { const p = b[i]; if (p) d += p * side > 0 ? 1 : -1; } return d; };
  function lineEnd(b0, side, line) {
    const b = Int8Array.from(b0); let s = side;
    for (const n of line) { const mv = D.genMoves(b, s).find((x) => D.notation(x) === n); if (!mv) break; D.makeMove(b, mv); s = -s; }
    return b;
  }
  async function coachCheck(m, tok) {
    const b = G.game.b, side = G.game.side, n = D.notation(m);
    const r = await analyze(b, side, 700);
    if (tok !== G.token || !r.list.length) return null;
    const best = r.list[0], mine = r.list.find((x) => x.n === n);
    if (!mine || mine.n === best.n) return null;
    if (mine.score < -WIN + 1000 && best.score > -WIN + 1000) return { kind: 'lose' };
    if (clampS(best.score) - clampS(mine.score) < 100) return null; // hızlı eleme
    const child = Int8Array.from(b); D.makeMove(child, m);
    const pr = await anaEngine.ask({ type: 'pv', board: child, side: -side, timeMs: 500 });
    if (tok !== G.token) return null;
    const line = [n].concat(pr.pv);
    const now = pieceDiff(b, side);
    const mineAfter = pieceDiff(lineEnd(b, side, line), side);
    const bestAfter = pieceDiff(lineEnd(b, side, r.pv), side);
    const lost = Math.min(now - mineAfter, bestAfter - mineAfter);
    if (lost >= 1) return { kind: 'pieces', lost, line: line.slice(0, 6) };
    return null;
  }

  function showCoach(m, warn, dragged) {
    const box = $('#coach-box');
    const why = warn.kind === 'lose'
      ? 'Bu hamleden sonra oyunu kaybediyorsun.'
      : `Bu hamleden sonra ${warn.lost} taş kaybediyorsun.<div class="line">Olası devam: ${warn.line.map(esc).join(' ')}</div>`;
    box.className = 'coach';
    box.innerHTML = `<div><b>Dikkat!</b> ${why}</div>
      <div class="row-gap"><button class="btn small primary" id="coach-back">Geri dön, düşüneyim</button><button class="btn small" id="coach-go">Yine de oyna</button></div>`;
    box.hidden = false;
    gameBoard.setPosition(G.game.b);
    gameBoard.setMarks({ sel: new Set([m.from]), bad: new Set([m.to]) });
    $('#coach-back').onclick = () => { box.hidden = true; renderGame(); };
    $('#coach-go').onclick = () => { box.hidden = true; play(m); };
    renderStatus();
  }

  async function play(m, dragged) {
    const tok = G.token;
    G.sel = null; G.hint = null;
    $('#coach-box').hidden = true;
    G.game.play(m);
    G.busy = true;
    if (dragged) await gameBoard.glide(m, G.game.b);
    else await gameBoard.animate(m, G.game.b);
    if (tok !== G.token) return;
    G.busy = false;
    saveCurrent();
    renderGame();
    if (G.game.result) { endGame(); return; }
    if (G.mode === 'bot' && G.game.side !== G.human) botMove();
    else afterTurnChange();
  }

  function afterTurnChange() {
    // insan sırasında koç analizi şimdiden başlasın
    if (G.mode === 'bot' && G.coach && G.game.side === G.human && !G.game.result) analyze(G.game.b, G.game.side, 700);
  }

  async function botMove() {
    const tok = G.token;
    G.busy = true; renderGame();
    const t0 = Date.now();
    const r = await botEngine.ask({ type: 'bot', board: G.game.b, side: G.game.side, level: G.level });
    if (tok !== G.token) return;
    const wait = 450 - (Date.now() - t0);
    if (wait > 0) await sleep(wait);
    if (tok !== G.token) return;
    const m = G.game.legal.find((x) => D.notation(x) === r.n) || G.game.legal[0];
    G.busy = false;
    play(m);
  }

  function endGame() {
    G.busy = false;
    G.tEnd = Date.now();
    store.del('current');
    renderGame();
    sound('end');
    const g = G.game, res = g.result;
    const rec = {
      id: Date.now(), date: new Date().toISOString(), mode: G.mode, level: G.level, human: G.mode === 'bot' ? G.human : 0,
      winner: res.winner, reason: res.reason, sans: g.sans(),
      start: G.start ? { b: Array.from(G.start.b), side: G.start.side } : null,
      hints: G.hintsUsed, takebacks: G.takebacks, ms: G.tEnd - G.t0, tour: G.tour,
    };
    if (rec.sans.length) { games.unshift(rec); saveGames(); renderStats(); }
    G.lastRec = rec;
    trainOnGameEnd(rec);
    if (G.tour) { tourGameOver(rec); return; }
    let title;
    if (G.mode === 'bot') title = res.winner === 0 ? 'Berabere' : res.winner === G.human ? 'Kazandın!' : 'Kaybettin';
    else title = res.winner === 0 ? 'Berabere' : (res.winner > 0 ? 'Beyaz' : 'Siyah') + ' kazandı';
    modal(`<h2>${title}</h2><p class="muted">${REASONS[res.reason] || ''} ${rec.sans.length} hamle oynandı.</p>${ratingLine(rec)}
      <div class="row-gap"><button class="btn primary" data-a="review">Oyunu incele</button><button class="btn" data-a="again">Rövanş</button><button class="btn ghost" data-a="close">Kapat</button></div>`,
    (c, close) => {
      $('[data-a=review]', c).onclick = () => { close(); if (rec.sans.length) openReview(rec); };
      $('[data-a=again]', c).onclick = () => {
        close();
        const human = G.mode === 'bot' ? -G.human : 1;
        startGame({ mode: G.mode, level: G.level, human, coach: G.coach, evalbar: G.evalbar });
      };
      $('[data-a=close]', c).onclick = close;
    });
  }

  /* --- düğmeler --- */
  function undo() {
    const g = G.game;
    if (!g || g.result || !g.history.length) return;
    G.token++; G.busy = false; G.sel = null; G.hint = null; G.coachWait = null;
    $('#coach-box').hidden = true;
    if (G.mode === 'bot') {
      if (!g.history.some((h) => h.side === G.human)) return;
      do g.undo(); while (g.history.length && g.side !== G.human);
      G.takebacks++;
    } else g.undo();
    gameBoard.setPosition(g.b);
    saveCurrent();
    renderGame();
    if (G.mode === 'bot' && g.side !== G.human) botMove(); else afterTurnChange();
  }
  $('#b-undo').addEventListener('click', undo);
  $('#b-flip').addEventListener('click', () => { gameBoard.setFlipped(!gameBoard.flipped); renderGame(); });
  $('#b-hint').addEventListener('click', async () => {
    if (!humanTurn()) return;
    const tok = G.token, len = G.game.history.length;
    $('#b-hint').disabled = true;
    const r = await analyze(G.game.b, G.game.side, 1200);
    if (tok !== G.token || len !== G.game.history.length || !r.list.length) return;
    const m = G.game.legal.find((x) => D.notation(x) === r.list[0].n);
    G.hint = m ? m.path : null; G.hintsUsed++;
    renderGame();
    toast('İpucu: ' + r.list[0].n);
  });
  $('#b-draw').addEventListener('click', async () => {
    const g = G.game;
    if (g.result) return;
    if (G.mode === 'local') {
      modal(`<h2>Beraberlik</h2><p class="muted">İki taraf da beraberliği kabul ediyor mu?</p>
        <div class="row-gap"><button class="btn primary" data-a="y">Evet, berabere</button><button class="btn ghost" data-a="n">Hayır</button></div>`,
      (c, close) => {
        $('[data-a=y]', c).onclick = () => { close(); g.finish({ winner: 0, reason: 'anlasma' }); endGame(); };
        $('[data-a=n]', c).onclick = close;
      });
      return;
    }
    const tok = G.token;
    const r = await analyze(g.b, g.side, 600);
    if (tok !== G.token || g.result) return;
    const sBot = r.list.length ? (g.side === G.human ? -r.list[0].score : r.list[0].score) : 0;
    const accept = sBot <= -60 || (sBot <= 20 && g.history.length >= 30);
    if (accept) { g.finish({ winner: 0, reason: 'anlasma' }); G.token++; endGame(); }
    else toast(`${botName(G.level)} beraberliği kabul etmedi.`);
  });
  const resignBtn = $('#b-resign');
  resignBtn.addEventListener('click', () => {
    if (!resignBtn.classList.contains('armed')) {
      resignBtn.classList.add('armed'); resignBtn.lastChild.textContent = 'Emin misin?';
      setTimeout(() => { resignBtn.classList.remove('armed'); resignBtn.lastChild.textContent = 'Terk et'; }, 2500);
      return;
    }
    resignBtn.classList.remove('armed'); resignBtn.lastChild.textContent = 'Terk et';
    const g = G.game;
    const loser = G.mode === 'bot' ? G.human : g.side;
    G.token++;
    g.finish({ winner: -loser, reason: 'terk' });
    endGame();
  });
  $('#game-back').addEventListener('click', () => { G.token++; G.busy = false; show('play'); });

  /* ---------------- inceleme ---------------- */
  const revBoard = new BoardView($('#rev-board'));
  const R = { token: 0 };
  const CLS = {
    great: { s: '!!', t: 'Kombinasyon!' },
    best: { s: '★', t: 'En iyi' },
    good: { s: '✓', t: 'İyi' },
    inacc: { s: '?!', t: 'Kusurlu' },
    mist: { s: '?', t: 'Hata' },
    blund: { s: '??', t: 'Büyük hata' },
    forced: { s: '→', t: 'Zorunlu' },
  };
  // Sınıflama, kazanma şansındaki düşüşe göre: eşit oyunda bir taş vermek "hata",
  // iki taş vermek "büyük hata"; zaten çok öndeyken verilen taş daha hafif sayılır.
  function classify(x) {
    if (x.forced) return 'forced';
    if (x.isBest && x.sac && x.gap >= 150) return 'great';
    const d = Math.max(0, winp(x.bs) - winp(x.ps));
    if (x.isBest || d <= 1) return 'best';
    if (d <= 3.5) return 'good';
    if (d <= 8) return 'inacc';
    if (d <= 17) return 'mist';
    return 'blund';
  }
  const isWeak = (x) => x.c === 'inacc' || x.c === 'mist' || x.c === 'blund';
  const moveAcc = (x) => {
    const d = Math.max(0, winp(x.bs) - winp(x.ps));
    return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * d) - 3.1669));
  };

  function openReview(rec) {
    R.token++;
    const tok = R.token;
    R.rec = rec;
    const g = newGame(rec.start);
    R.pos = [{ b: Int8Array.from(g.b), side: g.side }];
    R.moves = [];
    for (const n of rec.sans) {
      const m = g.playNotation(n);
      if (!m) break;
      R.moves.push(m);
      R.pos.push({ b: Int8Array.from(g.b), side: g.side });
    }
    R.sans = rec.sans.slice(0, R.moves.length);
    R.firstSide = rec.start ? rec.start.side : 1;
    R.ana = rec.review && rec.review.length === R.moves.length ? rec.review : new Array(R.moves.length).fill(null);
    R.i = R.moves.length;
    revBoard.setFlipped(rec.mode === 'bot' ? rec.human < 0 : false);
    const names = (side) => rec.mode === 'bot' ? (side === rec.human ? 'Sen' : `${botName(rec.level)} · seviye ${rec.level}`) : (side > 0 ? 'Beyaz' : 'Siyah');
    R.names = names;
    $('#rev-title').textContent = 'Oyun incelemesi';
    show('review');
    renderReview();
    if (R.ana.some((x) => !x)) runReview(tok);
    else finishReview();
  }

  /* Hata türü (antrenman için):
       oyunsonu – az taş kaldığında yapılan hata (toplam ≤ 8 taş)
       tuzak    – rakip taş verip toplu yiyor ya da çoklu yeme yapıyor
       dama     – hata rakibe kısa sürede dama yolu açıyor
       firsat   – kendi taş verip alma kombinasyonunu kaçırmak
       diger    – konumsal hata */
  const KIND_TR = { tuzak: 'Tuzağa düşmek', firsat: 'Fırsatı kaçırmak', dama: 'Dama yolu açmak', oyunsonu: 'Oyun sonu hatası', diger: 'Konumsal hata' };
  function lineInfo(b0, side, line) {
    const b = Int8Array.from(b0);
    let s = side, prevQuiet = false;
    const info = { oppPromote: false, oppMulti: 0, forcedOnMe: false };
    line.slice(0, 6).forEach((n, i) => {
      const m = D.genMoves(b, s).find((x) => D.notation(x) === n);
      if (!m) return;
      if (s !== side) {
        if (m.promote) info.oppPromote = true;
        info.oppMulti = Math.max(info.oppMulti, m.caps.length);
        prevQuiet = !m.caps.length;
      } else if (i > 0 && m.caps.length && prevQuiet) info.forcedOnMe = true; // rakip taş verdi, ben almak zorunda kaldım
      D.makeMove(b, m);
      s = -s;
    });
    return info;
  }
  function mistakeKind(b, side, played, x) {
    const c = D.countPieces(b);
    if (c.w + c.b <= 8) return 'oyunsonu';
    const mine = lineInfo(b, side, [played].concat(x.opv || []));
    if (mine.oppMulti >= 2 || (mine.forcedOnMe && mine.oppMulti >= 1)) return 'tuzak';
    if (mine.oppPromote && !lineInfo(b, side, x.pv || []).oppPromote) return 'dama';
    if (x.sac) return 'firsat';
    return 'diger';
  }

  async function runReview(tok) {
    const n = R.moves.length;
    const prog = $('#rev-progress');
    prog.hidden = false;
    for (let k = 0; k < n; k++) {
      if (R.ana[k]) continue;
      const p = R.pos[k];
      const r = await analyze(p.b, p.side, 350);
      if (tok !== R.token) return;
      const best = r.list[0], mine = r.list.find((x) => x.n === R.sans[k]) || best;
      const x = { bn: best.n, bs: best.score, ps: mine.score, pv: r.pv.slice(0, 8), forced: r.list.length === 1 };
      x.isBest = best.n === mine.n || mine.score >= best.score;
      x.loss = Math.max(0, clampS(best.score) - clampS(mine.score));
      x.gap = r.list.length > 1 ? clampS(best.score) - clampS(r.list[1].score) : 0;
      const bm = D.genMoves(p.b, p.side).find((m) => D.notation(m) === best.n);
      if (bm) { const c = Int8Array.from(p.b); D.makeMove(c, bm); x.sac = D.genCaptures(c, -p.side).length > 0; }
      x.c = classify(x);
      // hata ise, "Hatalarım" bulmacası için kabul edilecek iyi hamleleri sakla
      if (x.c === 'mist' || x.c === 'blund') {
        x.ok = r.list.filter((y) => y.score >= best.score - 40).map((y) => y.n);
        // hatanın türü için: oynanan hamleden sonra rakibin en iyi devamı
        const child = Int8Array.from(p.b);
        const pm = D.genMoves(p.b, p.side).find((m) => D.notation(m) === R.sans[k]);
        if (pm) {
          D.makeMove(child, pm);
          const pr = await anaEngine.ask({ type: 'pv', board: child, side: -p.side, timeMs: 300 });
          if (tok !== R.token) return;
          x.opv = (pr.pv || []).slice(0, 8);
        }
        x.kind = mistakeKind(p.b, p.side, R.sans[k], x);
      }
      R.ana[k] = x;
      $('i', prog).style.width = ((k + 1) / n * 100) + '%';
      $('span', prog).textContent = `${k + 1} / ${n}`;
      if (k % 3 === 0 || k === n - 1) renderReview();
    }
    finishReview();
  }

  function finishReview() {
    $('#rev-progress').hidden = true;
    const rec = R.rec;
    rec.review = R.ana;
    rec.acc = { 1: sideAcc(1), '-1': sideAcc(-1) };
    const idx = games.findIndex((g) => g.id === rec.id);
    if (idx >= 0) { games[idx] = rec; saveGames(); }
    collectMistakes(rec);
    trainOnReview(rec);
    renderReview();
  }
  function sideAcc(side) {
    const xs = R.ana.map((x, k) => [x, R.pos[k].side]).filter(([x, s]) => x && s === side && !x.forced).map(([x]) => moveAcc(x));
    return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 10) / 10 : null;
  }
  // beyazın gözünden konum değerlendirmesi
  function evalAt(i) {
    if (i < R.moves.length && R.ana[i]) return R.ana[i].bs * R.pos[i].side;
    if (i > 0 && R.ana[i - 1]) {
      if (i === R.moves.length && R.rec.winner !== undefined && R.rec.reason !== 'terk' && R.rec.reason !== 'anlasma') {
        const end = newGame({ b: R.pos[i].b, side: R.pos[i].side });
        if (end.result) return end.result.winner * WIN;
      }
      return R.ana[i - 1].ps * R.pos[i - 1].side;
    }
    return null;
  }

  function renderReview() {
    const i = R.i, n = R.moves.length;
    revBoard.setPosition(R.pos[i].b);
    const marks = {};
    const arrows = [];
    if (i > 0) {
      const m = R.moves[i - 1];
      marks.last = new Set([m.from, m.to]);
      marks.lastpath = new Set(m.path.slice(1, -1));
      const x = R.ana[i - 1];
      // Alternatif hamle sadece gerçekten kayıp varsa gösterilir; "En iyi"/"İyi" sayılan hamleye ok çizilmez
      if (x && isWeak(x)) {
        const bm = D.genMoves(R.pos[i - 1].b, R.pos[i - 1].side).find((mm) => D.notation(mm) === x.bn);
        if (bm) arrows.push({ path: bm.path, color: '#5aa7d6' });
      }
    }
    revBoard.setMarks(marks);
    revBoard.arrows(arrows);
    // oyuncular
    const bottom = revBoard.flipped ? -1 : 1;
    const g = newGame({ b: R.pos[i].b, side: R.pos[i].side });
    const startCounts = D.countPieces(R.pos[0].b);
    for (const [id, side] of [['#r-bottom', bottom], ['#r-top', -bottom]]) {
      const [active, html] = playerRowHTML(side, g, startCounts, R.names(side), '');
      const el = $(id); el.innerHTML = html; el.classList.toggle('active', active && i < n);
    }
    // değerlendirme çubuğu
    const ev = evalAt(i);
    if (ev !== null) setEvalbar($('#rev-evalbar'), ev, revBoard.flipped);
    // özet
    const sum = $('#rev-summary');
    if (R.ana.every((x) => x)) {
      sum.innerHTML = [1, -1].map((side) => {
        const acc = sideAcc(side);
        const cnt = {};
        R.ana.forEach((x, k) => { if (R.pos[k].side === side) cnt[x.c] = (cnt[x.c] || 0) + 1; });
        const parts = ['great', 'best', 'inacc', 'mist', 'blund'].filter((c) => cnt[c]).map((c) => `<span><span class="badge ${c}">${CLS[c].s}</span> ${cnt[c]}</span>`).join('');
        return `<div><div class="who"><span class="chip-disc ${pieceClass(side)}" style="width:12px;height:12px"></span>${esc(R.names(side))}</div>
          <div class="acc">${acc === null ? '–' : '%' + acc.toFixed(1)}</div><div class="cnt">${parts}</div></div>`;
      }).join('');
    } else sum.innerHTML = '';
    drawGraph();
    // yorum
    const cm = $('#rev-comment');
    if (i === 0) cm.innerHTML = '<span class="muted">Başlangıç konumu. Hamleler arasında ← → tuşlarıyla gezin.</span>';
    else {
      const x = R.ana[i - 1], san = R.sans[i - 1];
      const moveNo = Math.floor((i - 1 + (R.firstSide < 0 ? 1 : 0)) / 2) + 1;
      const head = `<b>${moveNo}${R.pos[i - 1].side > 0 ? '.' : '…'} ${esc(san)}</b>`;
      if (!x) cm.innerHTML = head + ' <span class="muted">— inceleniyor…</span>';
      else {
        let txt = `${head} — <b>${CLS[x.c].t}</b>`;
        if (x.c === 'forced') txt += '. Başka hamle yoktu.';
        else if (x.c === 'great') txt += ' Taş verip fazlasını alan doğru hamle.';
        else if (isWeak(x)) {
          if (x.kind) txt += ` <span class="kind-tag">${KIND_TR[x.kind]}</span>`;
          txt += `. En iyisi <b>${esc(x.bn)}</b> idi`;
          if (x.sac && x.loss >= 150) txt += ' — <b>kaçırılan kombinasyon</b>';
          txt += '.';
        } else if (!x.isBest) txt += x.c === 'good' ? '. Motorun ilk tercihi değil ama ona yakın.' : '. Motorun ilk tercihi değil ama aynı derecede iyi.';
        else txt += '.';
        const evW = evalAt(i);
        if (evW !== null) txt += ` <span class="muted">Değerlendirme: ${fmtScore(evW)}</span>`;
        if (isWeak(x) && x.pv && x.pv.length > 1) txt += `<div class="line">En iyi devam: ${x.pv.map(esc).join(' ')}</div>`;
        cm.innerHTML = txt;
      }
    }
    renderMoveList($('#rev-moves'), R.sans, i, R.ana, R.firstSide, (k) => { R.i = k; renderReview(); });
    $('#r-first').disabled = $('#r-prev').disabled = i === 0;
    $('#r-next').disabled = $('#r-last').disabled = i === n;
  }

  function drawGraph() {
    const svg = $('#rev-graph'), n = R.moves.length;
    if (!n) { svg.innerHTML = ''; return; }
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const e = evalAt(i);
      if (e === null) break;
      pts.push([i / n * 300, 40 - (winp(e) - 50) / 50 * 37]);
    }
    let h = '<line x1="0" y1="40" x2="300" y2="40" stroke="#666" stroke-width=".6" />';
    if (pts.length > 1) {
      h += `<path d="M0 80 L${pts.map((p) => p.join(' ')).join(' L')} L${pts[pts.length - 1][0]} 80Z" fill="#efe9dd" opacity=".92"/>`;
    }
    R.ana.forEach((x, k) => {
      if (!x || (x.c !== 'mist' && x.c !== 'blund' && x.c !== 'great')) return;
      const p = pts[k + 1];
      if (!p) return;
      const col = x.c === 'blund' ? '#e0614f' : x.c === 'mist' ? '#d8792f' : '#3fa7a0';
      h += `<circle cx="${p[0]}" cy="${p[1]}" r="2.6" fill="${col}" stroke="#222" stroke-width=".6"/>`;
    });
    const cx = R.i / n * 300;
    h += `<line x1="${cx}" y1="0" x2="${cx}" y2="80" stroke="#c9a253" stroke-width="1.2"/>`;
    svg.innerHTML = h;
  }
  $('#rev-graph').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    R.i = Math.max(0, Math.min(R.moves.length, Math.round((e.clientX - r.left) / r.width * R.moves.length)));
    renderReview();
  });
  const revGo = (i) => { R.i = Math.max(0, Math.min(R.moves.length, i)); renderReview(); };
  $('#r-first').onclick = () => revGo(0);
  $('#r-prev').onclick = () => revGo(R.i - 1);
  $('#r-next').onclick = () => revGo(R.i + 1);
  $('#r-last').onclick = () => revGo(R.moves.length);
  $('#r-flip').onclick = () => { revBoard.setFlipped(!revBoard.flipped); renderReview(); };
  $('#rev-back').onclick = () => show('games');
  $('#r-mistakes').onclick = () => {
    const mine = (k) => R.rec.mode !== 'bot' || R.pos[k].side === R.rec.human;
    const n = R.moves.length;
    for (let d = 1; d <= n; d++) {
      const k = (R.i - 1 + d) % n;
      const x = R.ana[k];
      if (x && mine(k) && (x.c === 'mist' || x.c === 'blund')) { revGo(k + 1); return; }
    }
    toast(R.ana.every((x) => x) ? 'Bu oyunda hatan yok.' : 'İnceleme bitince tekrar dene.');
  };
  $('#r-retry').onclick = () => {
    // hatadan önceki konumdan bota karşı devam et
    const i = R.i > 0 && R.ana[R.i - 1] && !R.ana[R.i - 1].isBest ? R.i - 1 : R.i;
    const p = R.pos[i];
    const start = { b: Int8Array.from(p.b), side: p.side };
    if (newGame(start).result) { toast('Bu konumda oyun bitmiş.'); return; }
    startGame({ mode: 'bot', level: R.rec.level || settings.level, human: p.side, coach: settings.coach, evalbar: settings.evalbar, start });
  };

  /* ---------------- günlük turnuva ----------------
     8 kişilik eleme: çeyrek final, yarı final, final. Eşleşmeler o günün tarihinden
     üretilir; herkes aynı gün aynı tabloyu görür. Rakipler tur tur güçlenir.
     Berabere biten maç renkler değişerek tekrarlanır. */
  const ROUNDS = ['Çeyrek final', 'Yarı final', 'Final'];
  const dayStr = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function mulberry(seed) {
    return () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function makeTour(date, practice) {
    const rnd = mulberry(hashStr('rokdama:' + date + (practice ? ':' + Date.now() : '')));
    const pick = (arr) => arr.splice(Math.floor(rnd() * arr.length), 1)[0];
    const sunday = new Date(date + 'T12:00:00').getDay() === 0;
    // 15 seviyelik ölçek: çeyrek final 4–6, yarı final 7–9, final 10–13; Pazar finali Damka (15)
    const qf = pick([4, 5, 6]);
    const sf = pick([7, 8, 9]);
    const fin = sunday && !practice ? 15 : pick([10, 11, 12, 13]);
    const rest = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].filter((x) => x !== qf && x !== sf && x !== fin);
    const o = [];
    while (rest.length) o.push(pick(rest));
    const c0 = rnd() < 0.5 ? 1 : -1;
    // slotlar: 0 = sen; [0,1] [2,3] | [4,5] [6,7]
    return {
      date, practice, slots: [0, qf, sf, o[0], fin, o[1], o[2], o[3]],
      colors: [c0, -c0, c0], res: [], draws: 0, upset: rnd(), sunday: sunday && !practice,
    };
  }
  // Rakipler arası maçların sonucu (tarihten sabit): güçlü olan genelde kazanır
  const simWin = (a, b, u) => {
    const hi = Math.max(a, b), lo = Math.min(a, b);
    return u < 0.22 ? lo : hi;
  };
  function tourBracket(t) {
    const P = t.slots, r = t.res;
    const out = r.includes('L');
    const userAt = (k) => (r[k] === 'W' ? 0 : r[k] === 'L' ? 'opp' : null);
    // çeyrek final
    const q = [[P[0], P[1]], [P[2], P[3]], [P[4], P[5]], [P[6], P[7]]];
    const qShow = r.length > 0 || out;
    const qw = [
      userAt(0) === 'opp' ? P[1] : userAt(0),
      qShow ? P[2] : null, qShow ? P[4] : null, qShow ? simWin(P[6], P[7], t.upset) : null,
    ];
    // yarı final
    const s = [[qw[0], qw[1]], [qw[2], qw[3]]];
    const sShow = r.length > 1 || out;
    let s0 = null;
    if (qw[0] === 0) s0 = userAt(1) === 'opp' ? P[2] : userAt(1);
    else if (qw[0] !== null && sShow) s0 = P[2];
    const sw = [s0, sShow && qw[3] !== null ? P[4] : null];
    // final
    const f = [sw[0], sw[1]];
    let champ = null;
    if (sw[0] === 0) champ = userAt(2) === 'opp' ? P[4] : userAt(2);
    else if (sw[0] !== null && out) champ = P[4];
    return { rounds: [q, s, [f]], winners: [qw, sw, [champ]], champ };
  }
  function tourState() {
    const today = dayStr();
    let t = store.get('tour', null);
    if (!t || (t.date !== today && !t.practice) || (t.practice && t.date !== today)) {
      t = makeTour(today, false);
      const st = tourStats();
      if (st.lastDate === today) t.officialDone = true; // bugünkü resmi turnuva zaten bitmiş
      store.set('tour', t);
    }
    return t;
  }
  const tourStats = () => Object.assign({ played: 0, won: 0, second: 0, streak: 0, best: 0, lastDate: null }, store.get('tourStats', {}));
  const tourOver = (t) => t.res.includes('L') || t.res.length === 3;

  function finishTour(t) {
    if (t.practice || t.officialDone) return;
    const st = tourStats();
    const today = dayStr();
    if (st.lastDate === today) return;
    const y = new Date(); y.setDate(y.getDate() - 1);
    st.streak = st.lastDate === dayStr(y) ? st.streak + 1 : 1;
    st.best = Math.max(st.best, st.streak);
    st.lastDate = today;
    st.played++;
    if (t.res.length === 3 && t.res[2] === 'W') st.won++;
    else if (t.res.length === 3) st.second++;
    store.set('tourStats', st);
  }

  function playerChip(p, win, lose) {
    if (p === null || p === undefined) return '<div class="pl tbd"><span>·</span></div>';
    if (p === 0) return `<div class="pl me${win ? ' win' : ''}${lose ? ' lose' : ''}"><span>Sen</span></div>`;
    const b = BOTS[p - 1];
    return `<div class="pl${win ? ' win' : ''}${lose ? ' lose' : ''}"><span>${esc(b.name)}</span><em>${botElo(p)}</em></div>`;
  }

  function renderTour() {
    const t = tourState();
    const st = tourStats();
    const br = tourBracket(t);
    const d = new Date(t.date + 'T12:00:00');
    $('#tour-date').textContent = d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
    $('#tour-kind').textContent = t.practice ? 'Antrenman · sayılmaz' : (t.sunday ? 'Pazar · finalde Damka var' : '');
    $('#tour-stats').innerHTML = st.played
      ? `<b>${st.won}</b> şampiyonluk, <b>${st.second}</b> ikincilik, ${st.played} turnuvada.${st.streak > 1 ? ` ${st.streak} gündür oynuyorsun.` : ''}`
      : 'Henüz turnuva oynamadın.';
    // tablo
    let h = '';
    br.rounds.forEach((matches, ri) => {
      h += `<div class="round"><h4>${ROUNDS[ri]}</h4><div class="round-body">`;
      matches.forEach((m, mi) => {
        const w = br.winners[ri][mi];
        const decided = w !== null && w !== undefined;
        const mine = m[0] === 0 || m[1] === 0;
        const live = mine && !decided && !tourOver(t) && t.res.length === ri;
        h += `<div class="match${mine ? ' mine' : ''}${live ? ' live' : ''}">${playerChip(m[0], decided && w === m[0], decided && w !== m[0])}${playerChip(m[1], decided && w === m[1], decided && w !== m[1])}</div>`;
      });
      h += '</div></div>';
    });
    h += `<div class="round champ"><h4>Şampiyon</h4><div class="round-body"><div class="match trophy">${playerChip(br.champ, br.champ !== null, false)}</div></div></div>`;
    $('#tour-bracket').innerHTML = h;
    // sıradaki adım
    const act = $('#tour-action');
    const won = t.res.length === 3 && t.res[2] === 'W';
    const lostAt = t.res.indexOf('L');
    const again = '<button class="btn ghost" id="tour-practice">Antrenman turnuvası</button>';
    if (won) {
      act.innerHTML = `<p><b>Şampiyonsun.</b>${t.practice ? '' : ' Yarın yeni tablo.'}</p>${again}`;
    } else if (lostAt >= 0) {
      const opp = botName([t.slots[1], t.slots[2], t.slots[4]][lostAt]);
      act.innerHTML = `<p><b>${ROUNDS[lostAt]}de elendin.</b> ${esc(opp)} geçti.${t.practice ? '' : ' Yarın yeni tablo.'}</p>${again}`;
    } else if (t.officialDone && !t.practice) {
      act.innerHTML = `<p><b>Bugünkünü oynadın.</b> Yarın yeni tablo.</p>${again}`;
    } else {
      const k = t.res.length;
      const lv = [t.slots[1], t.slots[2], t.slots[4]][k];
      const col = t.colors[k] > 0 ? 'beyazla' : 'siyahla';
      act.innerHTML = `<p><b>${ROUNDS[k]}: ${esc(botName(lv))}</b> <span class="muted">· ${botElo(lv)} Elo · ${col}${t.draws ? ' · berabere maç tekrarı' : ''}</span></p>
        <button class="btn primary" id="tour-play">${k === 0 ? 'Turnuvaya başla' : ROUNDS[k] + 'i oyna'}</button>`;
      $('#tour-play').onclick = () => {
        const cur = store.get('current', null);
        if (cur && cur.tour && cur.tour.date === t.date && cur.tour.round === k) { resumeGame(cur); return; }
        startGame({ mode: 'bot', level: lv, human: t.colors[k], coach: false, evalbar: false, tour: { date: t.date, round: k, practice: !!t.practice } });
      };
    }
    const pr = $('#tour-practice');
    if (pr) pr.onclick = () => { const n = makeTour(dayStr(), true); store.set('tour', n); renderTour(); };
  }

  function tourGameOver(rec) {
    const t = store.get('tour', null);
    const tg = G.tour;
    const res = rec.winner;
    let title, text;
    if (!t || t.date !== tg.date || t.res.length !== tg.round || !!t.practice !== !!tg.practice) {
      title = res === 0 ? 'Berabere' : res === G.human ? 'Kazandın!' : 'Kaybettin';
      text = 'Bu maç artık geçerli bir turnuvaya ait değil.';
    } else if (res === 0) {
      t.colors[tg.round] = -t.colors[tg.round];
      t.draws++;
      title = 'Berabere';
      text = `Maç tekrarlanacak. Bu sefer ${t.colors[tg.round] > 0 ? 'beyazla' : 'siyahla'} oynayacaksın.`;
    } else if (res === G.human) {
      t.res.push('W');
      title = tg.round === 2 ? 'Şampiyonsun!' : `${ROUNDS[tg.round]}i kazandın!`;
      text = tg.round === 2 ? 'Üç maçı da kazandın.' : `Sırada ${ROUNDS[tg.round + 1].toLowerCase()} var.`;
    } else {
      t.res.push('L');
      title = 'Elendin';
      text = `${botName(G.level)} ${ROUNDS[tg.round].toLowerCase()}de seni geçti.`;
    }
    if (t) {
      if (tourOver(t)) finishTour(t);
      store.set('tour', t);
    }
    modal(`<h2>${title}</h2><p class="muted">${REASONS[rec.reason] || ''} ${text}</p>${ratingLine(rec)}
      <div class="row-gap"><button class="btn primary" data-a="tour">Turnuvaya dön</button><button class="btn" data-a="review">Oyunu incele</button></div>`,
    (c, close) => {
      $('[data-a=tour]', c).onclick = () => { close(); show('tour'); };
      $('[data-a=review]', c).onclick = () => { close(); if (rec.sans.length) openReview(rec); };
    });
  }

  /* ---------------- bulmacalar ----------------
     puzzles.json: { id, b (64 harf), s (sıra), sol (çözüm, sırayla çözen/rakip), r (zorluk puanı), g, th }
     Hatalarım: incelenen oyunlarda kaçırılan kombinasyonlar, 1-3-7-14-30 gün arayla tekrar. */
  let PUZ = null;
  async function loadPuzzles() {
    if (PUZ) return PUZ;
    try { PUZ = await (await fetch('puzzles.json')).json(); } catch { PUZ = []; }
    return PUZ;
  }
  const PCH = { '.': 0, w: 1, W: 2, b: -1, B: -2 };
  const decodeB = (s) => { const b = new Int8Array(64); for (let i = 0; i < 64; i++) b[i] = PCH[s[i]]; return b; };
  const pzLevel = (r) => (r < 1000 ? 'kolay' : r < 1400 ? 'orta' : 'zor');
  const LEVEL_TR = { kolay: 'Kolay', orta: 'Orta', zor: 'Zor' };
  const pzStats = () => Object.assign({ rating: 800, solved: 0, tried: 0, streak: 0, best: 0, seen: {} }, store.get('pzStats', {}));
  const MIST_DAYS = [1, 3, 7, 14, 30];
  const DAY = 86400000;
  const mistakes = () => store.get('pzMist', []);
  const dueMistakes = () => mistakes().filter((m) => m.due <= Date.now() && m.iv < MIST_DAYS.length).sort((a, b) => a.due - b.due);
  let pzDiff = 'karisik';

  function updatePzBadge() {
    const n = dueMistakes().length;
    $('#pz-due-badge').textContent = n || '';
  }

  async function renderPuzzles() {
    const list = await loadPuzzles();
    const st = pzStats();
    $('#pz-count').textContent = list.length.toLocaleString('tr-TR');
    $('#pz-stats').innerHTML = st.tried
      ? `Puanın <b>${st.rating}</b>. ${st.solved} / ${st.tried} çözdün${st.streak > 1 ? `, ${st.streak} seri` : ''}.`
      : `Puanın <b>${st.rating}</b>.`;
    $$('#pz-diff button').forEach((b) => b.classList.toggle('on', b.dataset.v === pzDiff));
    const cnt = { kolay: 0, orta: 0, zor: 0 };
    for (const p of list) cnt[pzLevel(p.r)]++;
    $('#pz-diff-counts').textContent = pzDiff === 'karisik' ? '' : `${cnt[pzDiff]} bulmaca`;
    // günün bulmacası
    const dp = dailyPuzzle(list);
    const dd = store.get('pzDaily', {});
    const doneToday = dd.date === dayStr();
    $('#pz-daily-card').innerHTML = dp ? `<div class="pz-row-main"><h3>Günün bulmacası</h3>
      <span class="muted">${LEVEL_TR[pzLevel(dp.r)]}, ${Math.ceil(dp.sol.length / 2)} hamle${doneToday ? (dd.ok ? ' · çözdün' : ' · yardımla çözdün') : ''}</span></div>
      <button class="btn${doneToday ? ' ghost' : ''}" id="pz-daily-go">${doneToday ? 'Tekrar bak' : 'Çöz'}</button>` : '';
    if (dp) $('#pz-daily-go').onclick = () => startPuzzle(fromList(dp), 'daily');
    // hatalarım
    const all = mistakes(), due = dueMistakes();
    const next = all.filter((m) => m.iv < MIST_DAYS.length && m.due > Date.now()).sort((a, b) => a.due - b.due)[0];
    let mistInfo;
    if (!all.length) mistInfo = 'İncelediğin oyunlardaki hataların buraya düşer.';
    else if (due.length) mistInfo = `${due.length} hata tekrar bekliyor`;
    else mistInfo = next ? `Sıradaki tekrar ${new Date(next.due).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}` : 'Hepsini öğrendin.';
    $('#pz-mist-card').innerHTML = `<div class="pz-row-main"><h3>Hatalarım</h3><span class="muted">${mistInfo}</span></div>
      <button class="btn${due.length ? '' : ' ghost'}" id="pz-mist-go" ${due.length ? '' : 'disabled'}>Tekrar et</button>`;
    $('#pz-mist-go').onclick = () => { const d = dueMistakes(); if (d.length) startPuzzle(fromMistake(d[0]), 'mistake'); };
    updatePzBadge();
  }
  $$('#pz-diff button').forEach((b) => b.addEventListener('click', () => { pzDiff = b.dataset.v; renderPuzzles(); }));
  $('#pz-start').addEventListener('click', async () => {
    const p = nextPuzzle(await loadPuzzles(), pzDiff);
    if (p) startPuzzle(fromList(p), 'rated'); else toast('Bu zorlukta bulmaca yok.');
  });

  function dailyPuzzle(list) {
    const pool = list.filter((p) => p.r >= 900);
    if (!pool.length) return list[0] || null;
    return pool[hashStr('gunun:' + dayStr()) % pool.length];
  }
  function nextPuzzle(list, diff) {
    const st = pzStats();
    const inDiff = list.filter((p) => diff === 'karisik' || pzLevel(p.r) === diff);
    let pool = inDiff.filter((p) => !(p.id in st.seen));
    if (!pool.length) pool = inDiff;
    if (diff === 'karisik') pool = pool.slice().sort((a, b) => Math.abs(a.r - st.rating) - Math.abs(b.r - st.rating)).slice(0, 25);
    return pool[Math.floor(Math.random() * pool.length)] || null;
  }
  const fromList = (p) => ({ id: p.id, b: decodeB(p.b), s: p.s, sol: p.sol, r: p.r, g: p.g, th: p.th || [] });
  const fromMistake = (m) => ({ id: m.id, b: Int8Array.from(m.b), s: m.s, sol: [m.best], ok: m.ok, r: 0, played: m.played, pv: m.pv, mist: m });

  /* --- çözme ekranı --- */
  const pzBoard = new BoardView($('#pz-board'));
  const PZ = { token: 0 };

  function startPuzzle(pz, mode) {
    PZ.token++;
    Object.assign(PZ, { pz, mode, game: newGame({ b: pz.b, side: pz.s }), step: 0, failed: false, done: false, sel: null, busy: false, hint: null, startCounts: D.countPieces(pz.b) });
    pzBoard.setFlipped(pz.s < 0);
    pzBoard.setPosition(PZ.game.b);
    const lvl = pz.r ? LEVEL_TR[pzLevel(pz.r)] : '';
    $('#pz-title').textContent = mode === 'mistake' ? 'Hatalarım' : mode === 'daily' ? 'Günün bulmacası'
      : mode === 'train' ? `Antrenman · ${TR.label}${TR.left > 1 ? ` · ${TR.left} kaldı` : ''}` : `Bulmaca #${pz.id} · ${lvl}`;
    $('#pz-rating').textContent = mode === 'rated' || mode === 'train' ? `puanın ${pzStats().rating}` : '';
    const who = pz.s > 0 ? 'Beyaz' : 'Siyah';
    const n = Math.ceil(pz.sol.length / 2);
    let sub;
    if (mode === 'mistake') sub = `Oyunda burada <span class="mono">${esc(pz.played || '?')}</span> oynamıştın. Daha iyisini bul.`;
    else if (pz.th.includes('bitirici')) sub = `${n} hamlede oyunu bitir.`;
    else sub = n === 1 ? 'Tek hamlede kazancı bul.' : `${n} hamlelik kombinasyonu bul.`;
    const TAG = { fedakarlik: 'Taş verip alma', dama: 'Dama çıkma', bitirici: 'Oyunu bitirme' };
    const tags = (pz.th || []).filter((t) => TAG[t]).map((t) => `<i>${TAG[t]}</i>`).join('');
    $('#pz-prompt').innerHTML = `<b class="turn"><span class="chip-disc ${pieceClass(pz.s)}"></span>${who} oynar</b><span>${sub}</span>${tags ? `<div class="tags">${tags}</div>` : ''}`;
    $('#pz-feedback').hidden = true;
    show('puzzle');
    pzRender();
  }

  const pzCanMove = () => PZ.game && !PZ.done && !PZ.busy && PZ.game.side === PZ.pz.s;
  const pzCands = () => (PZ.sel ? PZ.game.legal.filter((m) => pathStarts(m.path, PZ.sel)) : []);

  function pzRender(extra) {
    const g = PZ.game;
    const marks = Object.assign({}, extra || {});
    const last = g.history[g.history.length - 1];
    if (last && !marks.bad) { marks.last = new Set([last.move.from, last.move.to]); marks.lastpath = new Set(last.move.path.slice(1, -1)); }
    if (pzCanMove()) {
      if (PZ.sel) {
        const c = pzCands();
        marks.sel = new Set(PZ.sel);
        if (settings.hints) {
          marks.step = new Set(c.map((m) => m.path[PZ.sel.length]).filter((s) => s !== undefined));
          marks.dest = new Set(c.map((m) => m.to));
          for (const s of marks.step) marks.dest.delete(s);
        }
      } else if (g.legal.length && g.legal[0].caps.length) marks.can = new Set(g.legal.map((m) => m.from));
      if (PZ.hint !== null && PZ.hint !== undefined && !PZ.sel) marks.can = new Set([PZ.hint]);
    }
    pzBoard.setMarks(marks);
    const bottom = pzBoard.flipped ? -1 : 1;
    for (const [id, side] of [['#pz-bottom', bottom], ['#pz-top', -bottom]]) {
      const [active, html] = playerRowHTML(side, g, PZ.startCounts, side === PZ.pz.s ? 'Sen' : 'Rakip', '');
      const el = $(id); el.innerHTML = html; el.classList.toggle('active', active && !PZ.done);
    }
    renderMoveList($('#pz-moves'), g.history.map((h) => h.san), g.history.length, null, PZ.pz.s);
    $('#pz-hint').disabled = !pzCanMove();
    $('#pz-show').disabled = PZ.done || PZ.busy;
    $('#pz-retry').disabled = PZ.busy || !g.history.length;
  }

  function pzFeedback(kind, html) {
    const f = $('#pz-feedback');
    f.className = 'pz-feedback ' + kind; f.innerHTML = html; f.hidden = false;
  }

  pzBoard.onPress = (s) => {
    if ($('#pane-puzzle').hidden || !pzCanMove()) return false;
    if (PZ.sel && pzCands().some((m) => m.path[PZ.sel.length] === s || m.to === s)) { pzTarget(s); return false; }
    if (PZ.game.legal.some((m) => m.from === s)) { PZ.sel = [s]; pzRender(); return true; }
    if (PZ.game.b[s] * PZ.game.side > 0 && PZ.game.legal[0] && PZ.game.legal[0].caps.length) toast('Yeme zorunlu: yanıp sönen taşlardan biriyle oyna.');
    PZ.sel = null; pzRender(); return false;
  };
  pzBoard.targetsFor = (from) => (PZ.sel && PZ.sel[0] === from ? dragTargets(PZ.sel, pzCands()) : []);
  pzBoard.onDrop = (from, s) => {
    if (!pzCanMove() || !PZ.sel || PZ.sel[0] !== from || from === s) return false;
    return pzTarget(s, true);
  };
  function pzTarget(s, dragged) {
    const c = pzCands(), k = PZ.sel.length;
    if (c.some((m) => m.path[k] === s)) {
      PZ.sel = PZ.sel.concat([s]);
      const c2 = pzCands();
      if (c2.length === 1 && c2[0].path.length === PZ.sel.length) return pzTry(c2[0], dragged);
      pzRender(); return false;
    }
    const at = c.filter((m) => m.to === s);
    if (at.length === 1) return pzTry(at[0], dragged);
    if (at.length > 1) {
      let pre = at[0].path.slice();
      for (const m of at) { let i = 0; while (i < pre.length && m.path[i] === pre[i]) i++; pre = pre.slice(0, i); }
      PZ.sel = pre; toast('Bu kareye birden çok yoldan gidiliyor; yolu kare kare seç.'); pzRender();
    }
    return false;
  }

  function pzTry(m, dragged) {
    const n = D.notation(m);
    const ok = PZ.mode === 'mistake' ? PZ.pz.ok.includes(n) : n === PZ.pz.sol[PZ.step];
    PZ.sel = null;
    if (!ok) {
      sound('end');
      if (!PZ.failed) { PZ.failed = true; pzResult(false); }
      pzFeedback('bad', 'Bu değil.<small>Tekrar dene, ipucu al ya da çözüme bak.</small>' + (PZ.deltaHTML || ''));
      pzBoard.setPosition(PZ.game.b);
      pzRender({ bad: new Set([m.to]) });
      setTimeout(() => { if (!PZ.busy) pzRender(); }, 700);
      return false;
    }
    pzAdvance(m, dragged);
    return true;
  }

  async function pzAdvance(m, dragged) {
    const tok = PZ.token;
    PZ.busy = true; PZ.hint = null;
    PZ.game.play(m); PZ.step++;
    if (dragged) await pzBoard.glide(m, PZ.game.b);
    else await pzBoard.animate(m, PZ.game.b);
    if (tok !== PZ.token) return;
    if (PZ.mode === 'mistake' || PZ.step >= PZ.pz.sol.length) { pzSolved(); return; }
    pzFeedback('good', 'Doğru! Devam et.');
    pzRender();
    await sleep(380);
    if (tok !== PZ.token) return;
    const reply = PZ.game.legal.find((x) => D.notation(x) === PZ.pz.sol[PZ.step]);
    if (!reply) { pzSolved(); return; }
    PZ.game.play(reply); PZ.step++;
    await pzBoard.animate(reply, PZ.game.b);
    if (tok !== PZ.token) return;
    PZ.busy = false;
    if (PZ.step >= PZ.pz.sol.length) { pzSolved(); return; }
    pzRender();
  }

  function pzSolved() {
    PZ.done = true; PZ.busy = false;
    if (!PZ.failed) pzResult(true);
    let text;
    if (PZ.mode === 'mistake') {
      const best = PZ.pz.sol[0];
      const mine = PZ.game.history[PZ.game.history.length - 1].san;
      text = (mine === best ? 'Doğru! En iyi hamleyi buldun.' : `İyi hamle! Motorun ilk tercihi ${esc(best)} idi.`) +
        (PZ.pz.pv && PZ.pz.pv.length > 1 ? `<small>En iyi devam: ${PZ.pz.pv.map(esc).join(' ')}</small>` : '');
    } else text = PZ.failed ? 'Çözüldü.<small>Bir dahakine ilk denemede.</small>' : 'Çözdün!';
    pzFeedback(PZ.failed ? 'info' : 'good', text + (PZ.deltaHTML || ''));
    sound('end');
    pzRender();
  }

  // İlk denemenin sonucu: puan, seri, günün bulmacası ve hatalarım tekrarı
  function pzResult(win) {
    PZ.deltaHTML = '';
    const pz = PZ.pz;
    if (PZ.mode === 'train') trainPuzzleDone();
    if (PZ.mode === 'rated' || PZ.mode === 'train') {
      const st = pzStats();
      const exp = 1 / (1 + Math.pow(10, (pz.r - st.rating) / 400));
      const K = st.tried < 20 ? 48 : 28;
      const delta = Math.round(K * ((win ? 1 : 0) - exp));
      st.rating = Math.max(100, st.rating + delta);
      st.tried++;
      if (win) { st.solved++; st.streak++; st.best = Math.max(st.best, st.streak); } else st.streak = 0;
      st.seen[pz.id] = win ? 1 : 0;
      store.set('pzStats', st);
      PZ.deltaHTML = ` <span class="delta ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '+' : '−'}${Math.abs(delta)}</span>`;
      $('#pz-rating').textContent = `puanın ${st.rating}`;
    } else if (PZ.mode === 'daily') {
      const dd = store.get('pzDaily', {});
      if (dd.date !== dayStr()) store.set('pzDaily', { date: dayStr(), ok: win });
    } else if (PZ.mode === 'mistake') {
      const all = mistakes();
      const it = all.find((x) => x.id === pz.id);
      if (it) {
        // doğru: 1, 3, 7, 14, 30 gün sonra; beş kez doğru çözülen hata emekliye ayrılır. Yanlış: yarın yine.
        it.iv = win ? it.iv + 1 : 0;
        const days = win ? MIST_DAYS[Math.min(it.iv - 1, MIST_DAYS.length - 1)] : 1;
        it.due = Date.now() + days * DAY - 3600000;
        store.set('pzMist', all);
      }
      updatePzBadge();
    }
  }

  $('#pz-hint').onclick = () => {
    if (!pzCanMove()) return;
    if (!PZ.failed) { PZ.failed = true; pzResult(false); }
    const n = PZ.pz.sol[PZ.step];
    const m = PZ.game.legal.find((x) => D.notation(x) === n);
    PZ.hint = m ? m.from : null; PZ.sel = null;
    pzFeedback('info', 'Yanıp sönen taşla oyna.' + (PZ.deltaHTML || ''));
    pzRender();
  };
  $('#pz-show').onclick = async () => {
    if (PZ.done || PZ.busy) return;
    if (!PZ.failed) { PZ.failed = true; pzResult(false); }
    const tok = PZ.token;
    PZ.busy = true; PZ.sel = null; PZ.hint = null;
    pzFeedback('info', 'Çözüm oynanıyor…' + (PZ.deltaHTML || ''));
    while (PZ.step < PZ.pz.sol.length) {
      const m = PZ.game.legal.find((x) => D.notation(x) === PZ.pz.sol[PZ.step]);
      if (!m) break;
      PZ.game.play(m); PZ.step++;
      await PZ_animate(m);
      if (tok !== PZ.token) return;
      await sleep(350);
    }
    PZ.done = true; PZ.busy = false;
    pzFeedback('info', 'Çözüm buydu.' + (PZ.deltaHTML || ''));
    pzRender();
  };
  const PZ_animate = (m) => pzBoard.animate(m, PZ.game.b);
  $('#pz-retry').onclick = () => {
    PZ.token++;
    const keep = { failed: PZ.failed, deltaHTML: PZ.deltaHTML };
    Object.assign(PZ, { game: newGame({ b: PZ.pz.b, side: PZ.pz.s }), step: 0, done: false, sel: null, busy: false, hint: null }, keep);
    pzBoard.setPosition(PZ.game.b);
    $('#pz-feedback').hidden = true;
    pzRender();
  };
  $('#pz-flip').onclick = () => { pzBoard.setFlipped(!pzBoard.flipped); pzRender(); };
  $('#pz-back').onclick = () => { PZ.token++; show(PZ.mode === 'train' ? 'train' : 'puzzles'); };
  $('#pz-next').onclick = async () => {
    if (PZ.mode === 'mistake') {
      const d = dueMistakes().filter((m) => m.id !== PZ.pz.id);
      if (d.length) startPuzzle(fromMistake(d[0]), 'mistake');
      else { toast('Bekleyen hata kalmadı.'); show('puzzles'); }
      return;
    }
    if (PZ.mode === 'daily') { show('puzzles'); return; }
    if (PZ.mode === 'train') {
      TR.left--;
      if (TR.left > 0) nextTrain();
      else { toast('Alıştırma bitti.'); show('train'); }
      return;
    }
    const p = nextPuzzle(await loadPuzzles(), pzDiff);
    if (p) startPuzzle(fromList(p), 'rated');
  };

  // İnceleme bitince oyuncunun kaçırdığı hamleleri "Hatalarım"a ekle
  function collectMistakes(rec) {
    if (rec.mode !== 'bot') return;
    const all = mistakes();
    let added = 0;
    R.ana.forEach((x, k) => {
      if (!x || !x.ok || R.pos[k].side !== rec.human) return;
      if (x.c !== 'mist' && x.c !== 'blund') return;
      if (x.ok.length > 3) return; // doğru hamle çoksa bulmaca olmaz, sadece hatadan kaçınmak olur
      const id = rec.id + '-' + k;
      if (all.some((m) => m.id === id)) return;
      all.push({ id, b: Array.from(R.pos[k].b), s: R.pos[k].side, ok: x.ok, best: x.bn, pv: x.pv, played: R.sans[k], due: Date.now(), iv: 0 });
      added++;
    });
    if (added) { store.set('pzMist', all.slice(-300)); updatePzBadge(); toast(`${added} hatan "Hatalarım"a eklendi.`); }
  }

  /* ---------------- antrenman ----------------
     Zayıf noktalar: incelenen bot oyunlarındaki hataların türü (KIND_TR).
     Günlük plan: en zayıf türden 8 bulmaca, Hatalarım tekrarı, senden biraz güçlü bota karşı
     koç açık bir maç, o maçın incelemesi. Dersler: kısa anlatım + o konudan bulmacalar. */
  const pieceCountStr = (s) => { let n = 0; for (const ch of s) if (ch !== '.') n++; return n; };
  const hasOppKing = (p) => p.b.includes(p.s > 0 ? 'B' : 'W');
  const KIND_FILTER = {
    tuzak: (p) => (p.th || []).includes('fedakarlik'),
    firsat: (p) => (p.th || []).includes('fedakarlik') && p.sol.length >= 3,
    dama: (p) => (p.th || []).includes('dama') || hasOppKing(p),
    oyunsonu: (p) => pieceCountStr(p.b) <= 10,
    diger: () => true,
  };
  const LESSONS = [
    {
      id: 'zorunlu', title: 'Zorunlu yemeyi kullanmak',
      text: [
        'Türk damasında yeme zorunludur ve en çok taş alan yol oynanır. Bu kural, rakibinin hamlesini senin belirlemene izin verir: bir taşını onun önüne koyduğunda onu almak zorundadır ve alan taş, senin seçtiğin kareye gider.',
        'İyi oyuncular rakibin taşını böylece kendi yeme hattına çeker. Vereceğin taş karşılığında rakibin taşı kötü bir kareye düşüyorsa, bu çoğu zaman bir taştan daha değerlidir.',
      ],
      tip: 'Her hamleden önce sor: rakibim şimdi neyi yemek zorunda kalacak ve o taş nereye gidecek?',
      filter: (p) => (p.th || []).includes('fedakarlik') && p.sol.length <= 3,
    },
    {
      id: 'kombinasyon', title: 'Taş verip toplu alma',
      text: [
        'Bir ya da iki taş verip karşılığında daha çok taş almak damanın en güçlü silahıdır. Kalıp çoğunlukla şöyledir: rakibi zorunlu yemeyle sıraya dizersin, taşlarının arasında boşluklar açılır, sonra tek bir taşın bu boşluklardan atlayarak çoklu yeme yapar.',
        'Aynı silah sana karşı da kullanılır. Kendi taşlarının arasında, rakibin atlayıp inebileceği boş kareler bırakmamaya dikkat et. Muhtar Kemal\'e karşı kaybettiğin maçların ikisi tam olarak böyle kopmuştu.',
      ],
      tip: 'Rakip sana bedava taş veriyorsa önce "bunu alırsam taşım nereye gider, arkasında ne açılır?" diye bak.',
      filter: (p) => (p.th || []).includes('fedakarlik') && p.sol.length >= 5,
    },
    {
      id: 'damayaris', title: 'Dama olma yarışı',
      text: [
        'Son sıraya ulaşan taş dama olur. Türk damasında dama çok güçlüdür: bütün satır ve sütun boyunca uçar, uzaktaki taşı yer.',
        'Önünde ve iki yanında rakip taşı kalmamış bir taş büyük ihtimalle dama olur. Rakibin böyle serbest bir taşı varsa onu durdurmak çoğu zaman bir taştan daha önemlidir; senin serbest taşın varsa hızla ilerlet.',
      ],
      tip: 'Rakibin bir taşı senin 2. sırana geldiyse alarm çal: onu durduracak hamle her şeyden önce gelir.',
      filter: (p) => (p.th || []).includes('dama'),
    },
    {
      id: 'damakarsi', title: 'Uçan damaya karşı dizilim',
      text: [
        'Rakipte dama varsa, taşlarının arkasında boş kare bırakmak tehlikelidir: dama uzaktan gelip o taşın üstünden atlar, sonra dönüp başka bir sırayı da toplar.',
        'Taşlarını yan yana ve arkadan destekli tut. Damanın aynı satırda ya da sütunda arkası boş iki taşına birden ulaşabileceği dizilişlerden kaçın.',
      ],
      tip: 'Rakibin daması varken her hamlede taşlarının arkasındaki boş karelere bak.',
      filter: hasOppKing,
    },
    {
      id: 'oyunsonu', title: 'Oyun sonu',
      text: [
        'Az taş kaldığında her taşın değeri artar. Dama, taşlara karşı çok güçlüdür; tek dama birkaç taşı durdurabilir. İki dama tek damayı iyi oyunla yenebilir; tek damaya tek dama ise berabere biter.',
        'Oyun sonunda acele etme: önce rakibin dama olabilecek taşlarını durdur, sonra kendi taşlarını dama yap.',
      ],
      tip: '32 dama hamlesi boyunca taş alınmazsa oyun berabere biter; öndeysen zamanını iyi kullan.',
      filter: (p) => pieceCountStr(p.b) <= 10,
    },
    {
      id: 'bitirici', title: 'Bitirici hamleler',
      text: [
        'Rakibi hamle yapamaz hale getirmek de kazanmaktır. Taşı azalmış rakibin son taşlarını kilitleyecek ya da zorla aldıracak hamleleri ara.',
        'Bu bulmacalarda amaç taş kazanmak değil, oyunu bitirmek.',
      ],
      tip: 'Rakibin kaç hamlesi kaldığını say; bazen bir taş vermek onu tamamen kilitler.',
      filter: (p) => (p.th || []).includes('bitirici'),
    },
  ];

  const TR = { filter: null, label: '', left: 0, plan: false };
  function trainDay() {
    const st = store.get('trainDay', null);
    return st && st.date === dayStr() ? st : { date: dayStr(), puzzles: 0, game: false, review: false };
  }
  const saveTrainDay = (st) => { store.set('trainDay', st); checkTrainStreak(st); };
  function checkTrainStreak(st) {
    if (st.puzzles < 8 || !st.game || !st.review || dueMistakes().length) return;
    const ts = Object.assign({ streak: 0, best: 0, last: null }, store.get('trainStats', {}));
    if (ts.last === st.date) return;
    const y = new Date(); y.setDate(y.getDate() - 1);
    ts.streak = ts.last === dayStr(y) ? ts.streak + 1 : 1;
    ts.best = Math.max(ts.best, ts.streak);
    ts.last = st.date;
    store.set('trainStats', ts);
    toast('Bugünün antrenmanı tamam!');
  }
  function weaknesses() {
    const cnt = { tuzak: 0, firsat: 0, dama: 0, oyunsonu: 0, diger: 0 };
    let gamesN = 0, unreviewed = 0;
    for (const g of games.slice(0, 20)) {
      if (g.mode !== 'bot') continue;
      if (!g.review) { unreviewed++; continue; }
      gamesN++;
      g.review.forEach((x, k) => {
        // insanın hamleleri: başlangıç beyazsa çift indeksler beyazın
        const side = (g.start ? g.start.side : 1) * (k % 2 === 0 ? 1 : -1);
        if (x && x.kind && side === g.human) cnt[x.kind]++;
      });
    }
    const total = Object.values(cnt).reduce((a, b) => a + b, 0);
    const focus = Object.keys(cnt).filter((k) => k !== 'diger').sort((a, b) => cnt[b] - cnt[a])[0];
    return { cnt, total, gamesN, unreviewed, focus: cnt[focus] > 0 ? focus : 'tuzak' };
  }
  function targetBot() {
    const r = ratingInfo().rating;
    for (let lv = 1; lv <= 12; lv++) if (botElo(lv) > r + 30) return lv;
    return 12;
  }
  function passedBots() {
    // bir botu en az iki kez yendiysen geçilmiş say
    const wins = {};
    for (const g of games) if (g.mode === 'bot' && g.winner === g.human) wins[g.level] = (wins[g.level] || 0) + 1;
    return wins;
  }

  async function renderTrain() {
    await loadPuzzles();
    const info = ratingInfo();
    const w = weaknesses();
    const st = trainDay();
    const ts = Object.assign({ streak: 0, best: 0 }, store.get('trainStats', {}));
    const goal = botElo(12);
    $('#tr-sub').textContent = `Hedef: ${botName(12)} (${goal}). Şu an ${info.rating}.`;
    $('#tr-stats').innerHTML = ts.streak ? `<b>${ts.streak}</b> gündür antrenman yapıyorsun${ts.best > ts.streak ? ` (en iyi ${ts.best})` : ''}.` : 'Planı bitirdiğin her gün serine eklenir.';
    // plan
    const tb = targetBot();
    const due = dueMistakes().length;
    const items = [
      { done: st.puzzles >= 8, text: `${KIND_TR[w.focus]} üzerine 8 bulmaca`, sub: `${Math.min(st.puzzles, 8)} / 8`, btn: 'Başla', act: () => startTrain(KIND_FILTER[w.focus], KIND_TR[w.focus], 8 - Math.min(st.puzzles, 7), true) },
      { done: due === 0, text: 'Hatalarım tekrarı', sub: due ? `${due} hata bekliyor` : 'bekleyen yok', btn: 'Tekrar et', act: () => { const d = dueMistakes(); if (d.length) startPuzzle(fromMistake(d[0]), 'mistake'); } },
      { done: st.game, text: `${botName(tb)} (${botElo(tb)}) ile koç açık bir maç`, sub: 'senden biraz güçlü', btn: 'Oyna', act: () => startGame({ mode: 'bot', level: tb, human: Math.random() < 0.5 ? 1 : -1, coach: true, evalbar: false }) },
      { done: st.review, text: 'Bugünkü maçını incele', sub: 'hataların türlerine ayrılır', btn: 'Oyunlarım', act: () => show('games') },
    ];
    const plan = $('#tr-plan');
    plan.innerHTML = items.map((it, i) => `<li class="${it.done ? 'done' : ''}"><div class="pl-text">${esc(it.text)}<small>${esc(it.sub)}</small></div>${it.done ? '' : `<button class="btn small" data-i="${i}">${it.btn}</button>`}</li>`).join('');
    $$('button[data-i]', plan).forEach((b) => b.onclick = () => items[+b.dataset.i].act());
    // zayıf noktalar
    let wh;
    if (!w.gamesN) {
      wh = `<p class="muted">Henüz incelenmiş maç yok. Bota karşı bir maç oynayıp "Oyunu incele" dediğinde hataların türlerine ayrılır.${w.unreviewed ? ` İncelenmemiş ${w.unreviewed} maçın var.` : ''}</p>`;
    } else {
      const max = Math.max(1, ...Object.values(w.cnt));
      wh = Object.keys(KIND_TR).map((k) => `<div class="weak-row${k === w.focus && w.cnt[k] ? ' top' : ''}"><span>${KIND_TR[k]}</span><div class="weak-bar"><i style="width:${w.cnt[k] / max * 100}%"></i></div><b>${w.cnt[k]}</b></div>`).join('') +
        `<p class="muted small">Son ${w.gamesN} incelenmiş maçtaki ${w.total} hatan.${w.unreviewed ? ` ${w.unreviewed} maç incelenmedi.` : ''}</p>`;
    }
    $('#tr-weak').innerHTML = wh;
    // hedef yolu
    const passed = passedBots();
    const start = Math.max(1, tb - 2);
    let ph = `<div class="goal-bar"><i style="width:${Math.max(2, Math.min(100, (info.rating - 400) / (goal - 400) * 100))}%"></i></div><div class="path">`;
    for (let lv = start; lv <= 12; lv++) {
      const ok = (passed[lv] || 0) >= 2;
      const cls = ok ? 'passed' : lv === tb ? 'target' : '';
      ph += `<div class="path-row ${cls}"><span class="mark">${ok ? '✓' : lv === tb ? '●' : '○'}</span>${esc(botName(lv))}<em>${botElo(lv)}${passed[lv] ? ` · ${passed[lv]} galibiyet` : ''}</em></div>`;
    }
    $('#tr-path').innerHTML = ph + '</div>';
    // dersler
    const lw = $('#tr-lessons');
    lw.innerHTML = LESSONS.map((l, i) => `<button data-l="${i}"><b>${esc(l.title)}</b><span>${PUZ.filter(l.filter).length} bulmaca</span></button>`).join('');
    $$('button[data-l]', lw).forEach((b) => b.onclick = () => openLesson(LESSONS[+b.dataset.l]));
  }

  function openLesson(l) {
    $('#ls-title').textContent = l.title;
    $('#ls-body').innerHTML = l.text.map((t) => `<p>${esc(t)}</p>`).join('') + `<p class="tip">${esc(l.tip)}</p>`;
    const n = PUZ.filter(l.filter).length;
    $('#ls-count').textContent = `Bu konuda ${n} bulmaca var.`;
    $('#ls-example').onclick = () => startTrain(l.filter, l.title, 1, false, true);
    $('#ls-drill').onclick = () => startTrain(l.filter, l.title, 5, false);
    show('lesson');
  }

  // tema bulmacaları: puana yakın, daha önce görülmemiş olanlardan
  function startTrain(filter, label, count, plan, easiest) {
    Object.assign(TR, { filter, label, left: count, plan: !!plan });
    nextTrain(easiest);
  }
  function nextTrain(easiest) {
    const st = pzStats();
    let pool = PUZ.filter(TR.filter);
    if (!pool.length) pool = PUZ.slice();
    const unseen = pool.filter((p) => !(p.id in st.seen));
    if (unseen.length) pool = unseen;
    pool = pool.slice().sort((a, b) => Math.abs(a.r - st.rating) - Math.abs(b.r - st.rating));
    const p = easiest ? pool.slice().sort((a, b) => a.r - b.r)[0] : pool[Math.floor(Math.random() * Math.min(12, pool.length))];
    startPuzzle(fromList(p), 'train');
  }
  function trainPuzzleDone() {
    if (!TR.plan) return;
    const st = trainDay();
    st.puzzles++;
    saveTrainDay(st);
  }
  function trainOnGameEnd(rec) {
    // plandaki maç: puanından en fazla 50 düşük ya da daha güçlü bota karşı puanlı bir maç
    if (!isRated(rec)) return;
    const x = ratingInfo().by[rec.id];
    if (!x || botElo(rec.level) < x.before - 50) return;
    const st = trainDay(); st.game = true; saveTrainDay(st);
  }
  function trainOnReview(rec) {
    if (rec.mode !== 'bot' || !rec.date || dayStr(new Date(rec.date)) !== dayStr()) return;
    const st = trainDay(); if (!st.review) { st.review = true; saveTrainDay(st); }
  }
  $('#ls-back').onclick = () => show('train');

  /* ---------------- oyunlarım ---------------- */
  function renderStats() {
    const info = ratingInfo();
    $('#stat-elo').textContent = info.rating;
    $('#stat-elo').parentElement.title = info.n ? `${info.n} maçtan hesaplandı` : 'Henüz puanlı maç yok, başlangıç puanı';
    $('#stat-games').textContent = games.length;
    $('#games-count').textContent = games.length || '';
  }
  function eloChart(hist) {
    if (hist.length < 2) return '';
    const W = 600, H = 70, lo = Math.min(...hist) - 20, hi = Math.max(...hist) + 20;
    const pts = hist.map((r, i) => `${(i / (hist.length - 1) * W).toFixed(1)},${(H - (r - lo) / (hi - lo) * H).toFixed(1)}`).join(' ');
    return `<svg class="elo-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="var(--hot)" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function renderGames() {
    const info = ratingInfo();
    const st = $('#bot-stats');
    const best = Math.max(...info.hist);
    st.innerHTML = `<div class="elo-head"><p class="stat-line">Elo <b>${info.rating}</b>` +
      (info.n ? ` · ${info.n} puanlı maç · en yüksek ${best}` : ' · başlangıç puanı; bota karşı oynadıkça değişir') + `</p>${eloChart(info.hist)}</div>` +
      BOTS.map((b) => {
        const r = botRecord(b.lv);
        return r.w + r.d + r.l ? `<div class="bot-stat">${esc(b.name)} (${botElo(b.lv)}): <b>${r.w}G ${r.d}B ${r.l}M</b></div>` : '';
      }).join('');
    const list = $('#games-list');
    list.innerHTML = games.map((g) => {
      let cls = 'd', ch = 'B';
      if (g.winner !== 0) {
        const winMine = g.mode === 'bot' ? g.winner === g.human : g.winner > 0;
        cls = winMine ? 'w' : 'l'; ch = g.mode === 'bot' ? (winMine ? 'G' : 'M') : (g.winner > 0 ? 'B' : 'S');
        if (g.mode !== 'bot') cls = 'd';
      }
      const who = g.mode === 'bot'
        ? `${g.tour ? `Turnuva ${ROUNDS[g.tour.round].toLowerCase()} · ` : ''}${esc(botName(g.level))} (${botElo(g.level)}) · ${g.human > 0 ? 'beyazla' : 'siyahla'}`
        : 'İki kişilik';
      const d = new Date(g.date);
      const when = d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) + ' ' + d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
      const acc = g.acc && g.mode === 'bot' && g.acc[g.human] != null ? '%' + Number(g.acc[g.human]).toFixed(1) : '';
      const er = info.by[g.id];
      return `<div class="g-row"><span class="g-res ${cls}">${ch}</span>
        <div class="g-main"><b>${who}</b><div>${when} · ${g.sans.length} hamle · ${esc(REASONS[g.reason] || '')}</div></div>
        <span class="g-acc" title="İsabet / Elo değişimi">${acc}${er ? ' ' + fmtDelta(er.delta) : ''}</span>
        <button class="btn small" data-rev="${g.id}"><svg class="ic"><use href="#i-search"/></svg>İncele</button>
        <button class="icon-btn" data-del="${g.id}" title="Sil"><svg class="ic"><use href="#i-trash"/></svg></button></div>`;
    }).join('');
    $$('[data-rev]', list).forEach((b) => b.onclick = () => openReview(games.find((g) => g.id === +b.dataset.rev)));
    $$('[data-del]', list).forEach((b) => b.onclick = () => {
      if (!b.classList.contains('armed')) { b.classList.add('armed'); b.style.color = 'var(--bad)'; b.title = 'Silmek için tekrar tıkla'; return; }
      games = games.filter((g) => g.id !== +b.dataset.del); saveGames(); renderStats(); renderGames();
    });
  }

  /* ---------------- ayarlar ---------------- */
  function bindSeg(id, key) {
    const seg = $(id);
    const paint = () => $$('button', seg).forEach((b) => b.classList.toggle('on', b.dataset.v === settings[key]));
    $$('button', seg).forEach((b) => b.addEventListener('click', () => { settings[key] = b.dataset.v; saveSettings(); paint(); applyAll(); }));
    paint();
  }
  function bindToggle(id, key) {
    const el = $(id);
    el.checked = !!settings[key];
    el.addEventListener('change', () => { settings[key] = el.checked; saveSettings(); applyAll(); });
  }
  function applyAll() {
    applyTheme();
    gameBoard.applyLook(); revBoard.applyLook(); pzBoard.applyLook();
    if (homeBoard) homeBoard.applyLook();
    if (G.game && !$('#pane-game').hidden) renderGame();
    if (R.rec && !$('#pane-review').hidden) renderReview();
  }
  bindSeg('#set-board', 'board'); bindSeg('#set-pieces', 'pieces'); bindSeg('#set-skin', 'skin'); bindSeg('#set-view', 'view');
  bindToggle('#set-coords', 'coords'); bindToggle('#set-hints', 'hints'); bindToggle('#set-sound', 'sound'); bindToggle('#set-anim', 'anim');
  const wipe = $('#wipe');
  wipe.addEventListener('click', () => {
    if (!wipe.classList.contains('armed')) {
      wipe.classList.add('armed'); wipe.textContent = 'Emin misin? Geri alınamaz';
      setTimeout(() => { wipe.classList.remove('armed'); wipe.textContent = 'Bütün oyunları sil'; }, 3000);
      return;
    }
    games = []; saveGames(); renderStats();
    wipe.classList.remove('armed'); wipe.textContent = 'Bütün oyunları sil';
    toast('Bütün oyunlar silindi.');
  });

  /* ---------------- klavye ---------------- */
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input')) return;
    if (!$('#pane-review').hidden) {
      if (e.key === 'ArrowLeft') { revGo(R.i - 1); e.preventDefault(); }
      else if (e.key === 'ArrowRight') { revGo(R.i + 1); e.preventDefault(); }
      else if (e.key === 'Home') revGo(0);
      else if (e.key === 'End') revGo(R.moves.length);
      else if (e.key === 'f') $('#r-flip').click();
    } else if (!$('#pane-game').hidden) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') { undo(); e.preventDefault(); }
      else if (e.key === 'f') $('#b-flip').click();
      else if (e.key === 'Escape') { G.sel = null; renderGame(); }
    } else if (!$('#pane-puzzle').hidden) {
      if (e.key === 'f') $('#pz-flip').click();
      else if (e.key === 'Escape') { PZ.sel = null; pzRender(); }
      else if (e.key === 'Enter' && PZ.done) $('#pz-next').click();
    }
    if (e.key === 'Escape' && !$('#modal').hidden) { $('#modal').hidden = true; }
  });

  /* ---------------- başlangıç ---------------- */
  applyTheme();
  renderStats();
  updatePzBadge();
  show('play');
  // telefona kurulum ve internetsiz çalışma
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  window.Damka = { G, R, PZ, settings, startGame, openReview, play, endGame, startPuzzle, loadPuzzles }; // hata ayıklama için
})();
