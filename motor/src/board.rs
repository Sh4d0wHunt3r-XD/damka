//! Tahta ve hamle üretimi (bitboard).
//! Kare = satır * 8 + sütun; satır 0 tahtanın 1. sırası (beyazın arkası). Bit s = kare s.
//! Kurallar public/rules.js ile birebir aynı:
//! - taş ileri ve yana gider/yer, geri gitmez; dama dört yöne uçar
//! - yeme zorunlu, en çok taş alan yol; yenen taş hemen kalkar
//! - çoklu yemede 180 derece dönüş yok; son sıraya varan taş dama olur ve hamle biter

pub const WHITE: usize = 0;
pub const BLACK: usize = 1;

#[inline(always)]
pub const fn bit(s: u8) -> u64 {
    1u64 << s
}

/// NEXT[s][d]: s karesinden d yönünde bir sonraki kare, tahta dışıysa 64.
/// Yönler: 0 = +satır (beyaz için ileri), 1 = -satır, 2 = +sütun, 3 = -sütun.
pub const OFF: u8 = 64;
pub static NEXT: [[u8; 4]; 64] = build_next();

const fn build_next() -> [[u8; 4]; 64] {
    let mut t = [[OFF; 4]; 64];
    let dr: [i32; 4] = [1, -1, 0, 0];
    let dc: [i32; 4] = [0, 0, 1, -1];
    let mut s = 0;
    while s < 64 {
        let r = (s / 8) as i32;
        let c = (s % 8) as i32;
        let mut d = 0;
        while d < 4 {
            let nr = r + dr[d];
            let nc = c + dc[d];
            if nr >= 0 && nr < 8 && nc >= 0 && nc < 8 {
                t[s][d] = (nr * 8 + nc) as u8;
            }
            d += 1;
        }
        s += 1;
    }
    t
}

// ---------------- Zobrist ----------------
pub struct Zobrist {
    pub men: [[u64; 64]; 2],
    pub kings: [[u64; 64]; 2],
    pub side: u64,
}

const fn xorshift(mut x: u64) -> u64 {
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    x
}

const fn build_zobrist() -> Zobrist {
    let mut z = Zobrist { men: [[0; 64]; 2], kings: [[0; 64]; 2], side: 0 };
    let mut x: u64 = 0x9E37_79B9_7F4A_7C15;
    let mut c = 0;
    while c < 2 {
        let mut s = 0;
        while s < 64 {
            x = xorshift(x);
            z.men[c][s] = x;
            x = xorshift(x);
            z.kings[c][s] = x;
            s += 1;
        }
        c += 1;
    }
    x = xorshift(x);
    z.side = x;
    z
}

pub static Z: Zobrist = build_zobrist();

// ---------------- Konum ----------------
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Pos {
    pub men: [u64; 2],
    pub kings: [u64; 2],
    pub stm: usize,
    pub hash: u64,
}

#[derive(Clone, Copy, Debug)]
pub struct Move {
    pub from: u8,
    pub to: u8,
    pub promote: bool,
    /// varılan kareler (yemede her atlayışın iniş karesi; sessiz hamlede sadece hedef)
    pub plen: u8,
    pub path: [u8; 18],
    /// yenen taşlar ve bunların içindeki damalar
    pub caps: u64,
    pub capk: u64,
}

impl Default for Move {
    fn default() -> Self {
        Move { from: 0, to: 0, promote: false, plen: 0, path: [0; 18], caps: 0, capk: 0 }
    }
}

impl Move {
    #[inline]
    pub fn is_capture(&self) -> bool {
        self.caps != 0
    }
    pub fn notation(&self) -> String {
        let mut s = sq_name(self.from);
        let sep = if self.caps != 0 { 'x' } else { '-' };
        for i in 0..self.plen as usize {
            s.push(sep);
            s.push_str(&sq_name(self.path[i]));
        }
        s
    }
    #[inline]
    pub fn key(&self) -> u16 {
        (self.from as u16) << 6 | self.to as u16
    }
}

