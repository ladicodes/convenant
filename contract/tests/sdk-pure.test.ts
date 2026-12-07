/** Pure SDK checks (no validator): derivations and helpers frontends rely on without a backend. */
import { PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import { PROGRAM_ID, idl, marketAddresses, positionPda } from "../sdk";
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
