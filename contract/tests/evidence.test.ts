/** Guards the committed devnet evidence: it must describe a fully passing run of this program. */
import { PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import fs from "fs";
import path from "path";
import { PROGRAM_ID } from "../sdk";

const SIG = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;

for (const file of [
  "devnet-timely-evidence.json",
  "devnet-expiry-evidence.json",
]) {
  describe(`evidence: ${file}`, () => {
    const e = JSON.parse(
      fs.readFileSync(path.join(__dirname, "../docs", file), "utf8")
    );

    it("targets the deployed program on devnet", () => {
      expect(e.cluster).to.equal("devnet");
      expect(e.programId).to.equal(PROGRAM_ID.toBase58());
      expect(e.mint.freezeAuthority).to.equal(null);
    });

    it("every check passed", () => {
      const failed = Object.entries(e.checks).filter(([, v]) => v !== true);
      expect(failed, JSON.stringify(failed)).to.deep.equal([]);
      expect(Object.keys(e.checks).length).to.be.greaterThan(10);
    });

    it("every step passed, with a real signature and explorer link", () => {
      for (const s of e.steps) {
        expect(s.ok, s.label).to.equal(true);
        expect(s.signature, s.label).to.match(SIG);
        expect(s.explorer).to.equal(
          `https://explorer.solana.com/tx/${s.signature}?cluster=devnet`
        );
      }
      const attacks = e.steps.filter((s: any) => s.error !== null);
      expect(attacks.length).to.be.greaterThan(5);
      for (const a of attacks) expect(a.label, a.error).to.contain("attack");
    });

    it("accounts are valid public keys and both vaults ended empty", () => {
      for (const v of Object.values(e.accounts))
        if (typeof v === "string" && !/^\d+$/.test(v)) new PublicKey(v);
      expect(e.amounts.vaults).to.deep.equal({
        collateral: "0",
        guarantee: "0",
      });
    });
  });
}
