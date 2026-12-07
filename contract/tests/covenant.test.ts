import { createTransferCheckedInstruction } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import { LangErrorCode } from "@anchor-lang/core";
import {
  benefitAmount,
  expiryRefund,
  marketAddresses,
  positionPda,
  requiredReserve,
} from "../sdk";
import {
  DECIMALS,
  ERR,
  Env,
  Ix,
  MarketTerms,
  TOKEN,
  TOKEN_2022_PROGRAM_ID,
  defaultTerms,
} from "./helpers";

import {
  User,
  World,
  M,
  world,
  createMarket,
  acquireIx,
  acquire,
  redeemIx,
  claimIx,
  expireMarket,
  pos,
  watchAll,
  assertInvariants,
} from "./world";

const L = LangErrorCode;

describe("create_market", () => {
  it("creates market, guarantee and PDA vaults and funds the exact reserve atomically", async () => {
    const w = world();
    const creatorBefore = w.env.balance(w.creator.token);
    const m = await createMarket(w);

    const market = w.env.decode("market", m.market);
    const g = w.env.decode("guarantee", m.guarantee);
    const R = requiredReserve(100n, TOKEN / 10n);
    expect(R).to.equal(20n * TOKEN);
    expect(w.env.balance(m.guaranteeVault)).to.equal(R);
    expect(w.env.balance(m.collateralVault)).to.equal(0n);
    expect(creatorBefore - w.env.balance(w.creator.token)).to.equal(R);

    expect(market.creator.toBase58()).to.equal(
      w.creator.kp.publicKey.toBase58()
    );
    expect(market.collateralMint.toBase58()).to.equal(w.mint.toBase58());
    expect(market.collateralVault.toBase58()).to.equal(
      m.collateralVault.toBase58()
    );
    expect(market.guarantee.toBase58()).to.equal(m.guarantee.toBase58());
    expect(market.status).to.deep.equal({ open: {} });
    expect(market.outcome).to.deep.equal({ undecided: {} });
    expect(market.issuedSets.toString()).to.equal("0");
    expect(g.status).to.deep.equal({ active: {} });
    expect(g.requiredReserve.toString()).to.equal(R.toString());
    expect(g.fundedReserve.toString()).to.equal(R.toString());
    expect(g.vault.toBase58()).to.equal(m.guaranteeVault.toBase58());

    // Vault authorities are program PDAs, separate for each vault.
    expect(w.env.tokenOwner(m.collateralVault).toBase58()).to.equal(
      m.market.toBase58()
    );
    expect(w.env.tokenOwner(m.guaranteeVault).toBase58()).to.equal(
      m.guarantee.toBase58()
    );
    assertInvariants(w, m);
  });

  it("rejects an incorrect stated reserve (under and over) with no state change", async () => {
    const w = world();
    const t = defaultTerms(w.env.now());
    const addr = marketAddresses(
      w.creator.kp.publicKey,
      t.marketId,
      w.env.program.programId
    );
    for (const expectedReserve of [
      t.expectedReserve - 1n,
      t.expectedReserve + 1n,
      0n,
    ]) {
      const i = await w.ix.createMarket({
        creator: w.creator.kp.publicKey,
        mint: w.mint,
        creatorToken: w.creator.token,
        terms: { ...t, expectedReserve },
      });
      w.env.fail([i], [w.creator.kp], ERR.IncorrectReserveAmount, [
        w.creator.token,
        addr.market,
        addr.guaranteeVault,
      ]);
    }
    expect(w.env.exists(addr.market)).to.equal(false);
  });

  it("rejects insufficient creator funding", async () => {
    const w = world();
    const poor = w.user(20n * TOKEN - 1n);
    const t = defaultTerms(w.env.now());
    const addr = marketAddresses(
      poor.kp.publicKey,
      t.marketId,
      w.env.program.programId
    );
    const i = await w.ix.createMarket({
      creator: poor.kp.publicKey,
      mint: w.mint,
      creatorToken: poor.token,
      terms: t,
    });
    w.env.fail([i], [poor.kp], ERR.InsufficientCreatorFunds, [
      poor.token,
      addr.market,
    ]);
    expect(w.env.exists(addr.market)).to.equal(false);
  });

  it("rejects invalid arithmetic and timing parameters", async () => {
    const w = world();
    const now = w.env.now();
    const base = defaultTerms(now);
    const cases: [Partial<MarketTerms>, string][] = [
      [{ costPerSet: 0n }, "InvalidCostPerSet"],
      [{ costPerSet: 1_000_001n }, "CostPerSetNotEven"],
      [{ maxSets: 0n, expectedReserve: 0n }, "InvalidMaxSets"],
      [{ benefitPerUnit: 0n, expectedReserve: 0n }, "InvalidBenefitPerUnit"],
      [{ thresholdPrice: 0n }, "InvalidThresholdPrice"],
      [{ thresholdPrice: -1n }, "InvalidThresholdPrice"],
      [{ thresholdExpo: 1 }, "InvalidThresholdExpo"],
      [{ thresholdExpo: -19 }, "InvalidThresholdExpo"],
      [{ maxConfidenceBps: 0 }, "InvalidConfidenceBound"],
      [{ maxConfidenceBps: 10_001 }, "InvalidConfidenceBound"],
      [
        { participationCutoff: now, observationStart: now },
        "CutoffNotInFuture",
      ],
      [
        { participationCutoff: now - 1n, observationStart: now },
        "CutoffNotInFuture",
      ],
      [{ observationStart: base.participationCutoff - 1n }, "InvalidTimeline"],
      [{ observationEnd: base.observationStart }, "InvalidTimeline"],
      [{ settlementDeadline: base.observationEnd - 1n }, "InvalidTimeline"],
    ];
    for (const [o, name] of cases) {
      const terms = { ...base, ...o };
      const addr = marketAddresses(
        w.creator.kp.publicKey,
        terms.marketId,
        w.env.program.programId
      );
      const i = await w.ix.createMarket({
        creator: w.creator.kp.publicKey,
        mint: w.mint,
        creatorToken: w.creator.token,
        terms,
      });
      w.env.fail([i], [w.creator.kp], ERR[name], [
        w.creator.token,
        addr.market,
      ]);
    }
  });

  it("rejects u64 overflow in reserve and capacity collateral", async () => {
    const w = world();
    const base = defaultTerms(w.env.now());
    const MAX = 2n ** 64n - 1n;
    for (const o of [
      { maxSets: MAX, benefitPerUnit: 1n, expectedReserve: 0n }, // 2*N*B > u64
      {
        maxSets: MAX / 2n,
        costPerSet: 4n,
        benefitPerUnit: 1n,
        expectedReserve: MAX - 1n,
      }, // N*C > u64
    ]) {
      const i = await w.ix.createMarket({
        creator: w.creator.kp.publicKey,
        mint: w.mint,
        creatorToken: w.creator.token,
        terms: { ...base, ...o },
      });
      w.env.fail([i], [w.creator.kp], ERR.ArithmeticOverflow, [
        w.creator.token,
      ]);
    }
  });

  it("rejects a Token-2022 mint, a wrong-mint funding account and a duplicate market id", async () => {
    const w = world();
    const t = defaultTerms(w.env.now());
    const mint22 = w.env.createMint(
      w.mintAuth.publicKey,
      TOKEN_2022_PROGRAM_ID
    );
    const acct22 = w.env.createTokenAccount(
      mint22,
      w.creator.kp.publicKey,
      TOKEN_2022_PROGRAM_ID
    );
    w.env.mintTo(
      mint22,
      acct22,
      w.mintAuth,
      100n * TOKEN,
      TOKEN_2022_PROGRAM_ID
    );
    const i22 = await w.ix.createMarket({
      creator: w.creator.kp.publicKey,
      mint: mint22,
      creatorToken: acct22,
      terms: t,
    });
    w.env.fail([i22], [w.creator.kp], L.AccountOwnedByWrongProgram, [acct22]);

    const otherMint = w.env.createMint(w.mintAuth.publicKey);
    const otherAcct = w.env.createTokenAccount(
      otherMint,
      w.creator.kp.publicKey
    );
    w.env.mintTo(otherMint, otherAcct, w.mintAuth, 100n * TOKEN);
    const iWrong = await w.ix.createMarket({
      creator: w.creator.kp.publicKey,
      mint: w.mint,
      creatorToken: otherAcct,
      terms: t,
    });
    w.env.fail([iWrong], [w.creator.kp], L.ConstraintTokenMint, [
      otherAcct,
      w.creator.token,
    ]);

    // Funding from someone else's token account is rejected by the authority constraint.
    const iSteal = await w.ix.createMarket({
      creator: w.creator.kp.publicKey,
      mint: w.mint,
      creatorToken: w.alice.token,
      terms: t,
    });
    w.env.fail([iSteal], [w.creator.kp], L.ConstraintTokenOwner, [
      w.alice.token,
    ]);

    // A market address not derived from (creator, market_id) is rejected.
    const iPda = await w.ix.createMarket({
      creator: w.creator.kp.publicKey,
      mint: w.mint,
      creatorToken: w.creator.token,
      terms: t,
      market: marketAddresses(
        w.creator.kp.publicKey,
        99n,
        w.env.program.programId
      ).market,
    });
    w.env.fail([iPda], [w.creator.kp], L.ConstraintSeeds, [w.creator.token]);

    const m = await createMarket(w);
    const iDup = await w.ix.createMarket({
      creator: w.creator.kp.publicKey,
      mint: w.mint,
      creatorToken: w.creator.token,
      terms: t,
    });
    w.env.fail([iDup], [w.creator.kp], "already in use", watchAll(w, m));
  });
});

