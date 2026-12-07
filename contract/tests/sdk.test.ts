import { expect } from "chai";
import {
  PROGRAM_ID,
  checkObservation,
  excessReserve,
  marketAddresses,
  marketPhase,
  parsePriceUpdateV2,
  positionPda,
} from "../sdk";
import { ERR, PriceUpdateInput, TOKEN } from "./helpers";
import { acquire, createMarket, expireMarket, world } from "./world";

describe("sdk", () => {
  it("PDAs match the accounts the program actually created", async () => {
    const w = world();
    const m = await createMarket(w);
    await acquire(w, m, w.alice, 1n);
    expect(w.env.program.programId.toBase58()).to.equal(PROGRAM_ID.toBase58());
    const a = marketAddresses(w.creator.kp.publicKey, m.terms.marketId);
    const market = w.env.decode("market", a.market);
    expect(market.guarantee.toBase58()).to.equal(a.guarantee.toBase58());
    expect(market.collateralVault.toBase58()).to.equal(
      a.collateralVault.toBase58()
    );
    expect(w.env.decode("guarantee", a.guarantee).vault.toBase58()).to.equal(
      a.guaranteeVault.toBase58()
    );
    const p = w.env.decode(
      "position",
      positionPda(a.market, w.alice.kp.publicKey)
    );
    expect(p.owner.toBase58()).to.equal(w.alice.kp.publicKey.toBase58());
  });

  it("parsePriceUpdateV2 decodes the real devnet fixture", () => {
    const w = world();
    const fx = w.env.loadFixture("devnet_sol_usd_price_update.json");
    const u = parsePriceUpdateV2(fx.data);
    expect(u.fullyVerified).to.equal(true);
    expect(u.feedId.toString("hex")).to.equal(
      "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d"
    );
    expect(u.expo).to.equal(-8);
    expect(u.price > 0n && u.prevPublishTime < u.publishTime).to.equal(true);
  });

  it("checkObservation agrees with on-chain finalize on every case", async () => {
    const cases: Partial<PriceUpdateInput>[] = [
      {},
      { price: 199_99999999n },
      { price: 20_000_000n, expo: -5 },
      { verification: { partial: 5 } },
      { feedId: Array(32).fill(3) },
      { publishTime: -1n, prevPublishTime: -2n }, // relative offsets applied below
      { publishTime: 5_000n, prevPublishTime: -1n },
      { publishTime: 1n, prevPublishTime: 0n },
      { price: 0n },
      { expo: 2 },
      { conf: 2_00000001n },
      { publishTime: 40n, prevPublishTime: -1n }, // clock S+10: exactly at the skew bound
      { publishTime: 41n, prevPublishTime: -1n }, // one second beyond it
    ];
    for (const c of cases) {
      const w = world();
      const m = await createMarket(w);
      const S = m.terms.observationStart;
      const input: PriceUpdateInput = {
        feedId: m.terms.oracleFeedId,
        price: 200_00000000n,
        conf: 0n,
        expo: -8,
        ...c,
        publishTime: S + (c.publishTime ?? 0n),
        prevPublishTime: S + (c.prevPublishTime ?? -1n),
      };
      const key = w.env.setPriceUpdate(input);
      const sdk = checkObservation(
        { ...m.terms, oracleFeedId: m.terms.oracleFeedId },
        parsePriceUpdateV2(Buffer.from(w.env.svm.getAccount(key)!.data)),
        S + 10n
      );
      w.env.setTime(S + 10n);
      const s = w.env.wallet();
      const r = w.env.send(
        [await w.ix.finalize(s.publicKey, m.market, key)],
        [s]
      );
      const failed = "err" in r;
      const label = JSON.stringify(c, (_, v) =>
        typeof v === "bigint" ? v.toString() : v
      );
      if (sdk.ok) {
        expect(failed, label).to.equal(false);
        expect(
          Object.keys(w.env.decode("market", m.market).outcome)[0],
          label
        ).to.equal(sdk.outcome);
      } else {
        expect(failed, label).to.equal(true);
        expect((r as any).err().err().code, label).to.equal(ERR[sdk.error]);
      }
    }
  });

  it("excessReserve and marketPhase agree with on-chain state", async () => {
    const w = world();
    const m = await createMarket(w);
    const now = () => w.env.now();
    const phase = () => marketPhase(w.env.decode("market", m.market), now());
    expect(phase()).to.equal("OPEN");
    await acquire(w, m, w.alice, 4n);
    w.env.setTime(m.terms.participationCutoff);
    expect(phase()).to.equal("LOCKED");
    w.env.setTime(m.terms.settlementDeadline);
    expect(phase()).to.equal("EXPIRABLE");
    await expireMarket(w, m);
    expect(phase()).to.equal("EXPIRED");

    const g = w.env.decode("guarantee", m.guarantee);
    const big = (v: { toString(): string }) => BigInt(v.toString());
    const { excess } = excessReserve({
      fundedReserve: big(g.fundedReserve),
      totalClaimed: big(g.totalClaimed),
      releasedAmount: big(g.releasedAmount),
      issuedSets: 4n,
      benefitPerUnit: big(g.benefitPerUnit),
    });
    const before = w.env.balance(w.creator.token);
    w.env.ok(
      [
        await w.ix.recoverExcess({
          creator: w.creator.kp.publicKey,
          market: m.market,
          guarantee: m.guarantee,
          mint: w.mint,
          vault: m.guaranteeVault,
          to: w.creator.token,
        }),
      ],
      [w.creator.kp]
    );
    expect(w.env.balance(w.creator.token) - before).to.equal(excess);
    expect(excess).to.equal(20n * TOKEN - 2n * 4n * (TOKEN / 10n));
    expect(() =>
      excessReserve({
        fundedReserve: 10n,
        totalClaimed: 0n,
        releasedAmount: 11n,
        issuedSets: 0n,
        benefitPerUnit: 1n,
      })
    ).to.throw("ReserveAccountingViolation");
  });
});
