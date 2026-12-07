/** Pure SDK checks (no validator): derivations and helpers frontends rely on without a backend. */
import { PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import { PROGRAM_ID, marketAddresses, positionPda } from "../sdk";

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
