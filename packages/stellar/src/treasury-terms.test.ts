import { Address, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';

import { decodeTreasuryTerms } from './index.js';

const ASSET = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const TREASURY = 'CBF2S5NQKKEKJJ2PO64PWBHQ6HKIFEADJFN7FDALO57KJCJPSIAHZ3Y2';
const ADMIN = 'GD66IDID76GFI3D7E3KQ4IKSZGA3YFQ764NGW4ULMN3JCM3RO4MPONIG';
const PAYOUT = 'GDAXKGRD73NZYUUHBEFH4FED7BLGDOQE5QL45E2NBQOQSCFDZ2AP422W';

const entry = (key: string[], val: xdr.ScVal): xdr.ScMapEntry =>
  new xdr.ScMapEntry({
    key: nativeToScVal(key, { type: key.map((_, i) => (i === 0 ? 'symbol' : 'address')) }),
    val,
  });
const address = (value: string): xdr.ScVal => new Address(value).toScVal();
const i128 = (value: bigint): xdr.ScVal => nativeToScVal(value, { type: 'i128' });

function instance(storage: xdr.ScMapEntry[] | null): xdr.ScVal {
  return xdr.ScVal.scvContractInstance(
    new xdr.ScContractInstance({
      executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
      storage,
    }),
  );
}

const OWNED = [entry(['Admin'], address(ADMIN)), entry(['SettlementAddress'], address(PAYOUT))];

describe('decodeTreasuryTerms', () => {
  it('reads the admin, payout address and reserve of the given asset', () => {
    const storage = [
      ...OWNED,
      entry(['Reserve', TREASURY], i128(1n)),
      entry(['Reserve', ASSET], i128(50_000_000n)),
    ];
    expect(decodeTreasuryTerms(instance(storage), ASSET)).toEqual({
      admin: ADMIN,
      settlementAddress: PAYOUT,
      reserveMinor: '50000000',
    });
  });

  it('reads a reserve that was never set as zero, like the contract', () => {
    expect(decodeTreasuryTerms(instance(OWNED), ASSET)).toMatchObject({ reserveMinor: '0' });
  });

  it.each([
    ['no storage', instance(null)],
    ['other storage', instance([entry(['Owner'], address(ADMIN))])],
    ['no payout address', instance(OWNED.slice(0, 1))],
    ['a negative reserve', instance([...OWNED, entry(['Reserve', ASSET], i128(-1n))])],
    ['a value that is not an instance', i128(1n)],
  ])('returns null for %s', (_label, value) => {
    expect(decodeTreasuryTerms(value, ASSET)).toBeNull();
  });
});
