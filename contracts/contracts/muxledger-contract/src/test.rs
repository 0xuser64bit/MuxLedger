#![cfg(test)]

use super::*;
use soroban_sdk::Env;

#[test]
fn registers_contract_shell_without_product_interface() {
    let env = Env::default();

    let contract_id = env.register(MuxLedgerContract, ());

    assert_eq!(contract_id.to_string().len(), 56);
}
