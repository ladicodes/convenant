import { LangErrorCode } from "@anchor-lang/core";
import { createTransferCheckedInstruction } from "@solana/spl-token";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { expect } from "chai";
import { MAX_ORACLE_CLOCK_SKEW_SECS as SKEW, excessReserve } from "../sdk";
import {
  DECIMALS,
  ERR,
  PriceUpdateInput,
  TOKEN,
  defaultTerms,
} from "./helpers";
import {
  M,
  World,
  acquire,
  assertInvariants,
  claimIx,
  createMarket,
  expireMarket,
  pos,
  redeemIx,
  watchAll,
  world,
} from "./world";

const L = LangErrorCode;
const B = TOKEN / 10n;

/** An observation for market `m`; defaults to the unique first update at observation_start, YES. */
function update(w: World, m: M, o: Partial<PriceUpdateInput> = {}) {
  return w.env.setPriceUpdate({
    feedId: m.terms.oracleFeedId,
    price: 200_00000000n,
    conf: 1_000_000n,
    expo: -8,
    publishTime: m.terms.observationStart,
    prevPublishTime: m.terms.observationStart - 1n,
    ...o,
  });
}

const finalizeIx = (w: World, m: M, priceUpdate: PublicKey, signer: Keypair) =>
  w.ix.finalize(signer.publicKey, m.market, priceUpdate);

async function finalizeOk(
  w: World,
  m: M,
  priceUpdate: PublicKey,
  signer = w.env.wallet()
) {
  w.env.ok([await finalizeIx(w, m, priceUpdate, signer)], [signer]);
  return signer;
}

async function finalizeFail(
  w: World,
  m: M,
  priceUpdate: PublicKey,
  code: number
) {
  const s = w.env.wallet();
  w.env.fail(
    [await finalizeIx(w, m, priceUpdate, s)],
    [s],
    code,
    watchAll(w, m, [priceUpdate])
  );
}

async function populated() {
  const w = world();
  const m = await createMarket(w);
  await acquire(w, m, w.alice, 10n);
  await acquire(w, m, w.bob, 7n);
  await acquire(w, m, w.carol, 5n);
  w.env.setTime(m.terms.observationStart + 5n);
  return { w, m };
}

const releaseIx = (
  w: World,
  m: M,
  caller: Keypair,
  to = w.creator.token,
  vault = m.guaranteeVault
) =>
  w.ix.releaseReserve({
    caller: caller.publicKey,
    market: m.market,
    guarantee: m.guarantee,
    mint: w.mint,
    vault,
    to,
  });

const recoverIx = (w: World, m: M, signer: Keypair, to = w.creator.token) =>
  w.ix.recoverExcess({
    creator: signer.publicKey,
    market: m.market,
    guarantee: m.guarantee,
    mint: w.mint,
    vault: m.guaranteeVault,
    to,
  });

describe("collateral mint policy", () => {
  it("rejects a standard SPL mint with an active freeze authority", async () => {
    const w = world();
    const frozenMint = w.env.createMint(
      w.mintAuth.publicKey,
      undefined,
      w.mintAuth.publicKey
    );
    const acct = w.env.createTokenAccount(frozenMint, w.creator.kp.publicKey);
    w.env.mintTo(frozenMint, acct, w.mintAuth, 100n * TOKEN);
    const terms = defaultTerms(w.env.now());
    const i = await w.ix.createMarket({
      creator: w.creator.kp.publicKey,
      mint: frozenMint,
      creatorToken: acct,
      terms,
    });
    w.env.fail([i], [w.creator.kp], ERR.MintHasFreezeAuthority, [acct]);
  });
});

