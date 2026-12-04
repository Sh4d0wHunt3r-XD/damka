//! Tarayıcı arayüzü (WebAssembly). Ek kütüphane yok; JavaScript bellek üzerinden konuşur.
//!   damka_init(tt_bits)            motoru kur
//!   damka_in() -> *mut u8          giriş tamponu: konum (64 harf) + sıra harfi ('w'/'b'),
//!                                ardından oyunun önceki konumları (her biri 64 harf + sıra)
//!   damka_think(n_hist, ms, maxDepth, exact) -> uzunluk
//!   damka_out() -> *const u8       çıktı: JSON {"depth","nodes","ms","list":[{"n","s"}],"pv":[…]}
//!   damka_clear()                  geçiş tablosunu temizle
use crate::board::*;
use crate::eval::Params;
use crate::search::*;
use std::fmt::Write;
use std::ptr::addr_of_mut;

const IN_SIZE: usize = 65 * 512;
static mut INBUF: [u8; IN_SIZE] = [0; IN_SIZE];
static mut OUT: String = String::new();
static mut ENGINE: Option<Searcher> = None;

fn engine() -> &'static mut Searcher {
    unsafe {
        let e = &mut *addr_of_mut!(ENGINE);
        if e.is_none() {
            *e = Some(Searcher::new(Options { tt_bits: 20, ..Options::default() }, Params::default()));
        }
        e.as_mut().unwrap()
    }
}

#[no_mangle]
pub extern "C" fn damka_init(tt_bits: u32) {
    unsafe {
        *addr_of_mut!(ENGINE) = Some(Searcher::new(Options { tt_bits: tt_bits.clamp(16, 24), ..Options::default() }, Params::default()));
    }
}

#[no_mangle]
pub extern "C" fn damka_in() -> *mut u8 {
    unsafe { addr_of_mut!(INBUF) as *mut u8 }
}

#[no_mangle]
pub extern "C" fn damka_out() -> *const u8 {
    unsafe { (*addr_of_mut!(OUT)).as_ptr() }
}

#[no_mangle]
pub extern "C" fn damka_clear() {
    engine().clear();
}

fn read_pos(buf: &[u8], i: usize) -> Option<Pos> {
    let s = std::str::from_utf8(&buf[i * 65..i * 65 + 64]).ok()?;
    let side = if buf[i * 65 + 64] == b'b' { BLACK } else { WHITE };
    Pos::from_str(s, side)
}

#[no_mangle]
pub extern "C" fn damka_think(n_hist: u32, ms: f64, max_depth: i32, exact: u32) -> u32 {
    let buf: &[u8] = unsafe { &*addr_of_mut!(INBUF) };
    let out = unsafe { &mut *addr_of_mut!(OUT) };
    out.clear();
    let pos = match read_pos(buf, 0) {
        Some(p) => p,
        None => {
            out.push_str("{\"error\":\"konum\"}");
            return out.len() as u32;
        }
    };
    let e = engine();
    e.game_hist.clear();
    let n = (n_hist as usize).min(IN_SIZE / 65 - 1);
    for i in 0..n {
        if let Some(p) = read_pos(buf, i + 1) {
            e.game_hist.push(p.hash);
        }
    }
    let r = e.think(&pos, ms, if max_depth <= 0 { 64 } else { max_depth }, exact != 0);
    let _ = write!(out, "{{\"depth\":{},\"nodes\":{},\"ms\":{:.0},\"list\":[", r.depth, r.nodes, r.ms);
    for (i, m) in r.moves.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        let _ = write!(out, "{{\"n\":\"{}\",\"s\":{}}}", m.mv.notation(), m.score);
    }
    out.push_str("],\"pv\":[");
    for (i, m) in r.pv.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        let _ = write!(out, "\"{}\"", m.notation());
    }
    out.push_str("]}");
    out.len() as u32
}
