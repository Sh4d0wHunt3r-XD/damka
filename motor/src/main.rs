//! damka: Damka Motor komut satırı.
//!   damka perft <64 karakter> <w|b> <derinlik>
//!   damka bench [ms]
//!   damka serve                      (satır protokolü: pos / go / new / quit)
//!   damka openings <adet> <tohum>    (dengeli açılış konumları üretir)
//!   damka match --a <ayar> --b <ayar> --ms <t> --games <n> --threads <k> --openings <dosya>
use damka::board::*;
use damka::eval::*;
use damka::game::Game;
use damka::search::*;
use std::io::{BufRead, Write};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

fn side_of(s: &str) -> usize {
    if s == "b" {
        BLACK
    } else {
        WHITE
    }
}

#[derive(Clone)]
struct Spec {
    params: Params,
    opts: Options,
    nodes: u64,
    name: String,
}

fn parse_spec(s: &str) -> Spec {
    let mut sp = Spec { params: Params::default(), opts: Options::default(), nodes: 0, name: s.to_string() };
    sp.opts.tt_bits = 20;
    for kv in s.split(',').filter(|x| !x.is_empty()) {
        let mut it = kv.splitn(2, '=');
        let k = it.next().unwrap();
        let v: i64 = it.next().unwrap_or("0").parse().unwrap_or(0);
        let p = &mut sp.params;
        match k {
            "man" => p.man = v as i32,
            "king" => p.king = v as i32,
            "free_base" => p.free_base = v as i32,
            "free_row" => p.free_row = v as i32,
            "free_base_k" => p.free_base_k = v as i32,
            "free_row_k" => p.free_row_k = v as i32,
            "king_only" => p.king_only = v as i32,
            "king_mob" => p.king_mob = v as i32,
            "center" => p.center = v as i32,
            "tempo" => p.tempo = v as i32,
            "support" => p.support = v as i32,
            "kdraw" => p.kings_draw_scale = v as i32,
            "adv" => {
                // adv=k : tablo k/10 ile ölçeklenir
                for x in p.adv.iter_mut() {
                    *x = *x * v as i32 / 10;
                }
            }
            "lmr" => sp.opts.lmr = v != 0,
            "asp" => sp.opts.aspiration = v != 0,
            "sext" => sp.opts.single_ext = v != 0,
            "nodes" => sp.nodes = v as u64,
            "default" | "base" => {}
            _ => eprintln!("bilinmeyen ayar: {}", k),
        }
    }
    sp
}

fn arg(args: &[String], name: &str, def: &str) -> String {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned().unwrap_or_else(|| def.to_string())
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let cmd = args.get(1).map(|s| s.as_str()).unwrap_or("help");
    match cmd {
        "perft" => {
            let p = Pos::from_str(&args[2], side_of(&args[3])).expect("konum");
            let d: u32 = args[4].parse().unwrap();
            let t = now_ms();
            let n = perft(&p, d);
            println!("{} {:.0}ms", n, now_ms() - t);
        }
        "bench" => {
            let ms: f64 = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(3000.0);
            let mut s = Searcher::new(Options::default(), Params::default());
            let r = s.think(&Pos::start(), ms, 64, false);
            println!(
                "derinlik {} düğüm {} süre {:.0}ms hız {:.0}k/sn en iyi {} ({})",
                r.depth,
                r.nodes,
                r.ms,
                r.nodes as f64 / r.ms,
                r.moves[0].mv.notation(),
                r.moves[0].score
            );
        }
        "serve" => serve(),
        "openings" => {
            let n: usize = args[2].parse().unwrap();
            let seed: u64 = args[3].parse().unwrap();
            openings(n, seed);
        }
        "match" => {
            let a = parse_spec(&arg(&args, "--a", "base"));
            let b = parse_spec(&arg(&args, "--b", "base"));
            let ms: f64 = arg(&args, "--ms", "100").parse().unwrap();
            let games: usize = arg(&args, "--games", "100").parse().unwrap();
            let threads: usize = arg(&args, "--threads", "8").parse().unwrap();
            let ofile = arg(&args, "--openings", "acilislar.txt");
            run_match(a, b, ms, games, threads, &ofile);
        }
        _ => {
            eprintln!("komutlar: perft bench serve openings match");
        }
    }
}

/// Satır protokolü (Node ölçüm düzeni bununla konuşur):
///   pos <64> <w|b> [hist h1 h2 …]  → konumu ayarla
///   go <ms> [exact]                → "best <hamle> <puan> <derinlik> <düğüm>" ve "list …"
///   new                            → geçiş tablosunu temizle
fn serve() {
    let stdin = std::io::stdin();
    let mut out = std::io::stdout();
    let mut s = Searcher::new(Options::default(), Params::default());
    let mut pos = Pos::start();
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(l) => l,
            Err(_) => break,
        };
        let t: Vec<&str> = line.split_whitespace().collect();
        if t.is_empty() {
            continue;
        }
        match t[0] {
            "pos" => {
                pos = Pos::from_str(t[1], side_of(t[2])).expect("konum");
                s.game_hist.clear();
                if t.len() > 3 && t[3] == "hist" {
                    for h in &t[4..] {
                        if let Ok(v) = u64::from_str_radix(h, 16) {
                            s.game_hist.push(v);
                        }
                    }
                }
            }
            "go" => {
                let ms: f64 = t[1].parse().unwrap_or(1000.0);
                let exact = t.get(2) == Some(&"exact");
                let r = s.think(&pos, ms, 64, exact);
                if r.moves.is_empty() {
                    writeln!(out, "best none 0 0 0").unwrap();
                } else {
                    writeln!(out, "best {} {} {} {}", r.moves[0].mv.notation(), r.moves[0].score, r.depth, r.nodes).unwrap();
                }
                out.flush().unwrap();
            }
            "hash" => {
                writeln!(out, "{:x}", pos.hash).unwrap();
                out.flush().unwrap();
            }
            "new" => s.clear(),
            "quit" => break,
            _ => {}
        }
    }
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
}