describe("finalize (authenticated Pyth observation)", () => {
  it("settles YES at the threshold, records evidence, then redeem/claim/expire behave", async () => {
    const { w, m } = await populated();
    const u = update(w, m);
    const finalizer = await finalizeOk(w, m, u);

    const market = w.env.decode("market", m.market);
    expect(market.status).to.deep.equal({ finalized: {} });
    expect(market.outcome).to.deep.equal({ yes: {} });
    const ev = market.settlement;
    expect(ev.priceUpdate.toBase58()).to.equal(u.toBase58());
    expect(ev.finalizer.toBase58()).to.equal(finalizer.publicKey.toBase58());
    expect(ev.price.toString()).to.equal("20000000000");
    expect(ev.expo).to.equal(-8);
    expect(ev.publishTime.toString()).to.equal(
      m.terms.observationStart.toString()
    );
    expect(ev.prevPublishTime.toString()).to.equal(
      (m.terms.observationStart - 1n).toString()
    );
    expect(ev.finalizedAt.toString()).to.equal(
      (m.terms.observationStart + 5n).toString()
    );
    expect(w.env.decode("guarantee", m.guarantee).status).to.deep.equal({
      active: {},
    });

    const bal = w.env.balance(w.alice.token);
    w.env.ok([await redeemIx(w, m, w.alice)], [w.alice.kp]);
    expect(w.env.balance(w.alice.token) - bal).to.equal(10n * TOKEN);
    w.env.fail(
      [await claimIx(w, m, w.bob)],
      [w.bob.kp],
      ERR.MarketNotExpired,
      watchAll(w, m, [pos(w, m, w.bob)])
    );
    w.env.setTime(m.terms.settlementDeadline + 1n);
    const s = w.env.wallet();
    w.env.fail(
      [await w.ix.expire(s.publicKey, m.market, m.guarantee)],
      [s],
      ERR.MarketAlreadyFinalized,
      watchAll(w, m)
    );
    await finalizeFail(w, m, update(w, m), ERR.MarketAlreadyFinalized);
    assertInvariants(w, m);
  });

  it("settles NO below the threshold and aligns differing exponents exactly", async () => {
    const cases: [bigint, number, string][] = [
      [199_99999999n, -8, "no"],
      [20_000_000n, -5, "yes"], // 200.00000
      [19_999_999n, -5, "no"],
      [2_000_000_000_000n, -10, "yes"], // 200.0000000000
      [1_999_999_999_999n, -10, "no"],
    ];
    for (const [price, expo, outcome] of cases) {
      const { w, m } = await populated();
      await finalizeOk(w, m, update(w, m, { price, expo, conf: 0n }));
      expect(
        w.env.decode("market", m.market).outcome,
        `${price}e${expo}`
      ).to.deep.equal({ [outcome]: {} });
    }
  });

  it("competing observations: only the first update at/after observation_start is accepted", async () => {
    const { w, m } = await populated();
    const S = m.terms.observationStart;
    // Pyth stream: ... S-1 (pre-window), S+1 (first in window, below threshold), S+2 (favourable).
    const first = update(w, m, {
      publishTime: S + 1n,
      prevPublishTime: S - 1n,
      price: 150_00000000n,
    });
    const laterFavourable = update(w, m, {
      publishTime: S + 2n,
      prevPublishTime: S + 1n,
      price: 250_00000000n,
    });
    const muchLater = update(w, m, {
      publishTime: S + 600n,
      prevPublishTime: S + 599n,
      price: 250_00000000n,
    });
    w.env.setTime(S + 700n); // every competing update is already published

    await finalizeFail(w, m, laterFavourable, ERR.ObservationNotFirstInWindow);
    await finalizeFail(w, m, muchLater, ERR.ObservationNotFirstInWindow);
    await finalizeOk(w, m, first);
    expect(w.env.decode("market", m.market).outcome).to.deep.equal({ no: {} });
    await finalizeFail(w, m, laterFavourable, ERR.MarketAlreadyFinalized);
  });

  it("enforces window and uniqueness boundaries", async () => {
    const { w, m } = await populated();
    const S = m.terms.observationStart;
    const E = m.terms.observationEnd;
    await finalizeFail(
      w,
      m,
      update(w, m, { publishTime: S - 1n, prevPublishTime: S - 2n }),
      ERR.ObservationBeforeWindow
    );
    await finalizeFail(
      w,
      m,
      update(w, m, { publishTime: E + 1n, prevPublishTime: S - 1n }),
      ERR.ObservationAfterWindow
    );
    // prev exactly at start: an earlier in-window update (publish == S) exists.
    await finalizeFail(
      w,
      m,
      update(w, m, { publishTime: S + 1n, prevPublishTime: S }),
      ERR.ObservationNotFirstInWindow
    );
    // Failed-aggregation message (prev == publish) is never "first".
    await finalizeFail(
      w,
      m,
      update(w, m, { publishTime: S, prevPublishTime: S }),
      ERR.ObservationNotFirstInWindow
    );
    // Feed gap spanning the whole window: first update lands exactly at the window end.
    w.env.setTime(E + 10n);
    await finalizeOk(
      w,
      m,
      update(w, m, { publishTime: E, prevPublishTime: S - 100n })
    );
  });

  it("future publish_time: accepted up to the clock-skew bound ahead of the cluster clock, rejected beyond", async () => {
    const { w, m } = await populated();
    const S = m.terms.observationStart;
    w.env.setTime(S - SKEW - 1n);
    await finalizeFail(w, m, update(w, m), ERR.ObservationInFuture);
    // A far-future but in-window update is rejected at any clock more than SKEW behind it.
    w.env.setTime(S + 100n);
    await finalizeFail(
      w,
      m,
      update(w, m, { publishTime: S + 1_000n, prevPublishTime: S - 1n }),
      ERR.ObservationInFuture
    );
    w.env.setTime(S - SKEW);
    await finalizeOk(w, m, update(w, m));
    const ev = w.env.decode("market", m.market).settlement;
    expect(ev.finalizedAt.toString()).to.equal((S - SKEW).toString());
  });

  it("rejects unverified, wrong feed, wrong owner, wrong discriminator, bad price/expo/confidence", async () => {
    const { w, m } = await populated();
    await finalizeFail(
      w,
      m,
      update(w, m, { verification: { partial: 13 } }),
      ERR.PriceNotFullyVerified
    );
    await finalizeFail(
      w,
      m,
      update(w, m, { feedId: Array(32).fill(9) }),
      ERR.OracleFeedMismatch
    );
    for (const owner of [
      SystemProgram.programId,
      w.env.program.programId,
      Keypair.generate().publicKey,
    ]) {
      await finalizeFail(
        w,
        m,
        update(w, m, { owner }),
        L.AccountOwnedByWrongProgram
      );
    }
    const badDisc = update(w, m);
    const acct = w.env.svm.getAccount(badDisc)!;
    const data = Buffer.from(acct.data);
    data.fill(0, 0, 8);
    w.env.svm.setAccount(badDisc, { ...acct, data });
    await finalizeFail(w, m, badDisc, L.AccountDiscriminatorMismatch);

    await finalizeFail(
      w,
      m,
      update(w, m, { price: 0n }),
      ERR.InvalidOraclePrice
    );
    await finalizeFail(
      w,
      m,
      update(w, m, { price: -5n }),
      ERR.InvalidOraclePrice
    );
    await finalizeFail(
      w,
      m,
      update(w, m, { expo: 1 }),
      ERR.InvalidOracleExponent
    );
    await finalizeFail(
      w,
      m,
      update(w, m, { expo: -19 }),
      ERR.InvalidOracleExponent
    );
    // max_confidence_bps = 100: conf/price = 1.00000001% rejected, exactly 1% accepted.
    await finalizeFail(
      w,
      m,
      update(w, m, { conf: 2_00000001n }),
      ERR.OracleConfidenceTooWide
    );
    await finalizeOk(w, m, update(w, m, { conf: 2_00000000n }));
  });

  it("deadline boundary: finalize at deadline-1 succeeds; at deadline only expiry is possible", async () => {
    {
      const { w, m } = await populated();
      w.env.setTime(m.terms.settlementDeadline - 1n);
      await finalizeOk(w, m, update(w, m));
    }
    const { w, m } = await populated();
    w.env.setTime(m.terms.settlementDeadline);
    await finalizeFail(w, m, update(w, m), ERR.SettlementDeadlinePassed);
    await expireMarket(w, m);
    await finalizeFail(w, m, update(w, m), ERR.MarketAlreadyExpired);
    expect(w.env.decode("guarantee", m.guarantee).status).to.deep.equal({
      triggered: {},
    });
  });

  it("accepts a real Wormhole-verified devnet PriceUpdateV2 account (captured fixture)", async () => {
    const w = world();
    const fx = w.env.loadFixture("devnet_sol_usd_price_update.json");
    const publish = fx.data.readBigInt64LE(8 + 32 + 1 + 32 + 20);
    const prev = fx.data.readBigInt64LE(8 + 32 + 1 + 32 + 28);
    expect(fx.data.subarray(0, 8).toString("hex")).to.equal("22f123639d7ef4cd");
    expect(prev < publish).to.equal(true);

    w.env.setTime(publish - 7_200n);
    const m = await createMarket(w, {
      participationCutoff: publish - 60n,
      observationStart: publish, // the fixture is the unique first update at this instant
      observationEnd: publish + 60n,
      settlementDeadline: publish + 3_600n,
      thresholdPrice: 50_00000000n,
      thresholdExpo: -8,
    });
    await acquire(w, m, w.alice, 3n);
    w.env.setTime(publish + 30n);
    await finalizeOk(w, m, fx.key);
    const market = w.env.decode("market", m.market);
    expect(market.outcome).to.deep.equal({ yes: {} });
    expect(market.settlement.publishTime.toString()).to.equal(
      publish.toString()
    );
    expect(market.settlement.prevPublishTime.toString()).to.equal(
      prev.toString()
    );
  });
});

