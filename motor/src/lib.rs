//! Damka Motor: Türk daması arama motoru.
pub mod board;
pub mod eval;
pub mod game;
pub mod search;

#[cfg(target_arch = "wasm32")]
pub mod wasm;
