#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Events as _, MockAuth, MockAuthInvoke, MuxedAddress as _},
    token::StellarAssetClient,
    Event as _, IntoVal,
};

struct Fixture {
    env: Env,
    admin: Address,
    settlement: Address,
    asset: Address,
    treasury: Address,
}

impl Fixture {
    fn new() -> Self {
        let env = Env::default();
        let admin = Address::generate(&env);
        let settlement = Address::generate(&env);
        let asset = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let treasury = env.register(MuxLedgerTreasury, (&admin, &settlement));
        Self {
            env,
            admin,
            settlement,
            asset,
            treasury,
        }
    }

    fn client(&self) -> MuxLedgerTreasuryClient<'_> {
        MuxLedgerTreasuryClient::new(&self.env, &self.treasury)
    }

    fn token(&self) -> TokenClient<'_> {
        TokenClient::new(&self.env, &self.asset)
    }

    /// Pays a `W...` address on the treasury, then drops all mocked auth.
    fn deposit(&self, muxed_id: u64, amount: i128) {
        let payer = Address::generate(&self.env);
        self.env.mock_all_auths();
        StellarAssetClient::new(&self.env, &self.asset).mint(&payer, &amount);
        let destination = MuxedAddress::new(self.treasury.clone(), muxed_id);
        self.token().transfer(&payer, &destination, &amount);
        self.env.set_auths(&[]);
    }

    fn payment_ref(&self, byte: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[byte; 32])
    }
}

#[test]
fn every_deposit_address_funds_one_pool() {
    let f = Fixture::new();
    f.deposit(1, 500);
    f.deposit(u64::MAX, 250);
    assert_eq!(f.token().balance(&f.treasury), 750);
}

#[test]
fn anyone_can_settle_but_only_to_the_settlement_address() {
    let f = Fixture::new();
    f.deposit(1, 500);

    assert_eq!(f.client().settle(&f.asset), 500);
    assert_eq!(
        f.env
            .events()
            .all()
            .filter_by_contract(&f.treasury)
            .events()
            .last(),
        Some(
            &Settled {
                asset: f.asset.clone(),
                to: f.settlement.clone(),
                amount: 500,
            }
            .to_xdr(&f.env, &f.treasury)
        )
    );
    assert_eq!(f.env.auths(), []);
    assert_eq!(f.token().balance(&f.treasury), 0);
    assert_eq!(f.token().balance(&f.settlement), 500);
}

#[test]
fn settling_an_empty_treasury_fails() {
    let f = Fixture::new();
    assert_eq!(
        f.client().try_settle(&f.asset),
        Err(Ok(Error::NothingToSettle.into()))
    );
}

#[test]
fn settlement_leaves_the_reserve() {
    let f = Fixture::new();
    f.deposit(1, 500);
    f.env.mock_all_auths();
    f.client().set_reserve(&f.asset, &200);

    assert_eq!(f.client().settle(&f.asset), 300);
    assert_eq!(f.token().balance(&f.treasury), 200);
    assert_eq!(
        f.client().try_settle(&f.asset),
        Err(Ok(Error::NothingToSettle.into()))
    );
}

#[test]
fn a_payment_can_be_refunded_once() {
    let f = Fixture::new();
    f.deposit(1, 500);
    let payer = MuxedAddress::new(Address::generate(&f.env), 9);
    let reference = f.payment_ref(7);
    f.env.mock_all_auths();

    f.client().refund(&f.asset, &payer, &200, &reference);
    assert_eq!(f.token().balance(&payer.address()), 200);
    assert_eq!(f.client().refunded(&reference), Some(200));

    assert_eq!(
        f.client().try_refund(&f.asset, &payer, &200, &reference),
        Err(Ok(Error::AlreadyRefunded.into()))
    );
    assert_eq!(f.token().balance(&payer.address()), 200);
}

#[test]
fn a_failed_refund_can_be_retried() {
    let f = Fixture::new();
    f.deposit(1, 100);
    let payer = MuxedAddress::new(Address::generate(&f.env), 9);
    let reference = f.payment_ref(7);
    f.env.mock_all_auths();

    assert!(f
        .client()
        .try_refund(&f.asset, &payer, &101, &reference)
        .is_err());
    assert_eq!(f.client().refunded(&reference), None);
    f.client().refund(&f.asset, &payer, &100, &reference);
}

#[test]
fn refunds_must_be_positive() {
    let f = Fixture::new();
    f.deposit(1, 500);
    f.env.mock_all_auths();
    for amount in [0, -1] {
        assert_eq!(
            f.client().try_refund(
                &f.asset,
                MuxedAddress::generate(&f.env),
                &amount,
                &f.payment_ref(1)
            ),
            Err(Ok(Error::InvalidAmount.into()))
        );
    }
}

#[test]
fn a_stranger_cannot_use_admin_functions() {
    let f = Fixture::new();
    f.deposit(1, 500);
    let stranger = Address::generate(&f.env);
    let recipient = MuxedAddress::from(&stranger);
    let reference = f.payment_ref(1);

    let refund = MockAuthInvoke {
        contract: &f.treasury,
        fn_name: "refund",
        args: (&f.asset, &recipient, 500_i128, &reference).into_val(&f.env),
        sub_invokes: &[],
    };
    let signed_by_stranger = [MockAuth {
        address: &stranger,
        invoke: &refund,
    }];
    assert!(f
        .client()
        .mock_auths(&signed_by_stranger)
        .try_refund(&f.asset, &recipient, &500, &reference)
        .is_err());

    f.env.set_auths(&[]);
    assert!(f.client().try_set_settlement_address(&stranger).is_err());
    assert!(f.client().try_set_reserve(&f.asset, &1).is_err());
    assert!(f.client().try_propose_admin(&stranger).is_err());
    assert_eq!(f.client().settlement_address(), f.settlement);
    assert_eq!(f.token().balance(&f.treasury), 500);
}

#[test]
fn settlement_address_can_change_but_not_to_the_treasury() {
    let f = Fixture::new();
    f.env.mock_all_auths();
    let next = Address::generate(&f.env);
    f.client().set_settlement_address(&next);
    assert_eq!(f.client().settlement_address(), next);
    assert_eq!(
        f.client().try_set_settlement_address(&f.treasury),
        Err(Ok(Error::InvalidSettlementAddress.into()))
    );
}

#[test]
fn admin_changes_only_after_acceptance() {
    let f = Fixture::new();
    f.env.mock_all_auths();
    let next = Address::generate(&f.env);

    assert_eq!(
        f.client().try_accept_admin(),
        Err(Ok(Error::NoPendingAdmin.into()))
    );
    f.client().propose_admin(&next);
    assert_eq!(f.client().admin(), f.admin);

    f.client().accept_admin();
    assert_eq!(f.client().admin(), next);
    assert!(f.client().try_accept_admin().is_err());
}

#[test]
fn reserve_cannot_be_negative() {
    let f = Fixture::new();
    f.env.mock_all_auths();
    assert_eq!(
        f.client().try_set_reserve(&f.asset, &-1),
        Err(Ok(Error::InvalidAmount.into()))
    );
}