/// Başlangıçtan 4–8 rastgele yarım hamle; kısa aramada dengeli (|puan| < 40) olanlar.
fn openings(n: usize, seed: u64) {
    let mut rng = Rng(seed.max(1) * 0x9E37_79B9_7F4A_7C15);
    let mut s = Searcher::new(Options { tt_bits: 18, ..Options::default() }, Params::default());
    let mut seen = std::collections::HashSet::new();
    let mut got = 0;
    while got < n {
        let mut g = Game::new(Pos::start());
        let plies = 4 + rng.below(5);
        let mut ok = true;
        for _ in 0..plies {
            let l = g.legal();
            if l.is_empty() {
                ok = false;
                break;
            }
            let m = l[rng.below(l.len())];
            g.play(&m);
        }
        // doğal açılış: dama yok, taş sayıları eşit
        let natural = g.pos.kings[WHITE] | g.pos.kings[BLACK] == 0 && g.pos.count(WHITE) == g.pos.count(BLACK);
        if !ok || !natural || g.result().is_some() || !seen.insert(g.pos.hash) {
            continue;
        }
        s.clear();
        let r = s.think(&g.pos, 1e9, 6, false);
        if r.moves.is_empty() || r.moves[0].score.abs() >= 40 {
            continue;
        }
        println!("{} {}", g.pos.to_str(), if g.pos.stm == WHITE { "w" } else { "b" });
        got += 1;
    }
}

fn play_game(a: &Spec, b: &Spec, start: Pos, a_white: bool, ms: f64) -> i32 {
    let mut sa = Searcher::new(a.opts, a.params);
    let mut sb = Searcher::new(b.opts, b.params);
    if a.nodes > 0 {
        sa.node_limit = a.nodes;
    }
    if b.nodes > 0 {
        sb.node_limit = b.nodes;
    }
    let mut g = Game::new(start);
    let mut plies = 0;
    loop {
        if let Some(r) = g.result() {
            // a'nın gözünden sonuç
            return if a_white { r } else { -r };
        }
        if plies >= 400 {
            return 0;
        }
        let a_turn = (g.pos.stm == WHITE) == a_white;
        let s = if a_turn { &mut sa } else { &mut sb };
        let lim = if a_turn { a.nodes } else { b.nodes };
        s.game_hist = g.hist.clone();
        let t = if lim > 0 { 1e9 } else { ms };
        let r = s.think(&g.pos, t, 64, false);
        g.play(&r.moves[0].mv);
        plies += 1;
    }
}

fn run_match(a: Spec, b: Spec, ms: f64, games: usize, threads: usize, ofile: &str) {
    let text = std::fs::read_to_string(ofile).expect("açılış dosyası");
    let opens: Vec<Pos> = text
        .lines()
        .filter_map(|l| {
            let t: Vec<&str> = l.split_whitespace().collect();
            if t.len() < 2 {
                None
            } else {
                Pos::from_str(t[0], side_of(t[1]))
            }
        })
        .collect();
    let next = Arc::new(AtomicUsize::new(0));
    let res = Arc::new(Mutex::new((0u32, 0u32, 0u32)));
    let t0 = now_ms();
    let mut hs = Vec::new();
    for _ in 0..threads {
        let (a, b, opens, next, res) = (a.clone(), b.clone(), opens.clone(), next.clone(), res.clone());
        hs.push(std::thread::spawn(move || loop {
            let i = next.fetch_add(1, Ordering::SeqCst);
            if i >= games {
                break;
            }
            // her açılış iki kez: renkler değişerek
            let start = opens[(i / 2) % opens.len()];
            let r = play_game(&a, &b, start, i % 2 == 0, ms);
            let mut g = res.lock().unwrap();
            match r {
                1 => g.0 += 1,
                -1 => g.2 += 1,
                _ => g.1 += 1,
            }
            let (w, d, l) = *g;
            let n = w + d + l;
            if n % 20 == 0 || n as usize == games {
                eprintln!("  {}/{}: +{} ={} -{}", n, games, w, d, l);
            }
        }));
    }
    for h in hs {
        h.join().unwrap();
    }
    let (w, d, l) = *res.lock().unwrap();
    let n = (w + d + l) as f64;
    let score = (w as f64 + d as f64 / 2.0) / n;
    let var = (w as f64 * (1.0 - score).powi(2) + d as f64 * (0.5 - score).powi(2) + l as f64 * score.powi(2)) / n;
    let se = (var / n).sqrt();
    let elo = |s: f64| -400.0 * (1.0 / s.clamp(0.001, 0.999) - 1.0).log10();
    println!(
        "A [{}] vs B [{}] {}ms: +{} ={} -{}  skor {:.1}%  Elo {:+.0} (±{:.0})  süre {:.0}sn",
        a.name,
        b.name,
        ms,
        w,
        d,
        l,
        score * 100.0,
        elo(score),
        (elo(score + 1.96 * se) - elo(score - 1.96 * se)) / 2.0,
        (now_ms() - t0) / 1000.0
    );
}
