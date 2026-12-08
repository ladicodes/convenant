/**
 * Devnet end-to-end for Covenant x Predict pm-AMM, with real transactions and pm-AMM's devnet mUSDC.
 *
 *   Market E (always): create by CPI -> seed liquidity -> trader swaps on the pm-AMM -> cover ->
 *   cover after cutoff (attack) -> expire -> claim benefit -> release excess -> collect creator fees.
 *   Market F (PYTH_API_KEY set): create -> swap -> cover -> finalize_amm from an authenticated Pyth
 *   update (resolves the pm-AMM) -> withdraw covered -> claim pm-AMM winnings -> release reserve.
 *
 * Writes docs/devnet-amm-evidence.json. Wallet: WALLET (creator); traders are ephemeral.
 */
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { ComputeBudgetProgram, Keypair, PublicKey } from "@solana/web3.js";
import fs from "fs";
import path from "path";
import {
  DEVNET_CUSD,
  PM_PROTOCOL_DAO,
  SwapDirection,
  ammBenefit,
  ammRequiredReserve,
  buildClaimAmmBenefitIx,
  buildCollectAmmFeesIx,
  buildCoverIx,
  buildCreateAmmMarketIx,
  buildExpireAmmIx,
  buildFinalizeAmmIx,
  buildReleaseAmmReserveIx,
  buildWithdrawCoveredIx,
  coverAddresses,
  parsePmMarket,
  pmAddresses,
  pmClaimWinningsIx,
  pmDepositLiquidityIx,
  pmSwapIx,
} from "../sdk/amm";
import {
  SOL_USD_FEED,
  TOKEN,
  bal,
  clusterTime,
  connection,
  creator,
  fundSol,
  program,
  record,
  send,
  steps,
  sweepSol,
  waitForClusterTime,
} from "./devnet-common";

const CU = ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 });
// Collateral: Covenant's devnet cUSD, minted by the faucet key (pm-AMM accepts any SPL mint).
const DEVNET_MUSDC = DEVNET_CUSD;
const faucetKey = Keypair.fromSecretKey(
  Uint8Array.from(
    JSON.parse(
      fs.readFileSync(
        process.env.FAUCET_KEYPAIR ??
          path.join(__dirname, "../.secrets/faucet-keypair.json"),
        "utf8"
      )
    )
  )
);
const BENEFIT = TOKEN / 10n; // 0.1 mUSDC per covered token
const MAX_COVERED = 100n * TOKEN;
const LIQUIDITY = 100n * TOKEN;
const ata = (mint: PublicKey, owner: PublicKey) =>
  getAssociatedTokenAddressSync(mint, owner, true);

async function faucet(owner: PublicKey, need: bigint) {
  const to = ata(DEVNET_MUSDC, owner);
  await send(
    `faucet mints ${need / TOKEN} cUSD`,
    [
      createAssociatedTokenAccountIdempotentInstruction(
        creator.publicKey,
        to,
        owner,
        DEVNET_MUSDC
      ),
      createMintToInstruction(DEVNET_MUSDC, to, faucetKey.publicKey, need),
    ],
    [creator, faucetKey]
  );
}

async function createMarket(label: string, settleWindow: boolean) {
  const id =
    BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000));
  const now = await clusterTime();
  const cutoff = now + 360n;
  const obsStart = cutoff + 40n;
  const obsEnd = obsStart + (settleWindow ? 120n : 30n);
  const deadline = obsEnd + (settleWindow ? 240n : 30n);
  const terms = {
    ammMarketId: id,
    collateralMint: DEVNET_MUSDC,
    creator: creator.publicKey,
    name: `SOL >= $${label === "F" ? 1 : 100000} (Covenant ${label})`,
    initialPriceBps: 5000,
    oracleFeedId: Buffer.from(SOL_USD_FEED, "hex"),
    // F: YES certainly wins (SOL >= $1). E: threshold irrelevant (never settled on time).
    thresholdPrice: label === "F" ? 100_000_000n : 10_000_000_000_000n,
    thresholdExpo: -8,
    maxConfidenceBps: 100,
    participationCutoff: cutoff,
    observationStart: obsStart,
    observationEnd: obsEnd,
    settlementDeadline: deadline,
    benefitPerToken: BENEFIT,
    maxCovered: MAX_COVERED,
    decimals: 6,
  };
  await send(
    `[${label}] create_amm_market (pm-AMM market created by CPI, reserve locked)`,
    [CU, await buildCreateAmmMarketIx(program, terms)],
    [creator]
  );
  await send(
    `[${label}] creator seeds pm-AMM liquidity`,
    [
      CU,
      pmDepositLiquidityIx(
        { ammMarketId: id, collateralMint: DEVNET_MUSDC },
        creator.publicKey,
        ata(DEVNET_MUSDC, creator.publicKey),
        LIQUIDITY
      ),
    ],
    [creator]
  );
  return {
    id,
    terms,
    pm: pmAddresses(id),
    c: coverAddresses(pmAddresses(id).market, program.programId),
  };
}
type M = Awaited<ReturnType<typeof createMarket>>;