pub fn sq_name(s: u8) -> String {
    let f = (b'a' + (s & 7)) as char;
    format!("{}{}", f, (s >> 3) + 1)
}

impl Pos {
    pub fn start() -> Pos {
        let mut p = Pos { men: [0xFFFF << 8, 0xFFFF << 40], kings: [0, 0], stm: WHITE, hash: 0 };
        p.hash = p.compute_hash();
        p
    }

    /// 64 karakter ('.', 'w', 'W', 'b', 'B'; a1, b1 … h8 sırasıyla) ve sıra.
    pub fn from_str(s: &str, stm: usize) -> Option<Pos> {
        let b = s.as_bytes();
        if b.len() != 64 {
            return None;
        }
        let mut p = Pos { men: [0; 2], kings: [0; 2], stm, hash: 0 };
        for (i, ch) in b.iter().enumerate() {
            let m = bit(i as u8);
            match ch {
                b'w' => p.men[WHITE] |= m,
                b'W' => p.kings[WHITE] |= m,
                b'b' => p.men[BLACK] |= m,
                b'B' => p.kings[BLACK] |= m,
                b'.' => {}
                _ => return None,
            }
        }
        p.hash = p.compute_hash();
        Some(p)
    }

    pub fn to_str(&self) -> String {
        let mut s = String::with_capacity(64);
        for i in 0..64u8 {
            let m = bit(i);
            s.push(if self.men[WHITE] & m != 0 {
                'w'
            } else if self.kings[WHITE] & m != 0 {
                'W'
            } else if self.men[BLACK] & m != 0 {
                'b'
            } else if self.kings[BLACK] & m != 0 {
                'B'
            } else {
                '.'
            });
        }
        s
    }

    pub fn compute_hash(&self) -> u64 {
        let mut h = 0;
        for c in 0..2 {
            let mut b = self.men[c];
            while b != 0 {
                h ^= Z.men[c][b.trailing_zeros() as usize];
                b &= b - 1;
            }
            let mut b = self.kings[c];
            while b != 0 {
                h ^= Z.kings[c][b.trailing_zeros() as usize];
                b &= b - 1;
            }
        }
        if self.stm == BLACK {
            h ^= Z.side;
        }
        h
    }

    #[inline(always)]
    pub fn all(&self, c: usize) -> u64 {
        self.men[c] | self.kings[c]
    }
    #[inline(always)]
    pub fn occ(&self) -> u64 {
        self.men[0] | self.men[1] | self.kings[0] | self.kings[1]
    }
    #[inline(always)]
    pub fn count(&self, c: usize) -> u32 {
        self.all(c).count_ones()
    }

    pub fn make(&self, m: &Move) -> Pos {
        let me = self.stm;
        let en = me ^ 1;
        let mut p = *self;
        let fb = bit(m.from);
        let tb = bit(m.to);
        let king = self.kings[me] & fb != 0;
        if king {
            p.kings[me] ^= fb;
            p.hash ^= Z.kings[me][m.from as usize];
        } else {
            p.men[me] ^= fb;
            p.hash ^= Z.men[me][m.from as usize];
        }
        if king || m.promote {
            p.kings[me] |= tb;
            p.hash ^= Z.kings[me][m.to as usize];
        } else {
            p.men[me] |= tb;
            p.hash ^= Z.men[me][m.to as usize];
        }
        if m.caps != 0 {
            let mut cm = m.caps & !m.capk;
            while cm != 0 {
                p.hash ^= Z.men[en][cm.trailing_zeros() as usize];
                cm &= cm - 1;
            }
            let mut ck = m.capk;
            while ck != 0 {
                p.hash ^= Z.kings[en][ck.trailing_zeros() as usize];
                ck &= ck - 1;
            }
            p.men[en] &= !m.caps;
            p.kings[en] &= !m.caps;
        }
        p.stm = en;
        p.hash ^= Z.side;
        p
    }
}

