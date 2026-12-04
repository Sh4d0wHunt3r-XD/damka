//! Arama: yinelemeli derinleştirme, PVS, geçiş tablosu, aspirasyon penceresi,
//! geç hamle kısaltması (LMR), öldürücü hamle + geçmiş sıralaması.
//! Yeme zorunlu olduğu için ufuktaki yemeler sonuna kadar aranır.

use crate::board::*;
use crate::eval::*;

pub const WIN: i32 = 100_000;
pub const INF: i32 = 1_000_000;
const MAX_PLY: usize = 160;
const EXACT: u8 = 1;
const LOWER: u8 = 2;
const UPPER: u8 = 3;

#[cfg(not(target_arch = "wasm32"))]
pub fn now_ms() -> f64 {
    use std::sync::OnceLock;
    use std::time::Instant;
    static BASE: OnceLock<Instant> = OnceLock::new();
    BASE.get_or_init(Instant::now).elapsed().as_secs_f64() * 1000.0
}

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
extern "C" {
    /// tarayıcıdan gelen zaman (performance.now)
    fn host_now() -> f64;
}
#[cfg(target_arch = "wasm32")]
pub fn now_ms() -> f64 {
    unsafe { host_now() }
}

#[derive(Clone, Copy, Debug)]
pub struct Options {
    pub lmr: bool,
    pub aspiration: bool,
    pub single_ext: bool,
    pub tt_bits: u32,
}

impl Default for Options {
    fn default() -> Self {
        Options { lmr: true, aspiration: true, single_ext: true, tt_bits: 22 }
    }
}

#[derive(Clone, Copy, Default)]
struct Entry {
    key: u64,
    score: i32,
    mv: u16,
    depth: i8,
    flag: u8,
}

#[derive(Clone, Copy, Debug)]
pub struct RootMove {
    pub mv: Move,
    pub score: i32,
}

pub struct SearchResult {
    pub moves: Vec<RootMove>,
    pub depth: i32,
    pub nodes: u64,
    pub ms: f64,
    pub pv: Vec<Move>,
}

pub struct Searcher {
    tt: Vec<Entry>,
    mask: usize,
    hist: Vec<i32>,
    killers: [[u16; 2]; MAX_PLY],
    lists: Vec<Vec<Move>>,
    order: Vec<Vec<i32>>,
    path: [u64; MAX_PLY + 2],
    /// üçgen PV tablosu: pv[ply] = o düğümden en iyi devam
    pv: Vec<Vec<Move>>,
    pub nodes: u64,
    stop: bool,
    can_stop: bool,
    deadline: f64,
    pub node_limit: u64,
    pub params: Params,
    pub opts: Options,
    /// oyunda daha önce geçen konumların hash'leri (tekrar = beraberlik)
    pub game_hist: Vec<u64>,
}

#[inline]
fn to_tt(s: i32, ply: usize) -> i32 {
    if s > WIN - 1000 {
        s + ply as i32
    } else if s < -WIN + 1000 {
        s - ply as i32
    } else {
        s
    }
}
#[inline]
fn from_tt(s: i32, ply: usize) -> i32 {
    if s > WIN - 1000 {
        s - ply as i32
    } else if s < -WIN + 1000 {
        s + ply as i32
    } else {
        s
    }
}

impl Searcher {
    pub fn new(opts: Options, params: Params) -> Searcher {
        let size = 1usize << opts.tt_bits;
        Searcher {
            tt: vec![Entry::default(); size],
            mask: size - 1,
            hist: vec![0; 64 * 64],
            killers: [[0; 2]; MAX_PLY],
            lists: (0..MAX_PLY + 2).map(|_| Vec::with_capacity(64)).collect(),
            order: (0..MAX_PLY + 2).map(|_| Vec::with_capacity(64)).collect(),
            path: [0; MAX_PLY + 2],
            pv: (0..MAX_PLY + 2).map(|_| Vec::with_capacity(32)).collect(),
            nodes: 0,
            stop: false,
            can_stop: false,
            deadline: 0.0,
            node_limit: u64::MAX,
            params,
            opts,
            game_hist: Vec::new(),
        }
    }