async function tradeAndCover(
  m: M,
  label: string,
  t: Keypair,
  dir: SwapDirection
) {
  const ref = { ammMarketId: m.id, collateralMint: DEVNET_MUSDC };
  const yes = ata(m.pm.yesMint, t.publicKey);
  const no = ata(m.pm.noMint, t.publicKey);
  await send(
    `[${label}] trader buys on the pm-AMM curve (swap)`,
    [
      CU,
      createAssociatedTokenAccountIdempotentInstruction(
        t.publicKey,
        yes,
        t.publicKey,
        m.pm.yesMint
      ),
      createAssociatedTokenAccountIdempotentInstruction(
        t.publicKey,
        no,
        t.publicKey,
        m.pm.noMint
      ),
      pmSwapIx(
        ref,
        {
          signer: t.publicKey,
          userCollateral: ata(DEVNET_MUSDC, t.publicKey),
          userYes: yes,
          userNo: no,
          daoCollateral: ata(DEVNET_MUSDC, PM_PROTOCOL_DAO),
          direction: dir,
          amountIn: 20n * TOKEN,
          minOutput: 1n,
        },
        program.programId
      ),
    ],
    [t]
  );
  const y = await bal(yes);
  const n = await bal(no);
  await send(
    `[${label}] trader covers pm-AMM tokens`,
    [await buildCoverIx(program, m.id, { owner: t.publicKey }, y, n)],
    [t]
  );
  return { yes: y, no: n };
}