describe("acquire_sets", () => {
  it("one participant: transfers C x q and records q YES + q NO", async () => {
    const w = world();
    const m = await createMarket(w);
    const before = w.env.balance(w.alice.token);
    await acquire(w, m, w.alice, 10n);
    expect(before - w.env.balance(w.alice.token)).to.equal(10n * TOKEN);
    expect(w.env.balance(m.collateralVault)).to.equal(10n * TOKEN);
    const p = w.env.decode("position", pos(w, m, w.alice));
    expect(p.owner.toBase58()).to.equal(w.alice.kp.publicKey.toBase58());
    expect(p.market.toBase58()).to.equal(m.market.toBase58());
    expect(p.yesUnits.toString()).to.equal("10");
    expect(p.noUnits.toString()).to.equal("10");
    expect(p.collateralDeposited.toString()).to.equal((10n * TOKEN).toString());
    expect(w.env.decode("market", m.market).issuedSets.toString()).to.equal(
      "10"
    );
    assertInvariants(w, m);
  });

  it("multiple participants and repeated acquisitions accumulate in independent positions", async () => {
    const w = world();
    const m = await createMarket(w);
    await acquire(w, m, w.alice, 3n);
    await acquire(w, m, w.bob, 5n);
    await acquire(w, m, w.alice, 4n);
    await acquire(w, m, w.alice, 1n);
    const a = w.env.decode("position", pos(w, m, w.alice));
    const b = w.env.decode("position", pos(w, m, w.bob));
    expect([a.yesUnits.toString(), a.noUnits.toString()]).to.deep.equal([
      "8",
      "8",
    ]);
    expect([b.yesUnits.toString(), b.noUnits.toString()]).to.deep.equal([
      "5",
      "5",
    ]);
    expect(w.env.decode("market", m.market).issuedSets.toString()).to.equal(
      "13"
    );
    assertInvariants(w, m);
  });

  it("enforces capacity exactly, zero quantity and u64 overflow", async () => {
    const w = world();
    const m = await createMarket(w, {
      maxSets: 10n,
      expectedReserve: requiredReserve(10n, TOKEN / 10n),
    });
    await acquire(w, m, w.alice, 6n);
    w.env.fail(
      [await acquireIx(w, m, w.bob, 5n)],
      [w.bob.kp],
      ERR.CapacityExceeded,
      watchAll(w, m, [pos(w, m, w.bob)])
    );
    w.env.fail(
      [await acquireIx(w, m, w.alice, 0n)],
      [w.alice.kp],
      ERR.ZeroQuantity,
      watchAll(w, m, [pos(w, m, w.alice)])
    );
    w.env.fail(
      [await acquireIx(w, m, w.alice, 2n ** 64n - 1n)],
      [w.alice.kp],
      ERR.ArithmeticOverflow,
      watchAll(w, m, [pos(w, m, w.alice)])
    );
    await acquire(w, m, w.bob, 4n); // fills to exactly max
    w.env.fail(
      [await acquireIx(w, m, w.carol, 1n)],
      [w.carol.kp],
      ERR.CapacityExceeded,
      watchAll(w, m)
    );
    expect(w.env.decode("market", m.market).issuedSets.toString()).to.equal(
      "10"
    );
    assertInvariants(w, m);
  });

  it("rejects insufficient participant balance", async () => {
    const w = world();
    const m = await createMarket(w);
    const poor = w.user(TOKEN - 1n);
    w.env.fail(
      [await acquireIx(w, m, poor, 1n)],
      [poor.kp],
      ERR.InsufficientParticipantFunds,
      watchAll(w, m, [pos(w, m, poor)])
    );
  });

  it("rejects acquisition exactly at and after the participation cutoff (derived LOCKED)", async () => {
    const w = world();
    const m = await createMarket(w);
    w.env.setTime(m.terms.participationCutoff - 1n);
    await acquire(w, m, w.alice, 1n);
    w.env.setTime(m.terms.participationCutoff);
    w.env.fail(
      [await acquireIx(w, m, w.bob, 1n)],
      [w.bob.kp],
      ERR.ParticipationClosed,
      watchAll(w, m, [pos(w, m, w.bob)])
    );
    w.env.setTime(m.terms.participationCutoff + 1_000n);
    w.env.fail(
      [await acquireIx(w, m, w.alice, 1n)],
      [w.alice.kp],
      ERR.ParticipationClosed,
      watchAll(w, m, [pos(w, m, w.alice)])
    );
  });

  it("rejects wrong mint, substituted vault, foreign token account and wrong position PDA", async () => {
    const w = world();
    const m = await createMarket(w);
    const otherMint = w.env.createMint(w.mintAuth.publicKey);
    const otherAcct = w.env.createTokenAccount(otherMint, w.alice.kp.publicKey);
    w.env.mintTo(otherMint, otherAcct, w.mintAuth, 100n * TOKEN);
    const base = {
      participant: w.alice.kp.publicKey,
      market: m.market,
      mint: w.mint,
      vault: m.collateralVault,
      from: w.alice.token,
      quantity: 1n,
    };
    const watch = watchAll(w, m, [pos(w, m, w.alice), otherAcct]);

    w.env.fail(
      [await w.ix.acquire({ ...base, mint: otherMint, from: otherAcct })],
      [w.alice.kp],
      L.ConstraintHasOne,
      watch
    );
    w.env.fail(
      [await w.ix.acquire({ ...base, from: otherAcct })],
      [w.alice.kp],
      L.ConstraintTokenMint,
      watch
    );
    const attackerVault = w.env.createTokenAccount(
      w.mint,
      w.mallory.kp.publicKey
    );
    w.env.fail(
      [await w.ix.acquire({ ...base, vault: attackerVault })],
      [w.alice.kp],
      L.ConstraintHasOne,
      watch
    );
    w.env.fail(
      [await w.ix.acquire({ ...base, vault: m.guaranteeVault })],
      [w.alice.kp],
      L.ConstraintHasOne,
      watch
    );
    w.env.fail(
      [await w.ix.acquire({ ...base, from: w.bob.token })],
      [w.alice.kp],
      L.ConstraintTokenOwner,
      [...watch, w.bob.token]
    );
    w.env.fail(
      [await w.ix.acquire({ ...base, position: pos(w, m, w.bob) })],
      [w.alice.kp],
      L.ConstraintSeeds,
      watch
    );
  });
});

