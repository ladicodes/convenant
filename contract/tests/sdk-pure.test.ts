/** Pure SDK checks (no validator): derivations and helpers frontends rely on without a backend. */
import { PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import {
  MAX_ORACLE_CLOCK_SKEW_SECS,
  PROGRAM_ID,
  benefitAmount,
  checkObservation,
  collateralForSets,
  excessReserve,
  expiryRefund,
  idl,
  marketAddresses,
  marketPhase,
  positionPda,
  requiredReserve,
} from "../sdk";
import { decodeCovenantError } from "../sdk/builders";

const CREATOR = new PublicKey("EmxaQmLrYPdsmLzh1cCJ92muz6DCr5LeZ48ZWqsFU51X");
const b58 = (o: Record<string, PublicKey>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.toBase58()]));

describe("sdk: PDA derivation matches the deployed devnet accounts", () => {
  it("uses the deployed program id", () => {
    expect(PROGRAM_ID.toBase58()).to.equal(
      "HnXMqxFnn5NLACF7RWckLhw84kiAnrQ1ZHVdHoMGhdL6"
    );
  });

  it("derives the documented example markets (market id as u64 LE)", () => {
    expect(b58(marketAddresses(CREATOR, 1n))).to.deep.equal({
      market: "5N3yWTeZiQFaC9PTqLjBPRKrnR8UivzYREN65a1Cjiag",
      guarantee: "DPStnCJzmDR5KVp5LXN3qw4yQjZWbB5KSpstnowof3RE",
      collateralVault: "5z3bARzWBHRWHbaBGEY8hskdDs1shCfieeLLq27Vqvme",
      guaranteeVault: "4L5u1ZiAc2XSSMyHQ7ABSN7BiX1azxgvzSrYWUDReoDi",
    });
    expect(b58(marketAddresses(CREATOR, 1796664423210n))).to.deep.equal({
      market: "Cwmi8K9tth5oW3kZiVSpzNjGjzPMU77Xx8VwgerUQUCB",
      guarantee: "GC7Kbbg9G99i5pXDhCnU77wwZQZopea8qAh3sMAziCPz",
      collateralVault: "2q2bxWSdj13Ethmputc8NAPEJQiUkQVBFrKoKCUbm3Dh",
      guaranteeVault: "93UDUcxDdfxQgDeuw4NoHKqWNhbTD5pD9Ah7NurzQ7X1",
    });
    // number and bigint ids derive identically
    expect(marketAddresses(CREATOR, 1).market.toBase58()).to.equal(
      marketAddresses(CREATOR, 1n).market.toBase58()
    );
  });

  it("derives positions per (market, owner)", () => {
    const { market } = marketAddresses(CREATOR, 1796664423210n);
    const owner = new PublicKey("DWGUY1XMTqH2EpPAFUG2f2Qug7vqpc6myR6Pi6Fvb5Cy");
    const p = positionPda(market, owner);
    expect(p.equals(positionPda(market, CREATOR))).to.equal(false);
    expect(p.equals(positionPda(market, owner))).to.equal(true);
  });
});

describe("sdk: decodeCovenantError", () => {
  it("maps an AnchorError object by its error code", () => {
    expect(
      decodeCovenantError({ error: { errorCode: { number: 6023 } } })
    ).to.include({ code: 6023, name: "AlreadyRedeemed" });
  });

  it("maps hex custom program errors and Anchor log lines", () => {
    expect(
      decodeCovenantError({
        logs: ["Program X failed: custom program error: 0x179c"],
      })
    ).to.include({ code: 6044, name: "ObservationInFuture" });
    expect(
      decodeCovenantError({
        message: "x",
        logs: ["AnchorError ... Error Number: 6037. Error Message: ..."],
      })
    ).to.include({ code: 6037, name: "ObservationNotFirstInWindow" });
  });

  it("returns the IDL message for program errors", () => {
    const d = decodeCovenantError({ code: 6016 });
    expect(d.name).to.equal("ParticipationClosed");
    expect(d.message).to.be.a("string").and.not.empty;
  });

  it("maps Anchor framework and SPL Token errors", () => {
    expect(decodeCovenantError({ code: 2015 }).name).to.equal(
      "ConstraintTokenOwner"
    );
    expect(decodeCovenantError({ code: 3012 }).name).to.equal(
      "AccountNotInitialized"
    );
    expect(decodeCovenantError({ code: 1 }).name).to.equal("InsufficientFunds");
    expect(
      decodeCovenantError({
        logs: ["Program log: Error: owner does not match"],
      }).name
    ).to.equal("TokenOwnerMismatch");
  });

  it("falls back to Unknown with the original text", () => {
    const d = decodeCovenantError(new Error("Blockhash not found"));
    expect(d.name).to.equal("Unknown");
    expect(d.message).to.contain("Blockhash not found");
  });

  it("knows every program error in the IDL (6000..6044, contiguous)", () => {
    const codes = idl.errors.map((e) => e.code);
    expect(codes[0]).to.equal(6000);
    expect(codes.at(-1)).to.equal(6044);
    expect(codes).to.deep.equal(codes.map((_, i) => 6000 + i));
    for (const c of codes)
      expect(decodeCovenantError({ code: c }).name).to.not.equal("Unknown");
  });
});

