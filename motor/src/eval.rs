//! Konum değerlendirmesi. Puan birimi: 100 = bir taş.
//! Ağırlıklar Params içinde; maç ölçümüyle ayarlanır.

use crate::board::*;

#[derive(Clone, Copy, Debug)]
pub struct Params {
    pub man: i32,
    pub king: i32,
    /// taşın kendi tarafından kaç sıra ilerlediğine göre bonus (0 = başlangıç arkası)
    pub adv: [i32; 8],
    /// önünü kesecek rakip taşı kalmayan taş (rakipte dama yokken / varken)
    pub free_base: i32,
    pub free_row: i32,
    pub free_base_k: i32,
    pub free_row_k: i32,
    /// tek tarafta dama varsa
    pub king_only: i32,
    /// dama hareketliliği (gidebildiği kare başına)
    pub king_mob: i32,
    /// orta sütunlardaki taş bonusu
    pub center: i32,
    /// sırası gelen tarafa küçük bonus
    pub tempo: i32,
    /// yan yana / arka arkaya taş bağı (yemeye karşı korunma)
    pub support: i32,
    /// sadece damaların kaldığı, malzemesi yakın oyun sonlarında beraberliğe çekme (yüzde)
    pub kings_draw_scale: i32,
}

impl Default for Params {
    fn default() -> Self {
        // Ölçülmüş değerler (motor/olcum-deger*.ps1): dama 330 → 420 (+42 Elo), hareketlilik 3 (+22 Elo)
        Params {
            man: 100,
            king: 420,
            adv: [0, 0, 3, 8, 15, 25, 42, 0],
            free_base: 35,
            free_row: 14,
            free_base_k: 15,
            free_row_k: 6,
            king_only: 40,
            king_mob: 3,
            center: 0,
            tempo: 0,
            support: 0,
            kings_draw_scale: 100,
        }
    }
}

/// Eski JavaScript motorunun değerlendirmesiyle aynı ağırlıklar (karşılaştırma için)
pub fn params_js() -> Params {
    Params { king: 330, king_mob: 0, ..Params::default() }
}

static FRONT: [[u64; 64]; 2] = build_front();

const fn build_front() -> [[u64; 64]; 2] {
    let mut t = [[0u64; 64]; 2];
    let mut s = 0;
    while s < 64 {
        let r = s / 8;
        let c = s % 8;
        let c0 = if c > 0 { c - 1 } else { 0 };
        let c1 = if c < 7 { c + 1 } else { 7 };
        let mut rr = 0;
        while rr < 8 {
            let mut cc = c0;
            while cc <= c1 {
                let b = 1u64 << (rr * 8 + cc);
                if rr > r {
                    t[0][s] |= b;
                }
                if rr < r {
                    t[1][s] |= b;
                }
                cc += 1;
            }
            rr += 1;
        }
        s += 1;
    }
    t
}

const CENTER: u64 = 0x3C3C_3C3C_3C3C_3C3C; // c..f sütunları

#[inline]
fn king_mobility(kings: u64, empty: u64) -> i32 {
    let mut n = 0;
    let mut k = kings;
    while k != 0 {
        let s = k.trailing_zeros() as u8;
        k &= k - 1;
        for d in 0..4 {
            let mut t = NEXT[s as usize][d];
            while t != OFF && empty & bit(t) != 0 {
                n += 1;
                t = NEXT[t as usize][d];
            }
        }
    }
    n
}

/// Sırası gelen tarafın gözünden değerlendirme.
pub fn evaluate(p: &Pos, w: &Params) -> i32 {
    let wm = p.men[WHITE];
    let bm = p.men[BLACK];
    let wk = p.kings[WHITE];
    let bk = p.kings[BLACK];
    let white_all = wm | wk;
    let black_all = bm | bk;
    let nwk = wk.count_ones() as i32;
    let nbk = bk.count_ones() as i32;

    let mut sc = w.man * (wm.count_ones() as i32 - bm.count_ones() as i32) + w.king * (nwk - nbk);

    let mut b = wm;
    while b != 0 {
        let s = b.trailing_zeros() as usize;
        b &= b - 1;
        let r = s >> 3;
        sc += w.adv[r];
        if FRONT[WHITE][s] & black_all == 0 {
            sc += if nbk > 0 { w.free_base_k + r as i32 * w.free_row_k } else { w.free_base + r as i32 * w.free_row };
        }
    }
    let mut b = bm;
    while b != 0 {
        let s = b.trailing_zeros() as usize;
        b &= b - 1;
        let r = 7 - (s >> 3);
        sc -= w.adv[r];
        if FRONT[BLACK][s] & white_all == 0 {
            sc -= if nwk > 0 { w.free_base_k + r as i32 * w.free_row_k } else { w.free_base + r as i32 * w.free_row };
        }
    }

    if nwk > 0 && nbk == 0 {
        sc += w.king_only;
    } else if nbk > 0 && nwk == 0 {
        sc -= w.king_only;
    }

    if w.center != 0 {
        sc += w.center * ((wm & CENTER).count_ones() as i32 - (bm & CENTER).count_ones() as i32);
    }
    if w.support != 0 {
        // yanında ya da arkasında kendi taşı olan taş, o yönden yenemez
        let ws = (((wm & !0x8080_8080_8080_8080) << 1) | ((wm & !0x0101_0101_0101_0101) >> 1) | (wm << 8)) & wm;
        let bs = (((bm & !0x8080_8080_8080_8080) << 1) | ((bm & !0x0101_0101_0101_0101) >> 1) | (bm >> 8)) & bm;
        sc += w.support * (ws.count_ones() as i32 - bs.count_ones() as i32);
    }
    if w.king_mob != 0 && (nwk | nbk) != 0 {
        let empty = !(white_all | black_all);
        sc += w.king_mob * (king_mobility(wk, empty) - king_mobility(bk, empty));
    }
    // sadece damalar kaldıysa ve sayı farkı azsa sonuç berabereye yakındır
    if w.kings_draw_scale != 100 && wm == 0 && bm == 0 && (nwk - nbk).abs() <= 1 {
        sc = sc * w.kings_draw_scale / 100;
    }

    let s = if p.stm == WHITE { sc } else { -sc };
    s + w.tempo
}