// ---------------- Hamle üretimi ----------------
const FILE_A: u64 = 0x0101_0101_0101_0101;
const FILE_H: u64 = 0x8080_8080_8080_8080;
const ROW_1: u64 = 0xFF;
const ROW_8: u64 = 0xFF << 56;

struct CapGen<'a> {
    out: &'a mut Vec<Move>,
    max: u32,
    enemy: u64,
    enemy_k: u64,
    occ0: u64,
    from: u8,
    fwd: usize,
    prow: u8,
    path: [u8; 18],
}

impl<'a> CapGen<'a> {
    #[inline]
    fn record(&mut self, caps: u64, plen: usize, promote: bool) {
        let n = caps.count_ones();
        if n < self.max {
            return;
        }
        if n > self.max {
            self.max = n;
            self.out.clear();
        }
        self.out.push(Move {
            from: self.from,
            to: self.path[plen - 1],
            promote,
            plen: plen as u8,
            path: self.path,
            caps,
            capk: caps & self.enemy_k,
        });
    }

    fn man(&mut self, s: u8, last: usize, caps: u64, plen: usize) -> bool {
        let back = self.fwd ^ 1;
        let occ = self.occ0 & !caps;
        let mut ext = false;
        for d in 0..4 {
            if d == back || (last < 4 && d == last ^ 1) {
                continue;
            }
            let s1 = NEXT[s as usize][d];
            if s1 == OFF {
                continue;
            }
            let s2 = NEXT[s1 as usize][d];
            if s2 == OFF {
                continue;
            }
            if self.enemy & !caps & bit(s1) == 0 || occ & bit(s2) != 0 {
                continue;
            }
            ext = true;
            let nc = caps | bit(s1);
            self.path[plen] = s2;
            if s2 >> 3 == self.prow {
                self.record(nc, plen + 1, true);
            } else if !self.man(s2, d, nc, plen + 1) {
                self.record(nc, plen + 1, false);
            }
        }
        ext
    }

    fn king(&mut self, s: u8, last: usize, caps: u64, plen: usize) -> bool {
        let occ = self.occ0 & !caps;
        let mut ext = false;
        for d in 0..4 {
            if last < 4 && d == last ^ 1 {
                continue;
            }
            let mut t = NEXT[s as usize][d];
            while t != OFF && occ & bit(t) == 0 {
                t = NEXT[t as usize][d];
            }
            if t == OFF || self.enemy & !caps & bit(t) == 0 {
                continue;
            }
            let mut l = NEXT[t as usize][d];
            if l == OFF || occ & bit(l) != 0 {
                continue;
            }
            let nc = caps | bit(t);
            while l != OFF && occ & bit(l) == 0 {
                ext = true;
                self.path[plen] = l;
                if !self.king(l, d, nc, plen + 1) {
                    self.record(nc, plen + 1, false);
                }
                l = NEXT[l as usize][d];
            }
        }
        ext
    }
}

/// Yeme hamleleri (sadece en çok taş alanlar). Varsa true döner.
pub fn gen_captures(p: &Pos, out: &mut Vec<Move>) -> bool {
    out.clear();
    let me = p.stm;
    let en = me ^ 1;
    let enemy = p.all(en);
    let occ = p.occ();
    let fwd = if me == WHITE { 0 } else { 1 };
    let prow = if me == WHITE { 7 } else { 0 };
    let mut g = CapGen { out, max: 0, enemy, enemy_k: p.kings[en], occ0: 0, from: 0, fwd, prow, path: [0; 18] };
    // hızlı ön eleme: düşmana komşu taş yoksa ve dama yoksa yeme yok
    let mut men = p.men[me];
    while men != 0 {
        let s = men.trailing_zeros() as u8;
        men &= men - 1;
        g.from = s;
        g.occ0 = occ & !bit(s);
        g.man(s, 4, 0, 0);
    }
    let mut kings = p.kings[me];
    while kings != 0 {
        let s = kings.trailing_zeros() as u8;
        kings &= kings - 1;
        g.from = s;
        g.occ0 = occ & !bit(s);
        g.king(s, 4, 0, 0);
    }
    let found = !g.out.is_empty();
    if g.out.len() > 1 {
        // aynı taşı aynı kareye götürüp aynı taşları alan yollar tek hamle sayılır
        g.out.sort_by(|a, b| (a.from, a.to, a.caps).cmp(&(b.from, b.to, b.caps)));
        g.out.dedup_by(|a, b| a.from == b.from && a.to == b.to && a.caps == b.caps);
    }
    found
}