describe("sdk: phase and accounting boundaries", () => {
  const m = (status: string) => ({
    status: { [status]: {} },
    participationCutoff: 1_000n,
    settlementDeadline: 2_000n,
  });

  it("marketPhase switches exactly at cutoff and deadline (cluster time)", () => {
    expect(marketPhase(m("open"), 999n)).to.equal("OPEN");
    expect(marketPhase(m("open"), 1_000n)).to.equal("LOCKED");
    expect(marketPhase(m("open"), 1_999n)).to.equal("LOCKED");
    expect(marketPhase(m("open"), 2_000n)).to.equal("EXPIRABLE");
    expect(marketPhase(m("finalized"), 5_000n)).to.equal("FINALIZED");
    expect(marketPhase(m("expired"), 0n)).to.equal("EXPIRED");
  });

  it("payout helpers follow the documented model (C = 1 token, B = 0.1)", () => {
    const C = 1_000_000n;
    const B = 100_000n;
    expect(requiredReserve(100n, B)).to.equal(20_000_000n);
    expect(collateralForSets(10n, C)).to.equal(10_000_000n);
    expect(expiryRefund(10n, 10n, C)).to.equal(collateralForSets(10n, C));
    expect(benefitAmount(10n, 10n, B)).to.equal(2_000_000n);
  });

  it("excessReserve is independent of claim progress and fails closed", () => {
    const base = {
      fundedReserve: 20n,
      totalClaimed: 0n,
      releasedAmount: 0n,
      issuedSets: 10n,
      benefitPerUnit: 1n,
    };
    expect(excessReserve(base)).to.deep.equal({ excess: 0n, outstanding: 20n });
    const half = { ...base, issuedSets: 5n };
    expect(excessReserve(half).excess).to.equal(10n);
    expect(excessReserve({ ...half, totalClaimed: 4n })).to.deep.equal({
      excess: 10n,
      outstanding: 6n,
    });
    // after recovery nothing more is recoverable, and holders are still covered
    expect(excessReserve({ ...half, releasedAmount: 10n })).to.deep.equal({
      excess: 0n,
      outstanding: 10n,
    });
    expect(() => excessReserve({ ...half, releasedAmount: 11n })).to.throw(
      "ReserveAccountingViolation"
    );
    expect(() => excessReserve({ ...base, totalClaimed: 21n })).to.throw();
  });

  it("checkObservation applies the clock-skew bound only when `now` is given", () => {
    const terms = {
      oracleFeedId: Buffer.alloc(32, 7),
      thresholdPrice: 100n,
      thresholdExpo: 0,
      maxConfidenceBps: 100,
      observationStart: 1_000n,
      observationEnd: 1_100n,
    };
    const u = {
      fullyVerified: true,
      feedId: Buffer.alloc(32, 7),
      price: 150n,
      conf: 0n,
      expo: 0,
      publishTime: 1_000n,
      prevPublishTime: 999n,
      postedSlot: 0n,
    };
    expect(checkObservation(terms, u)).to.deep.equal({
      ok: true,
      outcome: "yes",
    });
    expect(
      checkObservation(terms, u, 1_000n - MAX_ORACLE_CLOCK_SKEW_SECS).ok
    ).to.equal(true);
    expect(
      checkObservation(terms, u, 999n - MAX_ORACLE_CLOCK_SKEW_SECS)
    ).to.deep.equal({ ok: false, error: "ObservationInFuture" });
  });
});
