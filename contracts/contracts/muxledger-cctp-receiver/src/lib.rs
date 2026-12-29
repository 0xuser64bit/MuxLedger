#![no_std]

//! Turns USDC sent from another chain into the payment of one invoice.
//!
//! Circle's CCTP burns USDC on the payer's chain and mints it on Stellar. It mints
//! to plain contract addresses only, and Circle's own forwarder cannot pay a
//! `W...` address. So the payer has the USDC minted to this contract and puts the
//! invoice's number in the message. [`receive`](MuxLedgerCctpReceiver::receive)
//! passes the money on to the treasury's `W...` address with that number, in the
//! same transaction.
//!
//! The treasury is fixed when the contract is deployed, and there is no admin.
//! Anyone may deliver a message, because the caller chooses neither the recipient
//! nor the amount.

use soroban_sdk::{
    address_payload::AddressPayload, contract, contractclient, contracterror, contractevent,
    contractimpl, contracttype, panic_with_error, token::TokenClient, Address, Bytes, BytesN, Env,
    MuxedAddress,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const INSTANCE_TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
const INSTANCE_TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;

// Where CCTP V2 puts things in a message, and in the burn that is its body.
const SOURCE_DOMAIN: u32 = 4;
const BODY: u32 = 148;
const BURN_TOKEN: u32 = BODY + 4;
const PAYER: u32 = BODY + 100;
const HOOK_DATA: u32 = BODY + 228;

#[contractclient(name = "MessageTransmitterClient")]
pub trait MessageTransmitter {
    fn receive_message(env: Env, caller: Address, message: Bytes, attestation: Bytes) -> bool;
}

#[contractclient(name = "TokenMessengerClient")]
pub trait TokenMessenger {
    fn get_local_token(env: Env, remote_domain: u32, remote_token: BytesN<32>) -> Option<Address>;
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// Too short to be a CCTP burn message.
    InvalidMessage = 1,
    /// Circle does not bring the burned token to Stellar.
    UnknownToken = 2,
    /// The message minted nothing to this contract.
    NothingReceived = 3,
    /// Only a contract can have an address for every invoice.
    InvalidTreasury = 4,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Treasury,
    MessageTransmitter,
    TokenMessenger,
}

/// A payment from another chain. The token's own transfer event names the
/// treasury, the invoice's number and the amount, but not who paid.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Received {
    #[topic]
    pub source_domain: u32,
    #[topic]
    pub payer: BytesN<32>,
    pub asset: Address,
    pub amount: i128,
    /// None when the message carries no readable number.
    pub number: Option<u64>,
}

#[contract]
pub struct MuxLedgerCctpReceiver;

#[contractimpl]
impl MuxLedgerCctpReceiver {
    /// `message_transmitter` and `token_messenger` are Circle's contracts.
    pub fn __constructor(
        env: Env,
        treasury: Address,
        message_transmitter: Address,
        token_messenger: Address,
    ) {
        // Fails now, not when the first payment has already been burned.
        with_number(&env, &treasury, 0);
        let storage = env.storage().instance();
        storage.set(&DataKey::Treasury, &treasury);
        storage.set(&DataKey::MessageTransmitter, &message_transmitter);
        storage.set(&DataKey::TokenMessenger, &token_messenger);
    }

    /// Delivers a message that Circle attested and returns the amount passed on.
    /// Circle's contract checks the attestation and that it is used once.
    pub fn receive(env: Env, message: Bytes, attestation: Bytes) -> i128 {
        extend_instance_ttl(&env);
        if message.len() < HOOK_DATA {
            panic_with_error!(&env, Error::InvalidMessage);
        }
        let source_domain = u32::from_be_bytes(read(&message, SOURCE_DOMAIN));
        let burned = BytesN::from_array(&env, &read(&message, BURN_TOKEN));
        let messenger = TokenMessengerClient::new(&env, &stored(&env, &DataKey::TokenMessenger));
        let Some(asset) = messenger.get_local_token(&source_domain, &burned) else {
            panic_with_error!(&env, Error::UnknownToken)
        };

        // The amount in the message is before Circle's fee and in other units. Only
        // what arrived counts, not what may have been here before.
        let token = TokenClient::new(&env, &asset);
        let this = env.current_contract_address();
        let before = token.balance(&this);
        MessageTransmitterClient::new(&env, &stored(&env, &DataKey::MessageTransmitter))
            .receive_message(&this, &message, &attestation);
        let amount = token.balance(&this) - before;
        if amount <= 0 {
            panic_with_error!(&env, Error::NothingReceived);
        }

        let number = number_in(&message);
        pass_on(&env, &token, number, amount);
        Received {
            source_domain,
            payer: BytesN::from_array(&env, &read(&message, PAYER)),
            asset,
            amount,
            number,
        }
        .publish(&env);
        amount
    }

    /// Passes on a balance that arrived without `receive`, for example because it
    /// was sent here by mistake. The treasury shows it as money without an owner.
    pub fn sweep(env: Env, asset: Address) -> i128 {
        extend_instance_ttl(&env);
        let token = TokenClient::new(&env, &asset);
        let amount = token.balance(&env.current_contract_address());
        if amount <= 0 {
            panic_with_error!(&env, Error::NothingReceived);
        }
        pass_on(&env, &token, None, amount);
        amount
    }

    pub fn treasury(env: Env) -> Address {
        stored(&env, &DataKey::Treasury)
    }
}

fn stored(env: &Env, key: &DataKey) -> Address {
    env.storage().instance().get(key).unwrap()
}

fn extend_instance_ttl(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND_TO);
}

fn pass_on(env: &Env, token: &TokenClient, number: Option<u64>, amount: i128) {
    let treasury = stored(env, &DataKey::Treasury);
    let to = match number {
        Some(number) => with_number(env, &treasury, number),
        None => treasury.into(),
    };
    token.transfer(&env.current_contract_address(), &to, &amount);
}

/// The network turns only the written form, `W...`, into an address with a number.
fn with_number(env: &Env, treasury: &Address, number: u64) -> MuxedAddress {
    let Some(AddressPayload::ContractIdHash(id)) = AddressPayload::from_address(treasury) else {
        panic_with_error!(env, Error::InvalidTreasury)
    };
    let written = stellar_strkey::MuxedContract {
        contract_id: id.to_array(),
        id: number,
    };
    MuxedAddress::from_str(env, &written.to_string())
}

/// The invoice's number is the whole hook data, as eight bytes. The USDC is already
/// burned when a message gets here, so a number that cannot be read must not stop
/// the money.
fn number_in(message: &Bytes) -> Option<u64> {
    (message.len() == HOOK_DATA + 8).then(|| u64::from_be_bytes(read(message, HOOK_DATA)))
}

fn read<const N: usize>(message: &Bytes, at: u32) -> [u8; N] {
    let mut out = [0; N];
    message.slice(at..at + N as u32).copy_into_slice(&mut out);
    out
}

mod test;