    pub fn clear(&mut self) {
        for e in self.tt.iter_mut() {
            *e = Entry::default();
        }
        for h in self.hist.iter_mut() {
            *h = 0;
        }
        self.killers = [[0; 2]; MAX_PLY];
    }

    #[inline]
    fn check_time(&mut self) {
        if self.nodes & 2047 == 0 && self.can_stop && (now_ms() > self.deadline || self.nodes > self.node_limit) {
            self.stop = true;
        }
    }

    fn is_repetition(&self, h: u64, ply: usize) -> bool {
        let mut i = ply as i32 - 2;
        while i >= 0 {
            if self.path[i as usize] == h {
                return true;
            }
            i -= 2;
        }
        if ply <= 6 {
            // oyun geçmişinde aynı konum (aynı taraf oynayacak) varsa
            let n = self.game_hist.len();
            let mut j = n as i32 - 1 - ((ply as i32) & 1 ^ 1);
            while j >= 0 {
                if self.game_hist[j as usize] == h {
                    return true;
                }
                j -= 2;
            }
        }
        false
    }

    /// pv[ply] = m + pv[ply+1]
    #[inline]
    fn update_pv(&mut self, ply: usize, m: Move) {
        let (lo, hi) = self.pv.split_at_mut(ply + 1);
        let dst = &mut lo[ply];
        dst.clear();
        dst.push(m);
        if ply + 1 < MAX_PLY {
            dst.extend_from_slice(&hi[0][..hi[0].len().min(40)]);
        }
    }

