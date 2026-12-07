/**
 * Covenant operator CLI (devnet / local validator). No backend: every command is a direct RPC call
 * signed by the local wallet. Usage: pnpm cli <command> [args]   (see `pnpm cli help`)
 *
 * Env: RPC_URL (default devnet), WALLET (default ~/.config/solana/id.json),
 *      PYTH_API_KEY (finalize only; Hermes requires it since the Aug 2026 Pyth Core upgrade),
 *      HERMES_URL (default https://pyth.dourolabs.app/hermes).
 * Variables may be set in a local, git-ignored `.env` (see .env.example); they are never printed.
 */
import { AnchorProvider, BN, Program, Wallet } from "@anchor-lang/core";
import {
  TOKEN_PROGRAM_ID,
  createMint,
  getMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import fs from "fs";
import os from "os";
import path from "path";
import {
  Covenant,
  checkObservation,
  excessReserve,
  idl,
  marketAddresses,
  marketPhase,
  parsePriceUpdateV2,
  positionPda,
} from "../sdk";
import { FINALIZE_COMPUTE_UNITS } from "../sdk/builders";

const envFile = path.join(__dirname, "..", ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const DEFAULT_FEED =
  "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d"; // SOL/USD
const rpc = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const walletPath =
  process.env.WALLET ?? path.join(os.homedir(), ".config/solana/id.json");
const payer = Keypair.fromSecretKey(
  Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf8")))
);
const connection = new Connection(rpc, "confirmed");
const provider = new AnchorProvider(connection, new Wallet(payer), {
  commitment: "confirmed",
});
const program = new Program<Covenant>(idl as Covenant, provider);
const me = payer.publicKey;

const flags = Object.fromEntries(
  process.argv
    .slice(3)
    .filter((a) => a.startsWith("--"))
    .map((a) => {
      const [k, v] = a.slice(2).split("=");
      return [k, v ?? "true"];
    })
);
const args = process.argv.slice(3).filter((a) => !a.startsWith("--"));
const num = (k: string, d: number) => (flags[k] ? Number(flags[k]) : d);
const big = (v: { toString(): string }) => BigInt(v.toString());
function show(o: unknown) {
  // Use the raw holder value: JSON.stringify applies BN#toJSON (hex) before the replacer sees it.
  const replacer = function (this: any, k: string, v: unknown) {
    const raw = this[k];
    if (typeof raw === "bigint" || BN.isBN(raw)) return raw.toString();
    if (raw instanceof PublicKey) return raw.toBase58();
    return v;
  };
  console.log(JSON.stringify(o, replacer, 2));
}

async function clusterTime(): Promise<bigint> {
  return BigInt((await connection.getBlockTime(await connection.getSlot()))!);
}

async function loadMarket(creator: PublicKey, marketId: bigint) {
  const a = marketAddresses(creator, marketId);
  const market = await program.account.market.fetch(a.market);
  return { a, market };
}

async function ata(mint: PublicKey, owner = me) {
  return (
    await getOrCreateAssociatedTokenAccount(connection, payer, mint, owner)
  ).address;
}

function target(): [PublicKey, bigint] {
  if (args.length < 2) throw new Error("expected <creator> <marketId>");
  return [new PublicKey(args[0]), BigInt(args[1])];
}

async function mintInfo(mint: PublicKey) {
  const info = await getMint(connection, mint);
  show({
    mint: info.address,
    decimals: info.decimals,
    supply: info.supply,
    mintAuthority: info.mintAuthority ?? "none (fixed supply)",
    freezeAuthority: info.freezeAuthority ?? "none",
    acceptedByCovenant: info.freezeAuthority === null,
  });
}

const commands: Record<string, () => Promise<void>> = {
  async "setup-mint"() {
    // Demo mint: 6 decimals, NO freeze authority (required by create_market), mint authority = wallet.
    const mint = await createMint(connection, payer, me, null, 6);
    const dest = await ata(mint);
    await mintTo(
      connection,
      payer,
      mint,
      dest,
      payer,
      BigInt(num("supply", 10_000)) * 1_000_000n
    );
    await mintInfo(mint);
  },

  async "mint-info"() {
    await mintInfo(new PublicKey(args[0]));
  },

  async "create-market"() {
    const mint = new PublicKey(args[0]);
    const marketId = BigInt(args[1]);
    const now = await clusterTime();
    const cost = BigInt(num("cost", 1_000_000));
    const maxSets = BigInt(num("max-sets", 100));
    const benefit = BigInt(num("benefit", 100_000));
    const cutoff = now + BigInt(num("cutoff-in", 600));
    const obsStart = cutoff + BigInt(num("buffer", 60));
    const params = {
      marketId: new BN(marketId.toString()),
      oracleFeedId: Array.from(Buffer.from(flags.feed ?? DEFAULT_FEED, "hex")),
      thresholdPrice: new BN(flags.threshold ?? "20000000000"),
      thresholdExpo: num("expo", -8),
      maxConfidenceBps: num("conf-bps", 100),
      participationCutoff: new BN(cutoff.toString()),
      observationStart: new BN(obsStart.toString()),
      observationEnd: new BN(
        (obsStart + BigInt(num("window", 300))).toString()
      ),
      settlementDeadline: new BN(
        (obsStart + BigInt(num("deadline-after-start", 900))).toString()
      ),
      costPerSet: new BN(cost.toString()),
      maxSets: new BN(maxSets.toString()),
      benefitPerUnit: new BN(benefit.toString()),
      expectedReserve: new BN((2n * maxSets * benefit).toString()),
    };
    const a = marketAddresses(me, marketId);
    const sig = await program.methods
      .createMarket(params)
      .accountsStrict({
        creator: me,
        collateralMint: mint,
        market: a.market,
        guarantee: a.guarantee,
        collateralVault: a.collateralVault,
        guaranteeVault: a.guaranteeVault,
        creatorTokenAccount: await ata(mint),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    show({ sig, ...a });
  },

  async acquire() {
    const [creator, id] = target();
    const { a, market } = await loadMarket(creator, id);
    const sig = await program.methods
      .acquireSets(new BN(args[2] ?? "1"))
      .accountsStrict({
        participant: me,
        market: a.market,
        position: positionPda(a.market, me),
        collateralMint: market.collateralMint,
        collateralVault: a.collateralVault,
        participantTokenAccount: await ata(market.collateralMint),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    show({ sig });
  },

  async expire() {
    const [creator, id] = target();
    const a = marketAddresses(creator, id);
    show({
      sig: await program.methods
        .expire()
        .accountsStrict({
          caller: me,
          market: a.market,
          guarantee: a.guarantee,
        })
        .rpc(),
    });
  },

  async redeem() {
    const [creator, id] = target();
    const { a, market } = await loadMarket(creator, id);
    const sig = await program.methods
      .redeem()
      .accountsStrict({
        owner: me,
        market: a.market,
        position: positionPda(a.market, me),
        collateralMint: market.collateralMint,
        collateralVault: a.collateralVault,
        ownerTokenAccount: await ata(market.collateralMint),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
    show({ sig });
  },

  async claim() {
    const [creator, id] = target();
    const { a, market } = await loadMarket(creator, id);
    const sig = await program.methods
      .claimBenefit()
      .accountsStrict({
        owner: me,
        market: a.market,
        guarantee: a.guarantee,
        position: positionPda(a.market, me),
        collateralMint: market.collateralMint,
        guaranteeVault: a.guaranteeVault,
        ownerTokenAccount: await ata(market.collateralMint),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
    show({ sig });
  },

  async release() {
    const [creator, id] = target();
    const { a, market } = await loadMarket(creator, id);
    const sig = await program.methods
      .releaseReserve()
      .accountsStrict({
        caller: me,
        market: a.market,
        guarantee: a.guarantee,
        collateralMint: market.collateralMint,
        guaranteeVault: a.guaranteeVault,
        creatorTokenAccount: await ata(market.collateralMint, creator),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
    show({ sig });
  },

  async recover() {
    const [creator, id] = target();
    const { a, market } = await loadMarket(creator, id);
    const sig = await program.methods
      .recoverExcessReserve()
      .accountsStrict({
        creator: me,
        market: a.market,
        guarantee: a.guarantee,
        collateralMint: market.collateralMint,
        guaranteeVault: a.guaranteeVault,
        creatorTokenAccount: await ata(market.collateralMint),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
    show({ sig });
  },

  async status() {
    const [creator, id] = target();
    const { a, market } = await loadMarket(creator, id);
    const g = await program.account.guarantee.fetch(a.guarantee);
    const now = await clusterTime();
    const vault = async (k: PublicKey) =>
      (await connection.getTokenAccountBalance(k)).value.amount;
    let recoverable: string | undefined;
    try {
      recoverable = excessReserve({
        fundedReserve: big(g.fundedReserve),
        totalClaimed: big(g.totalClaimed),
        releasedAmount: big(g.releasedAmount),
        issuedSets: big(market.issuedSets),
        benefitPerUnit: big(g.benefitPerUnit),
      }).excess.toString();
    } catch {
      recoverable = "n/a";
    }
    show({
      phase: marketPhase(market, now),
      clusterTime: now,
      ...a,
      market,
      guarantee: g,
      collateralVaultBalance: await vault(a.collateralVault),
      guaranteeVaultBalance: await vault(a.guaranteeVault),
      recoverableAfterExpiry: recoverable,
    });
  },

  /** Posts the Hermes update at observation_start through the Pyth receiver, then finalizes. */
  async finalize() {
    const [creator, id] = target();
    const { a, market } = await loadMarket(creator, id);
    const key = process.env.PYTH_API_KEY;
    if (!key)
      throw new Error(
        "PYTH_API_KEY is required (Hermes rejects unauthenticated requests)"
      );
    const { HermesClient } = await import("@pythnetwork/hermes-client");
    const { PythSolanaReceiver } = await import(
      "@pythnetwork/pyth-solana-receiver"
    );
    const hermes = new HermesClient(
      process.env.HERMES_URL ?? "https://pyth.dourolabs.app/hermes",
      { accessToken: key }
    );
    const feed = Buffer.from(market.oracleFeedId).toString("hex");
    const start = Number(market.observationStart.toString());
    const res = await hermes.getPriceUpdatesAtTimestamp(start, [feed], {
      encoding: "base64",
      parsed: true,
    });
    const p = res.parsed![0];
    const pre = checkObservation(
      {
        oracleFeedId: Buffer.from(market.oracleFeedId),
        thresholdPrice: big(market.thresholdPrice),
        thresholdExpo: market.thresholdExpo,
        maxConfidenceBps: market.maxConfidenceBps,
        observationStart: big(market.observationStart),
        observationEnd: big(market.observationEnd),
      },
      {
        fullyVerified: true, // posted via addPostPriceUpdates => Full verification
        feedId: Buffer.from(p.id, "hex"),
        price: BigInt(p.price.price),
        conf: BigInt(p.price.conf),
        expo: p.price.expo,
        publishTime: BigInt(p.price.publish_time),
        prevPublishTime: BigInt(
          p.metadata.prev_publish_time ?? p.price.publish_time
        ),
        postedSlot: 0n,
      },
      BigInt((await connection.getBlockTime(await connection.getSlot()))!)
    );
    show({ hermesUpdate: p, precheck: pre });
    if (!pre.ok)
      throw new Error(`Hermes update rejected by pre-check: ${pre.error}`);
    if (flags["dry-run"]) return;

    const receiver = new PythSolanaReceiver({
      connection,
      wallet: new Wallet(payer) as any,
    });
    const builder = receiver.newTransactionBuilder({
      closeUpdateAccounts: false,
    });
    await builder.addPostPriceUpdates(res.binary.data);
    await builder.addPriceConsumerInstructions(
      async (getPriceUpdateAccount) => [
        {
          instruction: await program.methods
            .finalize()
            .accountsStrict({
              finalizer: me,
              market: a.market,
              priceUpdate: getPriceUpdateAccount("0x" + feed),
            })
            .instruction(),
          signers: [],
          computeUnits: FINALIZE_COMPUTE_UNITS, // tightComputeBudget otherwise starves the consumer
        },
      ]
    );
    const txs = await builder.buildVersionedTransactions({
      computeUnitPriceMicroLamports: 50_000,
      tightComputeBudget: true,
    });
    const sigs = await receiver.provider.sendAll(txs, { skipPreflight: false });
    const after = await program.account.market.fetch(a.market);
    // Price update account is kept (closeUpdateAccounts: false) as public settlement evidence.
    show({ sigs, outcome: after.outcome, evidence: after.settlement });
    const acct = await connection.getAccountInfo(after.settlement.priceUpdate);
    if (acct)
      show({
        onChainEvidence: parsePriceUpdateV2(acct.data),
        owner: acct.owner,
      });
  },

  async help() {
    console.log(`commands:
  setup-mint [--supply=10000]                      create demo mint (no freeze authority) and fund wallet
  mint-info <mint>
  create-market <mint> <marketId> [--cutoff-in=600 --buffer=60 --window=300 --deadline-after-start=900
                 --cost=1000000 --max-sets=100 --benefit=100000 --threshold=20000000000 --expo=-8 --conf-bps=100 --feed=<hex>]
  acquire <creator> <marketId> <qty>
  finalize <creator> <marketId> [--dry-run]        needs PYTH_API_KEY
  expire | redeem | claim | release | recover | status  <creator> <marketId>`);
  },
};

(async () => {
  const cmd = process.argv[2] ?? "help";
  if (!commands[cmd]) throw new Error(`unknown command ${cmd}`);
  console.error(
    `[covenant] ${cmd} rpc=${rpc} wallet=${me.toBase58()} program=${program.programId.toBase58()}`
  );
  await commands[cmd]();
})().catch((e) => {
  console.error(e.logs ?? "", e.message ?? e);
  process.exit(1);
});
