#![cfg(test)]

use super::*;
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Events as _},
    token::StellarAssetClient,
    Event as _,
};

const BASE: u32 = 6;
const USDC_ON_BASE: [u8; 32] = [3; 32];
const PAYER_ON_BASE: [u8; 32] = [9; 32];

/// Stands in for both of Circle's contracts: mints what the message says to the
/// contract that delivers it, once per message, and takes `fee` first.
#[contract]
struct Circle;

#[contractimpl]
impl Circle {
    pub fn __constructor(env: Env, usdc: Address, fee: i128) {
        env.storage()
            .instance()
            .set(&symbol_short!("usdc"), &(usdc, fee));
    }

    pub fn receive_message(env: Env, caller: Address, message: Bytes, attestation: Bytes) -> bool {
        caller.require_auth();
        assert_eq!(attestation.len(), 65, "not attested");
        let storage = env.storage().instance();
        assert!(!storage.has(&message), "nonce already used");
        storage.set(&message, &true);
        let (usdc, fee): (Address, i128) = storage.get(&symbol_short!("usdc")).unwrap();
        let burned = u64::from_be_bytes(read(&message, BODY + 68 + 24)) as i128;
        let minted = (burned - fee) * 10;
        if minted > 0 {
            TokenClient::new(&env, &usdc).transfer(
                &env.current_contract_address(),
                &caller,
                &minted,
            );
        }
        true
    }

    pub fn get_local_token(env: Env, domain: u32, token: BytesN<32>) -> Option<Address> {
        let (usdc, _): (Address, i128) = env
            .storage()
            .instance()
            .get(&symbol_short!("usdc"))
            .unwrap();
        (domain == BASE && token.to_array() == USDC_ON_BASE).then_some(usdc)
    }
}

/// Holds money, as the treasury does.
#[contract]
struct Treasury;

#[contractimpl]
impl Treasury {}

struct Fixture {
    env: Env,
    usdc: Address,
    treasury: Address,
    receiver: Address,
}

impl Fixture {
    fn new(fee: i128) -> Self {
        let env = Env::default();
        let usdc = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let circle = env.register(Circle, (&usdc, fee));
        let treasury = env.register(Treasury, ());
        let receiver = env.register(MuxLedgerCctpReceiver, (&treasury, &circle, &circle));
        let f = Self {
            env,
            usdc,
            treasury,
            receiver,
        };
        f.mint(&circle, 1_000_000_000);
        f
    }

    fn mint(&self, to: &Address, amount: i128) {
        self.env.mock_all_auths();
        StellarAssetClient::new(&self.env, &self.usdc).mint(to, &amount);
        self.env.set_auths(&[]);
    }

    fn client(&self) -> MuxLedgerCctpReceiverClient<'_> {
        MuxLedgerCctpReceiverClient::new(&self.env, &self.receiver)
    }

    fn balance(&self, of: &Address) -> i128 {
        TokenClient::new(&self.env, &self.usdc).balance(of)
    }

    /// A burn on `domain` of `amount` in units of six decimals.
    fn message(&self, domain: u32, amount: u64, hook_data: &[u8]) -> Bytes {
        let mut message = [0; HOOK_DATA as usize];
        message[4..8].copy_from_slice(&domain.to_be_bytes());
        message[152..184].copy_from_slice(&USDC_ON_BASE);
        message[240..248].copy_from_slice(&amount.to_be_bytes());
        message[248..280].copy_from_slice(&PAYER_ON_BASE);
        let mut message = Bytes::from_array(&self.env, &message);
        message.extend_from_slice(hook_data);
        message
    }

    fn attestation(&self) -> Bytes {
        Bytes::from_array(&self.env, &[0; 65])
    }

    /// The number in the token's last transfer event, which is what the worker reads.
    fn credited(&self) -> Option<u64> {
        let events = self.env.events().all().filter_by_contract(&self.usdc);
        let last = events.events().last().unwrap().clone();
        let soroban_sdk::xdr::ContractEventBody::V0(body) = last.body;
        match body.data {
            soroban_sdk::xdr::ScVal::Map(Some(map)) => {
                map.iter().find_map(|entry| match (&entry.key, &entry.val) {
                    (soroban_sdk::xdr::ScVal::Symbol(key), soroban_sdk::xdr::ScVal::U64(id))
                        if key.0.as_slice() == b"to_muxed_id" =>
                    {
                        Some(*id)
                    }
                    _ => None,
                })
            }
            _ => None,
        }
    }
}