describe("expire", () => {
  it("rejects early expiry, succeeds exactly at the deadline (permissionless) and rejects repeats", async () => {
    const w = world();
    const m = await createMarket(w);
    await acquire(w, m, w.alice, 2n);
    const stranger = w.env.wallet();

    w.env.setTime(m.terms.settlementDeadline - 1n);
    w.env.fail(
      [await w.ix.expire(stranger.publicKey, m.market, m.guarantee)],
      [stranger],
      ERR.DeadlineNotReached,
      watchAll(w, m)
    );

    w.env.setTime(m.terms.settlementDeadline);
    w.env.ok(
      [await w.ix.expire(stranger.publicKey, m.market, m.guarantee)],
      [stranger]
    );
    const market = w.env.decode("market", m.market);
    const g = w.env.decode("guarantee", m.guarantee);
    expect(market.status).to.deep.equal({ expired: {} });
    expect(market.expiredAt.toString()).to.equal(
      m.terms.settlementDeadline.toString()
    );
    expect(g.status).to.deep.equal({ triggered: {} });
    expect(g.triggeredAt.toString()).to.equal(
      m.terms.settlementDeadline.toString()
    );

    w.env.setTime(m.terms.settlementDeadline + 10n);
    w.env.fail(
      [await w.ix.expire(w.creator.kp.publicKey, m.market, m.guarantee)],
      [w.creator.kp],
      ERR.MarketAlreadyExpired,
      watchAll(w, m)
    );
    w.env.fail(
      [await acquireIx(w, m, w.bob, 1n)],
      [w.bob.kp],
      ERR.MarketNotOpen,
      watchAll(w, m, [pos(w, m, w.bob)])
    );
    assertInvariants(w, m);
  });

  it("rejects a guarantee belonging to another market", async () => {
    const w = world();
    const m1 = await createMarket(w);
    const m2 = await createMarket(w, { marketId: 2n });
    w.env.setTime(m1.terms.settlementDeadline);
    w.env.fail(
      [await w.ix.expire(w.mallory.kp.publicKey, m1.market, m2.guarantee)],
      [w.mallory.kp],
      L.ConstraintHasOne,
      [...watchAll(w, m1), m2.market, m2.guarantee]
    );
  });

  it("zero-participant market expires; non-holders have no claim path", async () => {
    const w = world();
    const m = await createMarket(w);
    await expireMarket(w, m);
    expect(w.env.balance(m.guaranteeVault)).to.equal(20n * TOKEN);
    w.env.fail(
      [await claimIx(w, m, w.creator)],
      [w.creator.kp],
      L.AccountNotInitialized,
      watchAll(w, m)
    );
    assertInvariants(w, m);
  });
});

