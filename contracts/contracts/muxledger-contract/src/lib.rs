#![no_std]

//! Pooled destination contract shell for MuxLedger.
//!
//! CAP-84 muxed contract addresses (`W...`) and Stellar Asset Contract transfer
//! events provide the on-chain behavior MuxLedger reconciles. This crate exists
//! to verify the Soroban 30 / Protocol 30 toolchain and the public pooled
//! contract deployment; it intentionally exposes no custom storage, events, or
//! methods and never takes custody of funds.

use soroban_sdk::{contract, contractimpl, Env};

#[contract]
pub struct MuxLedgerContract;

#[contractimpl]
impl MuxLedgerContract {
    /// Runs once when the contract is deployed. The pooled contract holds no
    /// custom state; CAP-84 destinations and SAC events do the work.
    pub fn __constructor(_env: Env) {}
}

mod test;
