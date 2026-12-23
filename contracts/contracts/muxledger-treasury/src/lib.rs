#![no_std]

//! Pooled treasury behind every MuxLedger deposit address.
//!
//! Payers send to CAP-84 `W...` addresses. Each one is this contract's ID plus
//! a `u64`, so the Stellar Asset Contract credits this contract and reports the
//! `u64` in its transfer event. Deposits need no code here. This contract
//! decides how money leaves:
//!
//! - [`settle`](MuxLedgerTreasury::settle) sweeps an asset to one stored
//!   address. Anyone may call it, because the caller chooses neither the
//!   recipient nor the amount. No online service has to hold a key that can
//!   redirect funds.
//! - [`refund`](MuxLedgerTreasury::refund) returns money to a payer. The admin
//!   authorizes it, and each payment can be refunded once.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenClient, Address, BytesN, Env, MuxedAddress,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const INSTANCE_TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
const INSTANCE_TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// Amounts and reserves must not be negative, and a refund must be positive.
    InvalidAmount = 1,
    /// The balance does not exceed the asset's reserve.
    NothingToSettle = 2,
    /// This payment was already refunded.
    AlreadyRefunded = 3,
    /// The treasury cannot settle to itself.
    InvalidSettlementAddress = 4,
    /// No admin transfer is waiting to be accepted.
    NoPendingAdmin = 5,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    PendingAdmin,
    SettlementAddress,
    Reserve(Address),
    Refunded(BytesN<32>),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settled {
    #[topic]
    pub asset: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Refunded {
    #[topic]
    pub asset: Address,
    #[topic]
    pub payment_ref: BytesN<32>,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SettlementAddressChanged {
    pub previous: Address,
    pub current: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReserveChanged {
    #[topic]
    pub asset: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AdminChanged {
    pub previous: Address,
    pub current: Address,
}

#[contract]
pub struct MuxLedgerTreasury;

#[contractimpl]
impl MuxLedgerTreasury {
    pub fn __constructor(env: Env, admin: Address, settlement_address: Address) {
        require_valid_settlement_address(&env, &settlement_address);
        let storage = env.storage().instance();
        storage.set(&DataKey::Admin, &admin);
        storage.set(&DataKey::SettlementAddress, &settlement_address);
    }

    /// Sends everything above the asset's reserve to the settlement address and
    /// returns the amount sent. Needs no authorization.
    pub fn settle(env: Env, asset: Address) -> i128 {
        extend_instance_ttl(&env);
        let token = TokenClient::new(&env, &asset);
        let treasury = env.current_contract_address();
        let amount = token.balance(&treasury) - Self::reserve(env.clone(), asset.clone());
        if amount <= 0 {
            panic_with_error!(&env, Error::NothingToSettle);
        }

        let to = Self::settlement_address(env.clone());
        token.transfer(&treasury, &to, &amount);
        Settled { asset, to, amount }.publish(&env);
        amount
    }

    /// Returns `amount` to a payer. `payment_ref` identifies the payment (the
    /// SHA-256 of its event ID) and can be used once.
    pub fn refund(
        env: Env,
        asset: Address,
        to: MuxedAddress,
        amount: i128,
        payment_ref: BytesN<32>,
    ) {
        require_admin(&env);
        if amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }

        // Archived persistent entries are restored, not forgotten, so an old
        // marker still blocks a second refund.
        let storage = env.storage().persistent();
        let key = DataKey::Refunded(payment_ref.clone());
        if storage.has(&key) {
            panic_with_error!(&env, Error::AlreadyRefunded);
        }
        storage.set(&key, &amount);

        TokenClient::new(&env, &asset).transfer(&env.current_contract_address(), &to, &amount);
        Refunded {
            asset,
            payment_ref,
            to: to.address(),
            amount,
        }
        .publish(&env);
    }

    /// Keeps `amount` of an asset in the treasury when settling, so refunds can
    /// be paid without a top-up.
    pub fn set_reserve(env: Env, asset: Address, amount: i128) {
        require_admin(&env);
        if amount < 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        env.storage()
            .instance()
            .set(&DataKey::Reserve(asset.clone()), &amount);
        ReserveChanged { asset, amount }.publish(&env);
    }

    pub fn set_settlement_address(env: Env, settlement_address: Address) {
        require_admin(&env);
        require_valid_settlement_address(&env, &settlement_address);
        let previous = Self::settlement_address(env.clone());
        env.storage()
            .instance()
            .set(&DataKey::SettlementAddress, &settlement_address);
        SettlementAddressChanged {
            previous,
            current: settlement_address,
        }
        .publish(&env);
    }

    /// Starts an admin transfer. It takes effect when the new admin accepts, so
    /// a mistyped address cannot lock the treasury.
    pub fn propose_admin(env: Env, new_admin: Address) {
        require_admin(&env);
        env.storage()
            .instance()
            .set(&DataKey::PendingAdmin, &new_admin);
    }

    pub fn accept_admin(env: Env) {
        let storage = env.storage().instance();
        let Some(current) = storage.get::<_, Address>(&DataKey::PendingAdmin) else {
            panic_with_error!(&env, Error::NoPendingAdmin)
        };
        current.require_auth();
        extend_instance_ttl(&env);

        let previous = Self::admin(env.clone());
        storage.set(&DataKey::Admin, &current);
        storage.remove(&DataKey::PendingAdmin);
        AdminChanged { previous, current }.publish(&env);
    }

    pub fn admin(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Admin).unwrap()
    }

    pub fn settlement_address(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&DataKey::SettlementAddress)
            .unwrap()
    }

    pub fn reserve(env: Env, asset: Address) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::Reserve(asset))
            .unwrap_or(0)
    }

    /// The amount refunded for a payment, if any.
    pub fn refunded(env: Env, payment_ref: BytesN<32>) -> Option<i128> {
        env.storage()
            .persistent()
            .get(&DataKey::Refunded(payment_ref))
    }
}

fn extend_instance_ttl(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND_TO);
}

fn require_admin(env: &Env) {
    MuxLedgerTreasury::admin(env.clone()).require_auth();
    extend_instance_ttl(env);
}

fn require_valid_settlement_address(env: &Env, address: &Address) {
    if *address == env.current_contract_address() {
        panic_with_error!(env, Error::InvalidSettlementAddress);
    }
}

mod test;