describe("release_reserve", () => {
  it("returns the full accounted reserve to the creator after finalization (permissionless)", async () => {
    const { w, m } = await populated();
    await finalizeOk(w, m, update(w, m));
    const before = w.env.balance(w.creator.token);
    const stranger = w.env.wallet();
    w.env.ok([await releaseIx(w, m, stranger)], [stranger]);
    expect(w.env.balance(w.creator.token) - before).to.equal(20n * TOKEN);
    expect(w.env.balance(m.guaranteeVault)).to.equal(0n);
    const g = w.env.decode("guarantee", m.guarantee);
    expect(g.status).to.deep.equal({ released: {} });
    expect(g.releasedAmount.toString()).to.equal((20n * TOKEN).toString());
    assertInvariants(w, m);

    w.env.fail(
      [await releaseIx(w, m, stranger)],
      [stranger],
      ERR.GuaranteeNotActive,
      watchAll(w, m)
    );
    w.env.fail(
      [await recoverIx(w, m, w.creator.kp)],
      [w.creator.kp],
      ERR.MarketNotExpired,
      watchAll(w, m)
    );
    // Participants' collateral is unaffected by the release.
    for (const u of [w.alice, w.bob, w.carol])
      w.env.ok([await redeemIx(w, m, u)], [u.kp]);
    expect(w.env.balance(m.collateralVault)).to.equal(0n);
    assertInvariants(w, m);
  });

  it("rejects release before finalization, after expiry, to a non-creator, or from a substituted vault", async () => {
    const { w, m } = await populated();
    const s = w.env.wallet();
    w.env.fail(
      [await releaseIx(w, m, s)],
      [s],
      ERR.MarketNotFinalized,
      watchAll(w, m)
    );
    await finalizeOk(w, m, update(w, m));
    w.env.fail(
      [await releaseIx(w, m, s, w.mallory.token)],
      [s],
      L.ConstraintTokenOwner,
      watchAll(w, m)
    );
    w.env.fail(
      [await releaseIx(w, m, s, w.creator.token, m.collateralVault)],
      [s],
      L.ConstraintSeeds,
      watchAll(w, m)
    );

    const e = await populated();
    await expireMarket(e.w, e.m);
    const s2 = e.w.env.wallet();
    e.w.env.fail(
      [await releaseIx(e.w, e.m, s2)],
      [s2],
      ERR.MarketNotFinalized,
      watchAll(e.w, e.m)
    );
  });

  it("moves only accounted funds: unsolicited vault deposits are not treated as reserve", async () => {
    const { w, m } = await populated();
    const donor = w.mallory;
    w.env.ok(
      [
        createTransferCheckedInstruction(
          donor.token,
          w.mint,
          m.guaranteeVault,
          donor.kp.publicKey,
          5n * TOKEN,
          DECIMALS
        ),
      ],
      [donor.kp]
    );
    await finalizeOk(w, m, update(w, m));
    const before = w.env.balance(w.creator.token);
    const s = w.env.wallet();
    w.env.ok([await releaseIx(w, m, s)], [s]);
    expect(w.env.balance(w.creator.token) - before).to.equal(20n * TOKEN);
    expect(w.env.balance(m.guaranteeVault)).to.equal(5n * TOKEN); // stranded donation
    expect(w.trackedSupply()).to.equal(w.minted());
  });
});

