//! Oyun hakemi: rules.js Game ile aynı bitiş kuralları.
use crate::board::*;
use std::collections::HashMap;

pub struct Game {
    pub pos: Pos,
    /// önceki konumların hash'leri (en eskisi başta)
    pub hist: Vec<u64>,
    reps: HashMap<u64, u32>,
    pub king_quiet: u32,
}

impl Game {
    pub fn new(pos: Pos) -> Game {
        let mut reps = HashMap::new();
        reps.insert(pos.hash, 1);
        Game { pos, hist: Vec::new(), reps, king_quiet: 0 }
    }

    pub fn legal(&self) -> Vec<Move> {
        let mut v = Vec::new();
        gen_moves(&self.pos, &mut v);
        v
    }

    pub fn play(&mut self, m: &Move) {
        let king = self.pos.kings[self.pos.stm] & bit(m.from) != 0;
        if m.caps != 0 || !king {
            self.king_quiet = 0;
        } else {
            self.king_quiet += 1;
        }
        self.hist.push(self.pos.hash);
        self.pos = self.pos.make(m);
        *self.reps.entry(self.pos.hash).or_insert(0) += 1;
    }

    pub fn play_notation(&mut self, n: &str) -> bool {
        match self.legal().into_iter().find(|m| m.notation() == n) {
            Some(m) => {
                self.play(&m);
                true
            }
            None => false,
        }
    }

    /// Some(1) beyaz kazandı, Some(-1) siyah kazandı, Some(0) berabere, None devam
    pub fn result(&self) -> Option<i32> {
        let mut v = Vec::new();
        gen_moves(&self.pos, &mut v);
        let side = if self.pos.stm == WHITE { 1 } else { -1 };
        if v.is_empty() {
            return Some(-side);
        }
        if self.pos.count(WHITE) == 1 && self.pos.count(BLACK) == 1 {
            return Some(0);
        }
        if self.reps.get(&self.pos.hash).copied().unwrap_or(0) >= 3 {
            return Some(0);
        }
        if self.king_quiet >= 32 {
            return Some(0);
        }
        None
    }
}