#[inline]
fn push_quiet(out: &mut Vec<Move>, from: u8, to: u8, promote: bool) {
    let mut path = [0u8; 18];
    path[0] = to;
    out.push(Move { from, to, promote, plen: 1, path, caps: 0, capk: 0 });
}

pub fn gen_quiet(p: &Pos, out: &mut Vec<Move>) {
    out.clear();
    let me = p.stm;
    let empty = !p.occ();
    let men = p.men[me];
    let prow_mask = if me == WHITE { ROW_8 } else { ROW_1 };
    // ileri
    let (fwd_t, delta): (u64, i32) = if me == WHITE { ((men << 8) & empty, 8) } else { ((men >> 8) & empty, -8) };
    let mut t = fwd_t;
    while t != 0 {
        let to = t.trailing_zeros() as u8;
        t &= t - 1;
        push_quiet(out, (to as i32 - delta) as u8, to, bit(to) & prow_mask != 0);
    }
    // sağ ve sol
    let mut t = ((men & !FILE_H) << 1) & empty;
    while t != 0 {
        let to = t.trailing_zeros() as u8;
        t &= t - 1;
        push_quiet(out, to - 1, to, false);
    }
    let mut t = ((men & !FILE_A) >> 1) & empty;
    while t != 0 {
        let to = t.trailing_zeros() as u8;
        t &= t - 1;
        push_quiet(out, to + 1, to, false);
    }
    // damalar
    let mut k = p.kings[me];
    while k != 0 {
        let s = k.trailing_zeros() as u8;
        k &= k - 1;
        for d in 0..4 {
            let mut t = NEXT[s as usize][d];
            while t != OFF && empty & bit(t) != 0 {
                push_quiet(out, s, t, false);
                t = NEXT[t as usize][d];
            }
        }
    }
}

/// Bütün yasal hamleler; yeme varsa sadece en çok taş alan yemeler.
pub fn gen_moves(p: &Pos, out: &mut Vec<Move>) -> bool {
    if gen_captures(p, out) {
        return true;
    }
    gen_quiet(p, out);
    false
}

/// Yemesiz en az bir hamle var mı (hızlı)
pub fn has_quiet(p: &Pos) -> bool {
    let me = p.stm;
    let empty = !p.occ();
    let men = p.men[me];
    let fwd = if me == WHITE { (men << 8) & empty } else { (men >> 8) & empty };
    if fwd != 0 || ((men & !FILE_H) << 1) & empty != 0 || ((men & !FILE_A) >> 1) & empty != 0 {
        return true;
    }
    let k = p.kings[me];
    let kn = ((k << 8) | (k >> 8) | ((k & !FILE_H) << 1) | ((k & !FILE_A) >> 1)) & empty;
    kn != 0
}

pub fn perft(p: &Pos, depth: u32) -> u64 {
    let mut v = Vec::with_capacity(64);
    gen_moves(p, &mut v);
    if depth == 1 {
        return v.len() as u64;
    }
    let mut n = 0;
    for m in &v {
        n += perft(&p.make(m), depth - 1);
    }
    n
}
