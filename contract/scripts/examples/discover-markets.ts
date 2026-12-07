/**
 * Read-only example: discover every Covenant market on devnet and summarise what a frontend shows,
 * using only the IDL and an RPC endpoint (no wallet, no backend).
 * Usage: pnpm example:markets [--creator=<pubkey>]
 */
import { AnchorProvider, Program, Wallet } from "@anchor-lang/core";
import { getAccount } from "@solana/spl-token";
import { Connection, Keypair } from "@solana/web3.js";
import { Covenant, excessReserve, idl, marketPhase } from "../../sdk";

const connection = new Connection(
  process.env.RPC_URL ?? "https://api.devnet.solana.com",
  "confirmed"
);
// Reads need a provider but never sign: a throwaway key is enough.
const program = new Program<Covenant>(
  idl as Covenant,
  new AnchorProvider(connection, new Wallet(Keypair.generate()), {})
);
const big = (v: { toString(): string }) => BigInt(v.toString());
const tokens = (v: bigint) => (Number(v) / 1e6).toFixed(2); // demo mint: 6 decimals

(async () => {
  const creator = process.argv
    .find((a) => a.startsWith("--creator="))
    ?.split("=")[1];
  const markets = await program.account.market.all(
    creator ? [{ memcmp: { offset: 8, bytes: creator } }] : []
  );
  const now = BigInt(
    (await connection.getBlockTime(await connection.getSlot()))!
  );
  console.log(`${markets.length} market(s), cluster time ${now}\n`);

  for (const { publicKey, account: m } of markets) {
    const g = await program.account.guarantee.fetch(m.guarantee);
    const phase = marketPhase(m, now);
    const vault = (await getAccount(connection, g.vault)).amount;
    const row: Record<string, string> = {
      market: publicKey.toBase58(),
      id: m.marketId.toString(),
      phase,
      sets: `${m.issuedSets}/${m.maxSets} at ${tokens(big(m.costPerSet))} each`,
      compensationPerUnit: tokens(big(g.benefitPerUnit)),
      guaranteeVault: tokens(vault),
      deadline: new Date(Number(m.settlementDeadline) * 1000).toISOString(),
    };
    if (phase === "FINALIZED") row.outcome = Object.keys(m.outcome)[0];
    if (phase === "EXPIRED") {
      const { excess, outstanding } = excessReserve({
        fundedReserve: big(g.fundedReserve),
        totalClaimed: big(g.totalClaimed),
        releasedAmount: big(g.releasedAmount),
        issuedSets: big(m.issuedSets),
        benefitPerUnit: big(g.benefitPerUnit),
      });
      row.unclaimedCompensation = tokens(outstanding);
      row.creatorRecoverable = tokens(excess);
    }
    console.log(row);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