    fn negamax(&mut self, p: &Pos, depth: i32, mut alpha: i32, beta: i32, ply: usize) -> i32 {
        self.nodes += 1;
        self.pv[ply].clear();
        self.check_time();
        if self.stop {
            return 0;
        }
        if p.count(WHITE) == 1 && p.count(BLACK) == 1 {
            return 0; // tek taşa tek taş: berabere
        }
        if ply > 0 && self.is_repetition(p.hash, ply) {
            return 0;
        }
        self.path[ply] = p.hash;
        if ply >= MAX_PLY - 1 {
            return evaluate(p, &self.params);
        }

        let idx = (p.hash as usize) & self.mask;
        let e = self.tt[idx];
        let mut tt_mv = 0u16;
        if e.key == p.hash && e.flag != 0 {
            tt_mv = e.mv;
            if e.depth as i32 >= depth && ply > 0 {
                let s = from_tt(e.score, ply);
                if e.flag == EXACT || (e.flag == LOWER && s >= beta) || (e.flag == UPPER && s <= alpha) {
                    return s;
                }
            }
        }

        let mut moves = std::mem::take(&mut self.lists[ply]);
        let captures = gen_captures(p, &mut moves);
        if !captures {
            if depth <= 0 {
                self.lists[ply] = moves;
                return if has_quiet(p) { evaluate(p, &self.params) } else { -WIN + ply as i32 };
            }
            gen_quiet(p, &mut moves);
            if moves.is_empty() {
                self.lists[ply] = moves;
                return -WIN + ply as i32;
            }
        }
        if depth < -30 {
            self.lists[ply] = moves;
            return evaluate(p, &self.params);
        }

        let mut nd = depth - 1;
        if self.opts.single_ext && moves.len() == 1 && depth > 0 {
            nd = depth;
        }

        // sıralama puanları
        let mut ord = std::mem::take(&mut self.order[ply]);
        ord.clear();
        let k = self.killers[ply.min(MAX_PLY - 1)];
        for m in moves.iter() {
            let key = m.key();
            let mut s = self.hist[key as usize];
            if key == tt_mv {
                s += 1 << 30;
            } else if key == k[0] {
                s += 1 << 28;
            } else if key == k[1] {
                s += 1 << 27;
            }
            if m.promote {
                s += 1 << 26;
            }
            if m.capk != 0 {
                s += (m.capk.count_ones() as i32) << 24;
            }
            ord.push(s);
        }

        let a0 = alpha;
        let mut best = -INF;
        let mut best_mv = 0u16;
        let n = moves.len();
        for i in 0..n {
            // seçmeli sıralama
            let mut bi = i;
            for j in i + 1..n {
                if ord[j] > ord[bi] {
                    bi = j;
                }
            }
            moves.swap(i, bi);
            ord.swap(i, bi);
            let m = moves[i];
            let child = p.make(&m);
            let sc;
            if i == 0 {
                sc = -self.negamax(&child, nd, -beta, -alpha, ply + 1);
            } else {
                let mut r = 0;
                if self.opts.lmr && !captures && depth >= 3 && i >= 3 && !m.promote && m.key() != k[0] && m.key() != k[1] {
                    r = if i >= 8 && depth >= 5 { 2 } else { 1 };
                }
                let mut s = -self.negamax(&child, nd - r, -alpha - 1, -alpha, ply + 1);
                if r > 0 && s > alpha {
                    s = -self.negamax(&child, nd, -alpha - 1, -alpha, ply + 1);
                }
                if s > alpha && s < beta {
                    s = -self.negamax(&child, nd, -beta, -alpha, ply + 1);
                }
                sc = s;
            }
            if self.stop {
                self.lists[ply] = moves;
                self.order[ply] = ord;
                return 0;
            }
            if sc > best {
                best = sc;
                best_mv = m.key();
                if sc > alpha {
                    alpha = sc;
                    if ply + 1 < MAX_PLY {
                        self.update_pv(ply, m);
                    }
                    if alpha >= beta {
                        if !captures {
                            let kk = &mut self.killers[ply.min(MAX_PLY - 1)];
                            if kk[0] != best_mv {
                                kk[1] = kk[0];
                                kk[0] = best_mv;
                            }
                            if depth > 0 {
                                self.hist[best_mv as usize] += depth * depth;
                            }
                        }
                        break;
                    }
                }
            }
        }
        self.lists[ply] = moves;
        self.order[ply] = ord;

        let flag = if best <= a0 { UPPER } else if best >= beta { LOWER } else { EXACT };
        let slot = &mut self.tt[idx];
        if slot.key != p.hash || depth >= slot.depth as i32 - 2 || flag == EXACT {
            *slot = Entry { key: p.hash, score: to_tt(best, ply), mv: best_mv, depth: depth.clamp(-100, 100) as i8, flag };
        }
        best
    }

    fn pv_from(&self, p: &Pos, first: Move, max: usize) -> Vec<Move> {
        let mut line = vec![first];
        let mut pos = p.make(&first);
        let mut seen = vec![p.hash, pos.hash];
        let mut buf = Vec::new();
        while line.len() < max {
            let e = self.tt[(pos.hash as usize) & self.mask];
            if e.key != pos.hash || e.flag == 0 {
                break;
            }
            gen_moves(&pos, &mut buf);
            let m = match buf.iter().find(|m| m.key() == e.mv) {
                Some(m) => *m,
                None => break,
            };
            line.push(m);
            pos = pos.make(&m);
            if seen.contains(&pos.hash) {
                break;
            }
            seen.push(pos.hash);
        }
        line
    }

