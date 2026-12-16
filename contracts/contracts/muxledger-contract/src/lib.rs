#![no_std]

//! Foundation contract shell.
//!
//! This crate intentionally exposes no product interface, storage, events, or
//! authorization. It exists only to verify the Soroban SDK 30 / Protocol 30
//! toolchain until on-chain responsibilities are designed and reviewed.

use soroban_sdk::{contract, contractimpl, Env};

#[contract]
pub struct MuxLedgerContract;

#[contractimpl]
impl MuxLedgerContract {
    /// Runs once when the contract is deployed. The foundation shell holds no
    /// state; constructor arguments will be added with a reviewed design.
    pub fn __constructor(_env: Env) {}
}

mod test;
