/**
 * Devnet verification of the promise-broken (expiry) lifecycle against the deployed program.
 * Creator = local wallet (also demo mint authority); participant and stranger are ephemeral in-memory
 * keys. Rejected attacks land on-chain as failed transactions with real signatures.
 *
 * Usage: pnpm verify:expiry [--mint=<existing demo mint>]   Output: docs/devnet-expiry-evidence.json
 */
import {
  createMint,
  createTransferCheckedInstruction,
  getMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { excessReserve, marketAddresses, positionPda } from "../sdk";
import {
  MarketRef,
  buildAcquireSetsIx,
  buildClaimBenefitIx,
  buildCreateMarketIx,
  buildExpireIx,
  buildRecoverExcessReserveIx,
  buildRedeemIx,
} from "../sdk/builders";
import {
  SOL_USD_FEED,
  TOKEN,
  bal,
  clusterTime,
  connection,
  creator,
  fundSol,
  program,
  send,
  steps,
  sweepSol,
  waitForClusterTime,
  writeEvidence,
} from "./devnet-common";

(async () => {
  const participant = Keypair.generate();
  const stranger = Keypair.generate();
  await send(
    "fund ephemeral participant + stranger with SOL",
    fundSol([participant, stranger], 0.05 * LAMPORTS_PER_SOL),
    [creator]
  );

  const flag = process.argv.find((a) => a.startsWith("--mint="));
  const mint = flag
    ? new PublicKey(flag.split("=")[1])
    : await createMint(connection, creator, creator.publicKey, null, 6); // no freeze authority
  const mintInfo = await getMint(connection, mint);
  if (mintInfo.freezeAuthority !== null)
    throw new Error("demo mint must not have a freeze authority");
  const creatorAta = (
    await getOrCreateAssociatedTokenAccount(
      connection,
      creator,
      mint,
      creator.publicKey
    )
  ).address;
  const partAta = (
    await getOrCreateAssociatedTokenAccount(
      connection,
      creator,
      mint,
      participant.publicKey
    )
  ).address;
  const strangerAta = (
    await getOrCreateAssociatedTokenAccount(
      connection,
      creator,
      mint,
      stranger.publicKey
    )
  ).address;
  await mintTo(connection, creator, mint, creatorAta, creator, 1_000n * TOKEN);
  await mintTo(connection, creator, mint, partAta, creator, 100n * TOKEN);

  const marketId = BigInt(Date.now());
  const now = await clusterTime();
  const cutoff = now + 40n;
  const m: MarketRef = {
    creator: creator.publicKey,
    marketId,
    collateralMint: mint,
  };
  const a = marketAddresses(creator.publicKey, marketId);
  const terms = {
    ...m,
    oracleFeedId: Buffer.from(SOL_USD_FEED, "hex"),
    thresholdPrice: 200_00000000n,
    thresholdExpo: -8,
    maxConfidenceBps: 100,
    participationCutoff: cutoff,
    observationStart: cutoff + 5n,
    observationEnd: cutoff + 15n,
    settlementDeadline: cutoff + 35n,
    costPerSet: TOKEN,
    maxSets: 100n,
    benefitPerUnit: TOKEN / 10n,
  };
  const start = {
    creator: await bal(creatorAta),
    participant: await bal(partAta),
  };

  await send(
    "create_market: creator funds 20-token guarantee",
    [await buildCreateMarketIx(program, terms)],
    [creator]
  );
  await send(
    "acquire_sets: participant buys 10 complete sets",
    [await buildAcquireSetsIx(program, m, participant.publicKey, 10n)],
    [participant]
  );
  const afterAcquire = {
    collateralVault: await bal(a.collateralVault),
    guaranteeVault: await bal(a.guaranteeVault),
  };
  await send(
    "expire before deadline (attack)",
    [await buildExpireIx(program, m, stranger.publicKey)],
    [stranger],
    "DeadlineNotReached"
  );

  await waitForClusterTime(terms.settlementDeadline, "settlement deadline");

  await send(
    "expire: permissionless, by an unrelated stranger",
    [await buildExpireIx(program, m, stranger.publicKey)],
    [stranger]
  );

  // Unauthorized guarantee withdrawals.
  const recoverAsStranger = await buildRecoverExcessReserveIx(program, {
    ...m,
    creator: stranger.publicKey,
  });
  recoverAsStranger.keys[1].pubkey = a.market; // real market, stranger as signer
  recoverAsStranger.keys[2].pubkey = a.guarantee;
  recoverAsStranger.keys[4].pubkey = a.guaranteeVault;
  await send(
    "recover_excess_reserve signed by non-creator (attack)",
    [recoverAsStranger],
    [stranger],
    "ConstraintHasOne"
  );
  await send(
    "direct SPL transfer out of guarantee vault by creator (attack)",
    [
      createTransferCheckedInstruction(
        a.guaranteeVault,
        mint,
        creatorAta,
        creator.publicKey,
        1n,
        6
      ),
    ],
    [creator],
    "TokenOwnerMismatch"
  );
  await send(
    "claim_benefit by stranger with no position (attack)",
    [await buildClaimBenefitIx(program, m, stranger.publicKey)],
    [stranger],
    "AccountNotInitialized"
  );

  const g0 = await program.account.guarantee.fetch(a.guarantee);
  const expected = excessReserve({
    fundedReserve: BigInt(g0.fundedReserve.toString()),
    totalClaimed: BigInt(g0.totalClaimed.toString()),
    releasedAmount: BigInt(g0.releasedAmount.toString()),
    issuedSets: 10n,
    benefitPerUnit: BigInt(g0.benefitPerUnit.toString()),
  });
  const c0 = await bal(creatorAta);
  await send(
    "recover_excess_reserve: creator takes only unallocated reserve",
    [await buildRecoverExcessReserveIx(program, m)],
    [creator]
  );
  const recovered = (await bal(creatorAta)) - c0;

  const p0 = await bal(partAta);
  await send(
    "redeem: participant underlying refund",
    [await buildRedeemIx(program, m, participant.publicKey)],
    [participant]
  );
  const refund = (await bal(partAta)) - p0;
  const p1 = await bal(partAta);
  await send(
    "claim_benefit: participant deadline compensation",
    [await buildClaimBenefitIx(program, m, participant.publicKey)],
    [participant]
  );
  const compensation = (await bal(partAta)) - p1;

  await send(
    "duplicate claim_benefit (attack)",
    [await buildClaimBenefitIx(program, m, participant.publicKey)],
    [participant],
    "BenefitAlreadyClaimed"
  );
  await send(
    "duplicate redeem (attack)",
    [await buildRedeemIx(program, m, participant.publicKey)],
    [participant],
    "AlreadyRedeemed"
  );
  await send(
    "duplicate recover_excess_reserve (attack)",
    [await buildRecoverExcessReserveIx(program, m)],
    [creator],
    "NoExcessReserve"
  );

  const market = await program.account.market.fetch(a.market);
  const g = await program.account.guarantee.fetch(a.guarantee);
  const position = await program.account.position.fetch(
    positionPda(a.market, participant.publicKey)
  );
  const end = {
    creator: await bal(creatorAta),
    participant: await bal(partAta),
  };
  const vaults = {
    collateral: await bal(a.collateralVault),
    guarantee: await bal(a.guaranteeVault),
  };
  const liability = 2n * 10n * (TOKEN / 10n);
  const checks = {
    guaranteeFundedExactly20: afterAcquire.guaranteeVault === 20n * TOKEN,
    collateralDeposited10: afterAcquire.collateralVault === 10n * TOKEN,
    recoveredEqualsExcess:
      recovered === expected.excess && recovered === 20n * TOKEN - liability,
    outstandingLiabilityAtRecovery: expected.outstanding === liability,
    refundEqualsDeposit: refund === 10n * TOKEN,
    compensationEquals2xUnitsxB: compensation === liability,
    bothVaultsEmpty: vaults.collateral === 0n && vaults.guarantee === 0n,
    creatorNetCostEqualsCompensation: start.creator - end.creator === liability,
    participantNetGainEqualsCompensation:
      end.participant - start.participant === liability,
    conservation:
      start.creator + start.participant ===
      end.creator + end.participant + vaults.collateral + vaults.guarantee,
    statusExpiredTriggered:
      "expired" in market.status && "triggered" in g.status,
    accounting:
      BigInt(g.totalClaimed.toString()) === liability &&
      BigInt(g.releasedAmount.toString()) === 20n * TOKEN - liability &&
      BigInt(market.collateralRedeemed.toString()) === 10n * TOKEN &&
      position.collateralRedeemed &&
      position.compensationClaimed,
  };
  const evidence = {
    cluster: "devnet",
    programId: program.programId.toBase58(),
    verifiedAt: new Date().toISOString(),
    mint: {
      address: mint.toBase58(),
      decimals: mintInfo.decimals,
      mintAuthority: mintInfo.mintAuthority?.toBase58() ?? null,
      freezeAuthority: null,
    },
    accounts: {
      ...Object.fromEntries(
        Object.entries(a).map(([k, v]) => [k, v.toBase58()])
      ),
      marketId: marketId.toString(),
      creator: creator.publicKey.toBase58(),
      participant: participant.publicKey.toBase58(),
      stranger: stranger.publicKey.toBase58(),
    },
    amounts: {
      start,
      end,
      vaults,
      recovered,
      refund,
      compensation,
      outstandingLiabilityAtRecovery: expected.outstanding,
    },
    checks,
    steps,
  };
  writeEvidence("devnet-expiry-evidence.json", evidence);
  console.log(JSON.stringify(checks, null, 2));
  await sweepSol([participant, stranger]);
  if (!Object.values(checks).every(Boolean)) process.exit(1);
  void strangerAta; // created so the non-creator recover attempt reaches the has_one check
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