    /// Kökte arama. exact = her kök hamlenin gerçek puanını hesapla (inceleme, koç, zayıf botlar).
    pub fn think(&mut self, p: &Pos, time_ms: f64, max_depth: i32, exact: bool) -> SearchResult {
        let t0 = now_ms();
        self.deadline = t0 + time_ms;
        self.nodes = 0;
        self.stop = false;
        self.can_stop = false;
        let mut root = Vec::new();
        gen_moves(p, &mut root);
        if root.is_empty() {
            return SearchResult { moves: vec![], depth: 0, nodes: 0, ms: 0.0, pv: vec![] };
        }
        if root.len() == 1 && !exact {
            let m = root[0];
            return SearchResult { moves: vec![RootMove { mv: m, score: 0 }], depth: 0, nodes: 0, ms: 0.0, pv: vec![m] };
        }
        self.path[0] = p.hash;
        let mut order: Vec<Move> = root;
        let mut done: Option<(Vec<RootMove>, i32, Vec<Move>)> = None;
        let mut prev = 0;
        for depth in 1..=max_depth.max(1) {
            let mut cur: Vec<RootMove> = Vec::with_capacity(order.len());
            let mut iter_pv: Vec<Move> = Vec::new();
            let mut iter_best = -INF;
            if exact {
                for m in order.iter() {
                    let c = p.make(m);
                    let s = -self.negamax(&c, depth - 1, -INF, INF, 1);
                    if self.stop {
                        break;
                    }
                    if s > iter_best {
                        iter_best = s;
                        iter_pv.clear();
                        iter_pv.push(*m);
                        iter_pv.extend_from_slice(&self.pv[1]);
                    }
                    cur.push(RootMove { mv: *m, score: s });
                }
            } else {
                let (mut lo, mut hi) = if self.opts.aspiration && depth >= 5 { (prev - 35, prev + 35) } else { (-INF, INF) };
                loop {
                    cur.clear();
                    let mut alpha = lo;
                    let mut best = -INF;
                    for (i, m) in order.iter().enumerate() {
                        let c = p.make(m);
                        let s = if i == 0 {
                            -self.negamax(&c, depth - 1, -hi, -alpha, 1)
                        } else {
                            let s = -self.negamax(&c, depth - 1, -alpha - 1, -alpha, 1);
                            if s > alpha && s < hi {
                                -self.negamax(&c, depth - 1, -hi, -alpha, 1)
                            } else {
                                s
                            }
                        };
                        if self.stop {
                            break;
                        }
                        cur.push(RootMove { mv: *m, score: s });
                        if s > best {
                            best = s;
                            if s > alpha || i == 0 {
                                iter_pv.clear();
                                iter_pv.push(*m);
                                iter_pv.extend_from_slice(&self.pv[1]);
                            }
                        }
                        if s > alpha {
                            alpha = s;
                        }
                        if s >= hi {
                            break;
                        }
                    }
                    if self.stop {
                        break;
                    }
                    if best <= lo && lo > -INF {
                        lo = -INF;
                        continue;
                    }
                    if best >= hi && hi < INF {
                        hi = INF;
                        // en iyi hamleyi öne al, yeniden ara
                        cur.sort_by(|a, b| b.score.cmp(&a.score));
                        let first = cur[0].mv;
                        if let Some(pos) = order.iter().position(|m| m.key() == first.key() && m.caps == first.caps) {
                            let mv = order.remove(pos);
                            order.insert(0, mv);
                        }
                        continue;
                    }
                    break;
                }
            }
            if self.stop && done.is_some() {
                break;
            }
            if cur.is_empty() {
                break;
            }
            cur.sort_by(|a, b| b.score.cmp(&a.score));
            // kökün kaydı (pv için)
            let best = cur[0];
            prev = best.score;
            order = cur.iter().map(|r| r.mv).collect();
            if iter_pv.is_empty() || iter_pv[0].key() != best.mv.key() {
                iter_pv = vec![best.mv];
            }
            done = Some((cur, depth, iter_pv));
            self.can_stop = true;
            if best.score.abs() > WIN - 1000 {
                break;
            }
            if now_ms() - t0 > time_ms * 0.5 {
                break;
            }
            if self.stop {
                break;
            }
        }
        let (moves, depth, mut pv) =
            done.unwrap_or_else(|| (order.iter().map(|m| RootMove { mv: *m, score: 0 }).collect(), 0, vec![order[0]]));
        if pv.len() < 2 {
            pv = self.pv_from(p, moves[0].mv, 16);
        }
        pv.truncate(16);
        SearchResult { moves, depth, nodes: self.nodes, ms: now_ms() - t0, pv }
    }
}