async function main() {
  const withPyth = !!process.env.PYTH_API_KEY;
  console.log(
    `program ${program.programId.toBase58()}  creator ${creator.publicKey.toBase58()}  pyth: ${withPyth}`
  );
  const trader = Keypair.generate();
  const stranger = Keypair.generate();
  await send(
    "fund ephemeral trader and stranger with SOL",
    fundSol([trader, stranger], 50_000_000),
    [creator]
  );
  await send(
    "protocol DAO mUSDC account exists (idempotent)",
    [
      createAssociatedTokenAccountIdempotentInstruction(
        creator.publicKey,
        ata(DEVNET_MUSDC, PM_PROTOCOL_DAO),
        PM_PROTOCOL_DAO,
        DEVNET_MUSDC
      ),
    ],
    [creator]
  );
  await faucet(
    creator.publicKey,
    2n * (LIQUIDITY + ammRequiredReserve(MAX_COVERED, BENEFIT, 6))
  );
  await faucet(trader.publicKey, 40n * TOKEN);

  const E = await createMarket("E", false);
  const pmE = parsePmMarket(
    (await connection.getAccountInfo(E.pm.market))!.data
  );
  const eCov = await tradeAndCover(E, "E", trader, SwapDirection.UsdcToYes);
  const F = withPyth ? await createMarket("F", true) : null;
  const fCov = F
    ? await tradeAndCover(F, "F", trader, SwapDirection.UsdcToYes)
    : null;

  await waitForClusterTime(E.terms.participationCutoff + 2n, "cutoff");
  await send(
    "[E] cover after cutoff (attack)",
    [await buildCoverIx(program, E.id, { owner: trader.publicKey }, 1n, 0n)],
    [trader],
    "ParticipationClosed"
  );

  const checks: Record<string, boolean> = {
    pmAuthorityIsCovenantPda: pmE.authority.equals(E.c.authority),
    pmEndTsIsCutoff: pmE.endTs === E.terms.participationCutoff,
  };

  if (F) {
    const { HermesClient } = await import("@pythnetwork/hermes-client");
    const { PythSolanaReceiver } = await import(
      "@pythnetwork/pyth-solana-receiver"
    );
    const { Wallet } = await import("@anchor-lang/core");
    const hermes = new HermesClient(
      process.env.HERMES_URL ?? "https://pyth.dourolabs.app/hermes",
      { accessToken: process.env.PYTH_API_KEY }
    );
    await waitForClusterTime(
      F.terms.observationStart + 15n,
      "[F] observation window"
    );
    const r = await hermes.getPriceUpdatesAtTimestamp(
      Number(F.terms.observationStart),
      [SOL_USD_FEED],
      { encoding: "base64", parsed: true }
    );
    const receiver = new PythSolanaReceiver({
      connection,
      wallet: new Wallet(stranger) as any,
    });
    const builder = receiver.newTransactionBuilder({
      closeUpdateAccounts: false,
    });
    await builder.addPostPriceUpdates(r.binary.data);
    await builder.addPriceConsumerInstructions(async (get) => [
      {
        instruction: await buildFinalizeAmmIx(
          program,
          F.id,
          stranger.publicKey,
          get("0x" + SOL_USD_FEED)
        ),
        signers: [],
        computeUnits: 200_000,
      },
    ]);
    const txs = await builder.buildVersionedTransactions({
      computeUnitPriceMicroLamports: 50_000,
      tightComputeBudget: true,
    });
    for (const [i, { tx, signers }] of txs.entries()) {
      tx.sign([stranger, ...signers]);
      await record(
        i === txs.length - 1
          ? "[F] finalize_amm from authenticated Pyth (resolves the pm-AMM)"
          : `[F] pyth receiver posts VAA (${i + 1})`,
        await connection.sendRawTransaction(tx.serialize())
      );
    }
    const pmF = parsePmMarket(
      (await connection.getAccountInfo(F.pm.market))!.data
    );
    checks.pmResolvedByCovenant = pmF.resolved && pmF.winningSide === 1;
    const ref = { ammMarketId: F.id, collateralMint: DEVNET_MUSDC };
    const before = await bal(ata(DEVNET_MUSDC, trader.publicKey));
    await send(
      "[F] withdraw covered tokens + claim pm-AMM winnings",
      [
        CU,
        await buildWithdrawCoveredIx(program, F.id, {
          owner: trader.publicKey,
        }),
        pmClaimWinningsIx(ref, {
          signer: trader.publicKey,
          userYes: ata(F.pm.yesMint, trader.publicKey),
          userNo: ata(F.pm.noMint, trader.publicKey),
          userCollateral: ata(DEVNET_MUSDC, trader.publicKey),
        }),
      ],
      [trader]
    );
    checks.winningsPaidOnePerToken =
      (await bal(ata(DEVNET_MUSDC, trader.publicKey))) - before === fCov!.yes;
    await send(
      "[F] release reserve to creator",
      [
        await buildReleaseAmmReserveIx(
          program,
          ref,
          stranger.publicKey,
          creator.publicKey
        ),
      ],
      [stranger]
    );
    checks.finalizedReserveEmpty = (await bal(F.c.reserveVault)) === 0n;
  }

  await waitForClusterTime(
    E.terms.settlementDeadline + 2n,
    "[E] settlement deadline"
  );
  const refE = { ammMarketId: E.id, collateralMint: DEVNET_MUSDC };
  await send(
    "[E] expire_amm (permissionless)",
    [await buildExpireAmmIx(program, E.id, stranger.publicKey)],
    [stranger]
  );
  const b0 = await bal(ata(DEVNET_MUSDC, trader.publicKey));
  await send(
    "[E] claim deadline benefit",
    [await buildClaimAmmBenefitIx(program, refE, trader.publicKey)],
    [trader]
  );
  const benefit = ammBenefit(eCov.yes + eCov.no, BENEFIT, 6);
  checks.benefitPaidExactly =
    (await bal(ata(DEVNET_MUSDC, trader.publicKey))) - b0 === benefit;
  await send(
    "[E] claim benefit twice (attack)",
    [await buildClaimAmmBenefitIx(program, refE, trader.publicKey)],
    [trader],
    "BenefitAlreadyClaimed"
  );
  await send(
    "[E] release excess reserve to creator",
    [
      await buildReleaseAmmReserveIx(
        program,
        refE,
        stranger.publicKey,
        creator.publicKey
      ),
    ],
    [stranger]
  );
  checks.expiredReserveEmpty = (await bal(E.c.reserveVault)) === 0n;
  const fees = await bal(E.c.feeVault);
  checks.creatorFeeAccrued = fees > 0n;
  await send(
    "[E] collect creator swap fees",
    [
      await buildCollectAmmFeesIx(
        program,
        refE,
        stranger.publicKey,
        creator.publicKey
      ),
    ],
    [stranger]
  );
  await send(
    "[E] withdraw covered tokens after expiry",
    [await buildWithdrawCoveredIx(program, E.id, { owner: trader.publicKey })],
    [trader]
  );

  await sweepSol([trader, stranger]);
  const evidence = {
    cluster: "devnet",
    programId: program.programId.toBase58(),
    pmAmmProgramId: "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
    collateralMint: DEVNET_MUSDC.toBase58(),
    generatedAt: new Date().toISOString(),
    pythSettlementRun: withPyth,
    markets: Object.fromEntries(
      [
        ["expiry", E],
        ["finalize", F],
      ]
        .filter(([, m]) => m)
        .map(([k, m]: any) => [
          k,
          {
            ammMarketId: m.id.toString(),
            pmMarket: m.pm.market.toBase58(),
            cover: m.c.cover.toBase58(),
            yesMint: m.pm.yesMint.toBase58(),
            noMint: m.pm.noMint.toBase58(),
          },
        ])
    ),
    amounts: {
      benefit: benefit.toString(),
      creatorFees: fees.toString(),
      coveredE: (eCov.yes + eCov.no).toString(),
    },
    checks,
    steps,
  };
  fs.writeFileSync(
    path.join(__dirname, "../docs/devnet-amm-evidence.json"),
    JSON.stringify(evidence, null, 2) + "\n"
  );
  const failed = Object.entries(checks).filter(([, v]) => !v);
  console.log(
    failed.length
      ? `CHECKS FAILED: ${JSON.stringify(failed)}`
      : "ALL CHECKS PASSED"
  );
  if (failed.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