describe("redeem and claim_benefit (expired path)", () => {
  async function expiredMarket() {
    const w = world();
    const m = await createMarket(w);
    await acquire(w, m, w.alice, 10n);
    await acquire(w, m, w.bob, 7n);
    await acquire(w, m, w.carol, 2n);
    await acquire(w, m, w.carol, 3n);
    return { w, m };
  }

  it("rejects redeem and claim before the market is terminal", async () => {
    const { w, m } = await expiredMarket();
    w.env.fail(
      [await redeemIx(w, m, w.alice)],
      [w.alice.kp],
      ERR.MarketNotTerminal,
      watchAll(w, m, [pos(w, m, w.alice)])
    );
    w.env.fail(
      [await claimIx(w, m, w.alice)],
      [w.alice.kp],
      ERR.MarketNotExpired,
      watchAll(w, m, [pos(w, m, w.alice)])
    );
    w.env.setTime(m.terms.settlementDeadline); // deadline reached but nobody expired yet
    w.env.fail(
      [await claimIx(w, m, w.alice)],
      [w.alice.kp],
      ERR.MarketNotExpired,
      watchAll(w, m, [pos(w, m, w.alice)])
    );
  });

  it("redeem-then-claim, claim-then-redeem, duplicates rejected, both vaults conserve funds", async () => {
    const { w, m } = await expiredMarket();
    await expireMarket(w, m);
    const C = TOKEN;
    const B = TOKEN / 10n;

    // Alice: redeem first, then claim.
    let bal = w.env.balance(w.alice.token);
    w.env.ok([await redeemIx(w, m, w.alice)], [w.alice.kp]);
    expect(w.env.balance(w.alice.token) - bal)
      .to.equal(expiryRefund(10n, 10n, C))
      .and.to.equal(10n * TOKEN);
    let p = w.env.decode("position", pos(w, m, w.alice));
    expect(p.collateralRedeemed).to.equal(true);
    expect(p.compensationClaimed).to.equal(false);
    expect(p.yesUnits.toString()).to.equal("10"); // entitlement preserved after redemption
    assertInvariants(w, m);

    bal = w.env.balance(w.alice.token);
    w.env.ok([await claimIx(w, m, w.alice)], [w.alice.kp]);
    expect(w.env.balance(w.alice.token) - bal)
      .to.equal(benefitAmount(10n, 10n, B))
      .and.to.equal(2n * TOKEN);
    assertInvariants(w, m);

    // Bob: claim first, then redeem.
    bal = w.env.balance(w.bob.token);
    w.env.ok([await claimIx(w, m, w.bob)], [w.bob.kp]);
    expect(w.env.balance(w.bob.token) - bal).to.equal(14n * B);
    w.env.ok([await redeemIx(w, m, w.bob)], [w.bob.kp]);
    expect(w.env.balance(w.bob.token) - bal).to.equal(14n * B + 7n * C);
    p = w.env.decode("position", pos(w, m, w.bob));
    expect([p.collateralRedeemed, p.compensationClaimed]).to.deep.equal([
      true,
      true,
    ]);
    assertInvariants(w, m);

    // Duplicates are rejected and change nothing.
    for (const u of [w.alice, w.bob]) {
      w.env.fail(
        [await redeemIx(w, m, u)],
        [u.kp],
        ERR.AlreadyRedeemed,
        watchAll(w, m, [pos(w, m, u)])
      );
      w.env.fail(
        [await claimIx(w, m, u)],
        [u.kp],
        ERR.BenefitAlreadyClaimed,
        watchAll(w, m, [pos(w, m, u)])
      );
    }
    // Duplicate within one transaction is also rejected atomically.
    w.env.fail(
      [await claimIx(w, m, w.carol), await claimIx(w, m, w.carol)],
      [w.carol.kp],
      ERR.BenefitAlreadyClaimed,
      watchAll(w, m, [pos(w, m, w.carol)])
    );

    // Carol (two acquisitions) claims and redeems in one transaction.
    w.env.ok(
      [await claimIx(w, m, w.carol), await redeemIx(w, m, w.carol)],
      [w.carol.kp]
    );

    const market = w.env.decode("market", m.market);
    const g = w.env.decode("guarantee", m.guarantee);
    const issued = 22n;
    expect(market.issuedSets.toString()).to.equal(issued.toString());
    // Collateral vault fully refunded; guarantee paid exactly 2 x issued x B, remainder locked.
    expect(w.env.balance(m.collateralVault)).to.equal(0n);
    expect(market.collateralRedeemed.toString()).to.equal(
      (issued * C).toString()
    );
    expect(g.totalClaimed.toString()).to.equal((2n * issued * B).toString());
    expect(w.env.balance(m.guaranteeVault)).to.equal(
      20n * TOKEN - 2n * issued * B
    );
    assertInvariants(w, m);
  });

  it("rejects unauthorized claims: wrong signer, missing signature, foreign destination", async () => {
    const { w, m } = await expiredMarket();
    await expireMarket(w, m);
    const watch = watchAll(w, m, [pos(w, m, w.alice), pos(w, m, w.mallory)]);

    // Mallory signs but references Alice's position: PDA derived from signer does not match.
    for (const make of [claimIx, redeemIx]) {
      const i = await (make === claimIx
        ? w.ix.claim({
            owner: w.mallory.kp.publicKey,
            market: m.market,
            guarantee: m.guarantee,
            mint: w.mint,
            vault: m.guaranteeVault,
            to: w.mallory.token,
            position: pos(w, m, w.alice),
          })
        : w.ix.redeem({
            owner: w.mallory.kp.publicKey,
            market: m.market,
            mint: w.mint,
            vault: m.collateralVault,
            to: w.mallory.token,
            position: pos(w, m, w.alice),
          }));
      w.env.fail([i], [w.mallory.kp], L.ConstraintSeeds, watch);
    }
    // Mallory has no position of her own.
    w.env.fail(
      [await claimIx(w, m, w.mallory)],
      [w.mallory.kp],
      L.AccountNotInitialized,
      watch
    );
    w.env.fail(
      [await redeemIx(w, m, w.mallory)],
      [w.mallory.kp],
      L.AccountNotInitialized,
      watch
    );

    // Alice listed as owner without her signature.
    for (const i of [
      await claimIx(w, m, w.alice),
      await redeemIx(w, m, w.alice),
    ]) {
      i.keys.forEach((k) => {
        if (k.pubkey.equals(w.alice.kp.publicKey)) k.isSigner = false;
      });
      w.env.fail([i], [w.mallory.kp], L.AccountNotSigner, watch);
    }

    // Alice signs but routes funds to Mallory's token account.
    const toMallory = await w.ix.claim({
      owner: w.alice.kp.publicKey,
      market: m.market,
      guarantee: m.guarantee,
      mint: w.mint,
      vault: m.guaranteeVault,
      to: w.mallory.token,
    });
    w.env.fail([toMallory], [w.alice.kp], L.ConstraintTokenOwner, watch);
  });

  it("rejects substituted vaults, wrong mint and cross-market guarantee", async () => {
    const { w, m } = await expiredMarket();
    const m2 = await createMarket(w, { marketId: 2n });
    await expireMarket(w, m);
    const a = w.alice;
    const watch = watchAll(w, m, [
      pos(w, m, a),
      m2.guaranteeVault,
      m2.guarantee,
    ]);
    const claimBase = {
      owner: a.kp.publicKey,
      market: m.market,
      guarantee: m.guarantee,
      mint: w.mint,
      vault: m.guaranteeVault,
      to: a.token,
    };
    const redeemBase = {
      owner: a.kp.publicKey,
      market: m.market,
      mint: w.mint,
      vault: m.collateralVault,
      to: a.token,
    };

    // Pay compensation out of the collateral vault / another market's guarantee vault.
    w.env.fail(
      [await w.ix.claim({ ...claimBase, vault: m.collateralVault })],
      [a.kp],
      L.ConstraintSeeds,
      watch
    );
    w.env.fail(
      [await w.ix.claim({ ...claimBase, vault: m2.guaranteeVault })],
      [a.kp],
      L.ConstraintSeeds,
      watch
    );
    w.env.fail(
      [
        await w.ix.claim({
          ...claimBase,
          guarantee: m2.guarantee,
          vault: m2.guaranteeVault,
        }),
      ],
      [a.kp],
      L.ConstraintHasOne,
      watch
    );
    // Redeem collateral out of the guarantee vault.
    w.env.fail(
      [await w.ix.redeem({ ...redeemBase, vault: m.guaranteeVault })],
      [a.kp],
      L.ConstraintHasOne,
      watch
    );

    const otherMint = w.env.createMint(w.mintAuth.publicKey);
    const otherAcct = w.env.createTokenAccount(otherMint, a.kp.publicKey);
    w.env.fail(
      [await w.ix.redeem({ ...redeemBase, mint: otherMint, to: otherAcct })],
      [a.kp],
      L.ConstraintHasOne,
      watch
    );
    w.env.fail(
      [await w.ix.claim({ ...claimBase, to: otherAcct })],
      [a.kp],
      L.ConstraintTokenMint,
      watch
    );
  });

  it("creator cannot withdraw the guarantee or collateral, before or after expiry", async () => {
    const { w, m } = await expiredMarket();
    const c = w.creator;
    const attempts = async () => {
      const watch = watchAll(w, m);
      // Direct SPL transfers from program-owned vaults signed by the creator: token program rejects (OwnerMismatch = 4).
      for (const vault of [m.guaranteeVault, m.collateralVault]) {
        const i = createTransferCheckedInstruction(
          vault,
          w.mint,
          c.token,
          c.kp.publicKey,
          1n,
          DECIMALS
        );
        w.env.fail([i], [c.kp], 4, watch);
      }
      // Creator holds no position: claim/redeem paths are closed.
      w.env.fail(
        [await claimIx(w, m, c)],
        [c.kp],
        L.AccountNotInitialized,
        watch
      );
      w.env.fail(
        [await redeemIx(w, m, c)],
        [c.kp],
        L.AccountNotInitialized,
        watch
      );
    };
    await attempts(); // premature (market open)
    await expireMarket(w, m);
    await attempts(); // after trigger
    assertInvariants(w, m);
  });
});