#[test]
fn a_burn_on_base_pays_the_invoice_it_names() {
    let f = Fixture::new(0);
    // Larger than a signed 64-bit number, as half of all invoice numbers are.
    let number = u64::MAX - 7;
    let message = f.message(BASE, 25_000_000, &number.to_be_bytes());

    // Nobody signs: a stranger may deliver it.
    let amount = f.client().receive(&message, &f.attestation());

    assert_eq!(f.credited(), Some(number));
    assert_eq!(
        f.env
            .events()
            .all()
            .filter_by_contract(&f.receiver)
            .events()
            .last(),
        Some(
            &Received {
                source_domain: BASE,
                payer: BytesN::from_array(&f.env, &PAYER_ON_BASE),
                asset: f.usdc.clone(),
                amount: 250_000_000,
                number: Some(number),
            }
            .to_xdr(&f.env, &f.receiver)
        )
    );
    assert_eq!(amount, 250_000_000);
    assert_eq!(f.balance(&f.treasury), 250_000_000);
    assert_eq!(f.balance(&f.receiver), 0);
}

#[test]
fn the_invoice_gets_what_arrived_after_circles_fee() {
    let f = Fixture::new(3_250);
    let message = f.message(BASE, 25_003_250, &7u64.to_be_bytes());
    assert_eq!(f.client().receive(&message, &f.attestation()), 250_000_000);
    assert_eq!(f.balance(&f.treasury), 250_000_000);
}

#[test]
fn money_without_a_readable_number_still_reaches_the_treasury() {
    for hook_data in [&[][..], &[1; 7], &[1; 9]] {
        let f = Fixture::new(0);
        let message = f.message(BASE, 1_000_000, hook_data);
        f.client().receive(&message, &f.attestation());
        assert_eq!(f.credited(), None);
        assert_eq!(f.balance(&f.treasury), 10_000_000);
    }
}

#[test]
fn a_message_counts_once_and_needs_circles_attestation() {
    let f = Fixture::new(0);
    let message = f.message(BASE, 1_000_000, &7u64.to_be_bytes());
    let unsigned = Bytes::new(&f.env);
    assert!(f.client().try_receive(&message, &unsigned).is_err());
    f.client().receive(&message, &f.attestation());
    assert!(f.client().try_receive(&message, &f.attestation()).is_err());
    assert_eq!(f.balance(&f.treasury), 10_000_000);
}

#[test]
fn money_that_was_here_before_is_not_added_to_an_invoice() {
    let f = Fixture::new(0);
    f.mint(&f.receiver, 777);
    let message = f.message(BASE, 1_000_000, &7u64.to_be_bytes());
    assert_eq!(f.client().receive(&message, &f.attestation()), 10_000_000);
    assert_eq!(f.balance(&f.receiver), 777);

    assert_eq!(f.client().sweep(&f.usdc), 777);
    assert_eq!(f.credited(), None);
    assert_eq!(f.balance(&f.treasury), 10_000_777);
    assert_eq!(
        f.client().try_sweep(&f.usdc),
        Err(Ok(Error::NothingReceived.into()))
    );
}

#[test]
fn refuses_what_is_not_a_payment() {
    let f = Fixture::new(0);
    let number = 7u64.to_be_bytes();
    let refused = |message: Bytes| f.client().try_receive(&message, &f.attestation());

    let short = f.message(BASE, 1, &[]).slice(..HOOK_DATA - 1);
    assert_eq!(refused(short), Err(Ok(Error::InvalidMessage.into())));
    // The token of another chain.
    let foreign = f.message(BASE + 1, 1, &number);
    assert_eq!(refused(foreign), Err(Ok(Error::UnknownToken.into())));
    let empty = f.message(BASE, 0, &number);
    assert_eq!(refused(empty), Err(Ok(Error::NothingReceived.into())));
}

#[test]
fn knows_its_treasury() {
    let f = Fixture::new(0);
    assert_eq!(f.client().treasury(), f.treasury);
}

#[test]
#[should_panic(expected = "Error(Contract, #4)")]
fn the_treasury_must_be_a_contract() {
    let env = Env::default();
    let account = Address::from_str(
        &env,
        "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    );
    env.register(MuxLedgerCctpReceiver, (&account, &account, &account));
}