describe("recover_excess_reserve", () => {
  async function expiredPopulated() {
    const { w, m } = await populated();
    await expireMarket(w, m);
    return { w, m };
  }
  const liability = 2n * 22n * B; // 22 sets issued => 4.4 tokens

  it("recovers exactly R - liability before any claim; repeat rejected; every holder still claims in full", async () => {
    const { w, m } = await expiredPopulated();
    const before = w.env.balance(w.creator.token);
    w.env.ok([await recoverIx(w, m, w.creator.kp)], [w.creator.kp]);
    expect(w.env.balance(w.creator.token) - before).to.equal(
      20n * TOKEN - liability
    );
    expect(w.env.balance(m.guaranteeVault)).to.equal(liability);
    const g = w.env.decode("guarantee", m.guarantee);
    expect(g.status).to.deep.equal({ triggered: {} });
    expect(g.releasedAmount.toString()).to.equal(
      (20n * TOKEN - liability).toString()
    );
    assertInvariants(w, m);

    w.env.fail(
      [await recoverIx(w, m, w.creator.kp)],
      [w.creator.kp],
      ERR.NoExcessReserve,
      watchAll(w, m)
    );
    for (const [u, sets] of [
      [w.alice, 10n],
      [w.bob, 7n],
      [w.carol, 5n],
    ] as const) {
      const b = w.env.balance(u.token);
      w.env.ok([await claimIx(w, m, u)], [u.kp]);
      expect(w.env.balance(u.token) - b).to.equal(2n * sets * B);
      w.env.ok([await redeemIx(w, m, u)], [u.kp]);
      assertInvariants(w, m);
    }
    expect(w.env.balance(m.guaranteeVault)).to.equal(0n);
    expect(w.env.balance(m.collateralVault)).to.equal(0n);
    w.env.fail(
      [await recoverIx(w, m, w.creator.kp)],
      [w.creator.kp],
      ERR.NoExcessReserve,
      watchAll(w, m)
    );
  });

  it("recovery after partial claims yields the same excess and never touches outstanding claims", async () => {
    const { w, m } = await expiredPopulated();
    w.env.ok([await claimIx(w, m, w.alice)], [w.alice.kp]);
    const expected = excessReserve({
      fundedReserve: 20n * TOKEN,
      totalClaimed: 20n * B,
      releasedAmount: 0n,
      issuedSets: 22n,
      benefitPerUnit: B,
    });
    expect(expected).to.deep.equal({
      excess: 20n * TOKEN - liability,
      outstanding: liability - 20n * B,
    });
    const before = w.env.balance(w.creator.token);
    w.env.ok([await recoverIx(w, m, w.creator.kp)], [w.creator.kp]);
    expect(w.env.balance(w.creator.token) - before).to.equal(expected.excess);
    expect(w.env.balance(m.guaranteeVault)).to.equal(expected.outstanding);
    for (const u of [w.bob, w.carol])
      w.env.ok([await claimIx(w, m, u)], [u.kp]);
    expect(w.env.balance(m.guaranteeVault)).to.equal(0n);
    assertInvariants(w, m);
  });

  it("zero participants: full reserve recoverable; full capacity: nothing recoverable", async () => {
    {
      const w = world();
      const m = await createMarket(w);
      await expireMarket(w, m);
      const before = w.env.balance(w.creator.token);
      w.env.ok([await recoverIx(w, m, w.creator.kp)], [w.creator.kp]);
      expect(w.env.balance(w.creator.token) - before).to.equal(20n * TOKEN);
      assertInvariants(w, m);
    }
    const w = world();
    const m = await createMarket(w, {
      maxSets: 10n,
      expectedReserve: 2n * 10n * B,
    });
    await acquire(w, m, w.alice, 10n);
    await expireMarket(w, m);
    w.env.fail(
      [await recoverIx(w, m, w.creator.kp)],
      [w.creator.kp],
      ERR.NoExcessReserve,
      watchAll(w, m)
    );
  });

  it("rejects non-creator signer, foreign destination, wrong state, and ignores unsolicited deposits", async () => {
    const { w, m } = await populated();
    w.env.fail(
      [await recoverIx(w, m, w.creator.kp)],
      [w.creator.kp],
      ERR.MarketNotExpired,
      watchAll(w, m)
    ); // open
    await expireMarket(w, m);
    w.env.fail(
      [await recoverIx(w, m, w.mallory.kp, w.mallory.token)],
      [w.mallory.kp],
      L.ConstraintHasOne,
      watchAll(w, m)
    );
    w.env.fail(
      [await recoverIx(w, m, w.creator.kp, w.mallory.token)],
      [w.creator.kp],
      L.ConstraintTokenOwner,
      watchAll(w, m)
    );

    w.env.ok(
      [
        createTransferCheckedInstruction(
          w.mallory.token,
          w.mint,
          m.guaranteeVault,
          w.mallory.kp.publicKey,
          3n * TOKEN,
          DECIMALS
        ),
      ],
      [w.mallory.kp]
    );
    const before = w.env.balance(w.creator.token);
    w.env.ok([await recoverIx(w, m, w.creator.kp)], [w.creator.kp]);
    expect(w.env.balance(w.creator.token) - before).to.equal(
      20n * TOKEN - liability
    ); // not +3
    expect(w.env.balance(m.guaranteeVault)).to.equal(liability + 3n * TOKEN);

    const f = await populated();
    await finalizeOk(f.w, f.m, update(f.w, f.m));
    f.w.env.fail(
      [await recoverIx(f.w, f.m, f.w.creator.kp)],
      [f.w.creator.kp],
      ERR.MarketNotExpired,
      watchAll(f.w, f.m)
    );
  });
});

