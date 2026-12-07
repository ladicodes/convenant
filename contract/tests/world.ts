import { Keypair, PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import { marketAddresses, positionPda } from "../sdk";
import { Env, Ix, MarketTerms, TOKEN, defaultTerms } from "./helpers";

export interface User {
  kp: Keypair;
  token: PublicKey;
}

/** Fresh VM, test mint, funded creator and participants. Tracks every token account for conservation checks. */
export function world() {
  const env = new Env();
  const ix = new Ix(env);
  const mintAuth = env.wallet();
  const mint = env.createMint(mintAuth.publicKey);
  const tokenAccounts: PublicKey[] = [];
  let minted = 0n;

  const user = (funds: bigint): User => {
    const kp = env.wallet();
    const token = env.createTokenAccount(mint, kp.publicKey);
    tokenAccounts.push(token);
    if (funds > 0n) {
      env.mintTo(mint, token, mintAuth, funds);
      minted += funds;
    }
    return { kp, token };
  };

  const creator = user(1_000n * TOKEN);
  const [alice, bob, carol, mallory] = [
    user(100n * TOKEN),
    user(100n * TOKEN),
    user(100n * TOKEN),
    user(100n * TOKEN),
  ];

  const w = {
    env,
    ix,
    mint,
    mintAuth,
    creator,
    alice,
    bob,
    carol,
    mallory,
    user,
    tokenAccounts,
    minted: () => minted,
    /** Sum of every token account of this mint the test knows about, including both vaults. */
    trackedSupply: () => tokenAccounts.reduce((s, k) => s + env.balance(k), 0n),
  };
  return w;
}
export type World = ReturnType<typeof world>;

export async function createMarket(
  w: World,
  overrides: Partial<MarketTerms> = {}
) {
  const terms = { ...defaultTerms(w.env.now()), ...overrides };
  const addr = marketAddresses(
    w.creator.kp.publicKey,
    terms.marketId,
    w.env.program.programId
  );
  w.env.ok(
    [
      await w.ix.createMarket({
        creator: w.creator.kp.publicKey,
        mint: w.mint,
        creatorToken: w.creator.token,
        terms,
      }),
    ],
    [w.creator.kp]
  );
  w.tokenAccounts.push(addr.collateralVault, addr.guaranteeVault);
  return { terms, ...addr };
}
export type M = Awaited<ReturnType<typeof createMarket>>;

export const acquireIx = (w: World, m: M, u: User, quantity: bigint) =>
  w.ix.acquire({
    participant: u.kp.publicKey,
    market: m.market,
    mint: w.mint,
    vault: m.collateralVault,
    from: u.token,
    quantity,
  });
export const acquire = async (w: World, m: M, u: User, q: bigint) =>
  w.env.ok([await acquireIx(w, m, u, q)], [u.kp]);

export const redeemIx = (w: World, m: M, u: User) =>
  w.ix.redeem({
    owner: u.kp.publicKey,
    market: m.market,
    mint: w.mint,
    vault: m.collateralVault,
    to: u.token,
  });
export const claimIx = (w: World, m: M, u: User) =>
  w.ix.claim({
    owner: u.kp.publicKey,
    market: m.market,
    guarantee: m.guarantee,
    mint: w.mint,
    vault: m.guaranteeVault,
    to: u.token,
  });

export async function expireMarket(w: World, m: M) {
  w.env.setTime(m.terms.settlementDeadline);
  const caller = w.env.wallet();
  w.env.ok(
    [await w.ix.expire(caller.publicKey, m.market, m.guarantee)],
    [caller]
  );
}

export const pos = (w: World, m: M, u: User) =>
  positionPda(m.market, u.kp.publicKey, w.env.program.programId);
export const watchAll = (w: World, m: M, extra: PublicKey[] = []) => [
  m.market,
  m.guarantee,
  m.collateralVault,
  m.guaranteeVault,
  ...w.tokenAccounts,
  ...extra,
];

/** Vault-level accounting invariants that must hold after every successful step. */
export function assertInvariants(w: World, m: M) {
  const market = w.env.decode("market", m.market);
  const g = w.env.decode("guarantee", m.guarantee);
  const issued = BigInt(market.issuedSets.toString());
  const cost = BigInt(market.costPerSet.toString());
  expect(w.env.balance(m.collateralVault)).to.equal(
    issued * cost - BigInt(market.collateralRedeemed.toString())
  );
  expect(w.env.balance(m.guaranteeVault)).to.equal(
    BigInt(g.fundedReserve.toString()) -
      BigInt(g.totalClaimed.toString()) -
      BigInt(g.releasedAmount.toString())
  );
  expect(w.trackedSupply()).to.equal(w.minted());
}