describe("full lifecycle conservation (both paths)", () => {
  it("timely path: acquire -> finalize -> release -> redeem; expiry path: acquire -> expire -> recover -> claim -> redeem", async () => {
    const t = await populated();
    await finalizeOk(t.w, t.m, update(t.w, t.m));
    const s = t.w.env.wallet();
    t.w.env.ok([await releaseIx(t.w, t.m, s)], [s]);
    for (const u of [t.w.alice, t.w.bob, t.w.carol])
      t.w.env.ok([await redeemIx(t.w, t.m, u)], [u.kp]);
    expect([
      t.w.env.balance(t.m.collateralVault),
      t.w.env.balance(t.m.guaranteeVault),
    ]).to.deep.equal([0n, 0n]);
    assertInvariants(t.w, t.m);
    // Creator is whole again: started with 1000 tokens, posted 20, got 20 back.
    expect(t.w.env.balance(t.w.creator.token)).to.equal(1_000n * TOKEN);

    const x = await populated();
    await expireMarket(x.w, x.m);
    x.w.env.ok([await recoverIx(x.w, x.m, x.w.creator.kp)], [x.w.creator.kp]);
    for (const u of [x.w.alice, x.w.bob, x.w.carol]) {
      x.w.env.ok(
        [await claimIx(x.w, x.m, u), await redeemIx(x.w, x.m, u)],
        [u.kp]
      );
    }
    expect([
      x.w.env.balance(x.m.collateralVault),
      x.w.env.balance(x.m.guaranteeVault),
    ]).to.deep.equal([0n, 0n]);
    assertInvariants(x.w, x.m);
    // Creator net cost == total compensation paid; participants net +2 x units x B each.
    expect(1_000n * TOKEN - x.w.env.balance(x.w.creator.token)).to.equal(
      2n * 22n * B
    );
    expect(x.w.env.balance(x.w.alice.token)).to.equal(100n * TOKEN + 20n * B);
  });
});
