/**
 * Devnet verification of the promise-kept (timely settlement) lifecycle against the deployed program,
 * using genuine authenticated Pyth data: Hermes historical updates (PYTH_API_KEY, read from the
 * environment or a git-ignored .env, never printed) posted through the Pyth Solana receiver with full
 * Wormhole verification. An unrelated wallet posts and finalizes (permissionless settlement).
 *
 * Usage: pnpm verify:timely [--mint=<existing demo mint>]   Output: docs/devnet-timely-evidence.json
 */
import { Wallet } from "@anchor-lang/core";
import {
  createMint,
  getMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import {
  MAX_ORACLE_CLOCK_SKEW_SECS,
  PYTH_RECEIVER_PROGRAM_ID,
  checkObservation,
  marketAddresses,
  parsePriceUpdateV2,
  positionPda,
} from "../sdk";
import {
  MarketRef,
  FINALIZE_COMPUTE_UNITS,
  buildAcquireSetsIx,
  buildClaimBenefitIx,
  buildCreateMarketIx,
  buildExpireIx,
  buildFinalizeIx,
  buildRedeemIx,
  buildReleaseReserveIx,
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
  record,
  send,
  steps,
  sweepSol,
  waitForClusterTime,
  writeEvidence,
} from "./devnet-common";

const HERMES = process.env.HERMES_URL ?? "https://pyth.dourolabs.app/hermes";

(async () => {
  const key = process.env.PYTH_API_KEY;
  if (!key) throw new Error("PYTH_API_KEY is not set (environment or .env)");
  const { HermesClient } = await import("@pythnetwork/hermes-client");
  const { PythSolanaReceiver } = await import(
    "@pythnetwork/pyth-solana-receiver"
  );
  const hermes = new HermesClient(HERMES, { accessToken: key });

  const participant = Keypair.generate();
  const stranger = Keypair.generate(); // unrelated third party: posts oracle data, finalizes, releases
  await send(
    "fund ephemeral participant + third party with SOL",
    [
      ...fundSol([participant], 0.05 * LAMPORTS_PER_SOL),
      ...fundSol([stranger], 0.12 * LAMPORTS_PER_SOL),
    ],
    [creator]
  );

  const flag = process.argv.find((a) => a.startsWith("--mint="));
  const mint = flag
    ? new PublicKey(flag.split("=")[1])
    : await createMint(connection, creator, creator.publicKey, null, 6);
  const mintInfo = await getMint(connection, mint);
  if (mintInfo.freezeAuthority !== null)
    throw new Error("demo mint must not have a freeze authority");
  const ataOf = async (owner: PublicKey) =>
    (await getOrCreateAssociatedTokenAccount(connection, creator, mint, owner))
      .address;
  const creatorAta = await ataOf(creator.publicKey);
  const partAta = await ataOf(participant.publicKey);
  const strangerAta = await ataOf(stranger.publicKey);
  await mintTo(connection, creator, mint, creatorAta, creator, 100n * TOKEN);
  await mintTo(connection, creator, mint, partAta, creator, 100n * TOKEN);

  // Threshold = current SOL/USD rounded down to the cent: the outcome is decided by the observation.
  const latest = (await hermes.getLatestPriceUpdates([SOL_USD_FEED])).parsed![0]
    .price;
  if (latest.expo !== -8) throw new Error(`unexpected expo ${latest.expo}`);
  const threshold = (BigInt(latest.price) / 1_000_000n) * 1_000_000n;

  const marketId = BigInt(Date.now());
  const now = await clusterTime();
  const S = now + 45n;
  const m: MarketRef = {
    creator: creator.publicKey,
    marketId,
    collateralMint: mint,
  };
  const a = marketAddresses(creator.publicKey, marketId);
  const terms = {
    ...m,
    oracleFeedId: Buffer.from(SOL_USD_FEED, "hex"),
    thresholdPrice: threshold,
    thresholdExpo: -8,
    maxConfidenceBps: 100,
    participationCutoff: S,
    observationStart: S,
    observationEnd: S + 60n,
    settlementDeadline: S + 600n,
    costPerSet: TOKEN,
    maxSets: 100n,
    benefitPerUnit: TOKEN / 10n,
  };
  const start = {
    creator: await bal(creatorAta),
    participant: await bal(partAta),
    stranger: await bal(strangerAta),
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
    "release_reserve before finalization (attack)",
    [await buildReleaseReserveIx(program, m, stranger.publicKey)],
    [stranger],
    "MarketNotFinalized"
  );

  await waitForClusterTime(S + 15n, "observation window to open");

  // Hermes historical endpoint: first update at or after the requested timestamp.
  const fetchAt = async (t: bigint) => {
    const r = await hermes.getPriceUpdatesAtTimestamp(
      Number(t),
      [SOL_USD_FEED],
      { encoding: "base64", parsed: true }
    );
    const p = r.parsed![0];
    return {
      binary: r.binary.data,
      parsed: p,
      update: {
        fullyVerified: true, // addPostPriceUpdates posts with full Wormhole verification
        feedId: Buffer.from(p.id, "hex"),
        price: BigInt(p.price.price),
        conf: BigInt(p.price.conf),
        expo: p.price.expo,
        publishTime: BigInt(p.price.publish_time),
        prevPublishTime: BigInt(p.metadata.prev_publish_time!),
        postedSlot: 0n,
      },
    };
  };
  const first = await fetchAt(S);
  const later = await fetchAt(S + 10n);
  const clock = await clusterTime();
  const preFirst = checkObservation(terms, first.update, clock);
  const preLater = checkObservation(terms, later.update, clock);
  console.log("hermes first:", {
    publish: first.parsed.price.publish_time,
    prev: first.parsed.metadata.prev_publish_time,
    price: first.parsed.price.price,
    precheck: preFirst,
  });
  console.log("hermes later:", {
    publish: later.parsed.price.publish_time,
    prev: later.parsed.metadata.prev_publish_time,
    precheck: preLater,
  });
  if (!preFirst.ok) throw new Error(`first update fails pre-check`);

  const receiver = new PythSolanaReceiver({
    connection,
    wallet: new Wallet(stranger) as any,
  });
  /** Posts `binary` through the receiver (kept as evidence) and runs finalize in the same flow. */
  async function postAndFinalize(
    label: string,
    binary: string[],
    expectFail?: string
  ) {
    const builder = receiver.newTransactionBuilder({
      closeUpdateAccounts: false,
    });
    await builder.addPostPriceUpdates(binary);
    let priceUpdate: PublicKey | undefined;
    await builder.addPriceConsumerInstructions(async (get) => {
      priceUpdate = get("0x" + SOL_USD_FEED);
      return [
        {
          instruction: await buildFinalizeIx(
            program,
            m,
            stranger.publicKey,
            priceUpdate
          ),
          signers: [],
          computeUnits: FINALIZE_COMPUTE_UNITS, // tightComputeBudget otherwise starves the consumer
        },
      ];
    });
    const txs = await builder.buildVersionedTransactions({
      computeUnitPriceMicroLamports: 50_000,
      tightComputeBudget: true,
    });
    for (const [i, { tx, signers }] of txs.entries()) {
      const last = i === txs.length - 1;
      tx.sign([stranger, ...signers]);
      const sig = await connection.sendRawTransaction(tx.serialize(), {
        skipPreflight: last && !!expectFail,
      });
      await record(
        last
          ? label
          : `${label}: pyth receiver posts/verifies VAA (${i + 1}/${
              txs.length - 1
            })`,
        sig,
        last ? expectFail : undefined
      );
    }
    return priceUpdate!;
  }

  await postAndFinalize(
    "finalize with a genuine later in-window update (attack: not first)",
    later.binary,
    "ObservationNotFirstInWindow"
  );
  const evidenceAccount = await postAndFinalize(
    "finalize: third party posts first update at observation_start and settles",
    first.binary
  );

  const market = await program.account.market.fetch(a.market);
  const onchain = parsePriceUpdateV2(
    (await connection.getAccountInfo(evidenceAccount))!.data
  );
  const evidenceOwner = (await connection.getAccountInfo(evidenceAccount))!
    .owner;

  await send(
    "duplicate finalize (attack)",
    [await buildFinalizeIx(program, m, stranger.publicKey, evidenceAccount)],
    [stranger],
    "MarketAlreadyFinalized"
  );
  await send(
    "claim_benefit after timely settlement (attack: promise kept)",
    [await buildClaimBenefitIx(program, m, participant.publicKey)],
    [participant],
    "MarketNotExpired"
  );
  await send(
    "expire a finalized market (attack)",
    [await buildExpireIx(program, m, stranger.publicKey)],
    [stranger],
    "MarketAlreadyFinalized"
  );
  const redirect = await buildReleaseReserveIx(program, m, stranger.publicKey);
  redirect.keys[5].pubkey = strangerAta; // creator_token_account -> third party's account
  await send(
    "release_reserve redirected to a non-creator account (attack)",
    [redirect],
    [stranger],
    "ConstraintTokenOwner"
  );

  const c0 = await bal(creatorAta);
  await send(
    "release_reserve: permissionless, reserve returns to creator",
    [await buildReleaseReserveIx(program, m, stranger.publicKey)],
    [stranger]
  );
  const released = (await bal(creatorAta)) - c0;
  await send(
    "duplicate release_reserve (attack)",
    [await buildReleaseReserveIx(program, m, stranger.publicKey)],
    [stranger],
    "GuaranteeNotActive"
  );

  const p0 = await bal(partAta);
  await send(
    "redeem: participant collects winning units x C",
    [await buildRedeemIx(program, m, participant.publicKey)],
    [participant]
  );
  const payout = (await bal(partAta)) - p0;
  await send(
    "duplicate redeem (attack)",
    [await buildRedeemIx(program, m, participant.publicKey)],
    [participant],
    "AlreadyRedeemed"
  );

  const g = await program.account.guarantee.fetch(a.guarantee);
  const finalMarket = await program.account.market.fetch(a.market);
  const position = await program.account.position.fetch(
    positionPda(a.market, participant.publicKey)
  );
  const end = {
    creator: await bal(creatorAta),
    participant: await bal(partAta),
    stranger: await bal(strangerAta),
  };
  const vaults = {
    collateral: await bal(a.collateralVault),
    guarantee: await bal(a.guaranteeVault),
  };
  const ev = market.settlement;
  const n = (v: { toString(): string }) => BigInt(v.toString());
  const outcome = Object.keys(market.outcome)[0];
  const checks = {
    guaranteeFundedExactly20: afterAcquire.guaranteeVault === 20n * TOKEN,
    collateralDeposited10: afterAcquire.collateralVault === 10n * TOKEN,
    hermesReturnedFirstUpdateAtObservationStart:
      first.update.prevPublishTime < S && first.update.publishTime >= S,
    evidenceMatchesHermes:
      n(ev.publishTime) === first.update.publishTime &&
      n(ev.prevPublishTime) === first.update.prevPublishTime &&
      n(ev.price) === first.update.price &&
      n(ev.conf) === first.update.conf &&
      ev.expo === first.update.expo,
    evidenceAccountReceiverOwnedFullyVerified:
      evidenceOwner.equals(PYTH_RECEIVER_PROGRAM_ID) &&
      onchain.fullyVerified &&
      onchain.feedId.toString("hex") === SOL_USD_FEED &&
      onchain.publishTime === first.update.publishTime &&
      ev.priceUpdate.equals(evidenceAccount),
    firstObservationInWindow:
      n(ev.prevPublishTime) < S &&
      S <= n(ev.publishTime) &&
      n(ev.publishTime) <= terms.observationEnd,
    finalizedBeforeDeadline: n(ev.finalizedAt) < terms.settlementDeadline,
    publishTimeWithinClockSkew:
      n(ev.publishTime) <= n(ev.finalizedAt) + MAX_ORACLE_CLOCK_SKEW_SECS,
    finalizerIsThirdParty: ev.finalizer.equals(stranger.publicKey),
    outcomeMatchesThreshold:
      preFirst.ok &&
      outcome === preFirst.outcome &&
      outcome === (first.update.price >= threshold ? "yes" : "no"),
    reserveReleasedToCreatorInFull: released === 20n * TOKEN,
    payoutEqualsWinningUnitsTimesC: payout === 10n * TOKEN,
    bothVaultsEmpty: vaults.collateral === 0n && vaults.guarantee === 0n,
    creatorMadeWhole: end.creator === start.creator,
    participantMadeWhole: end.participant === start.participant,
    thirdPartyGainedNothing: end.stranger === start.stranger,
    conservation:
      start.creator + start.participant + start.stranger ===
      end.creator +
        end.participant +
        end.stranger +
        vaults.collateral +
        vaults.guarantee,
    statusFinalizedReleased:
      "finalized" in finalMarket.status &&
      "released" in g.status &&
      n(g.releasedAmount) === 20n * TOKEN &&
      n(g.totalClaimed) === 0n &&
      position.collateralRedeemed &&
      !position.compensationClaimed,
  };
  writeEvidence("devnet-timely-evidence.json", {
    cluster: "devnet",
    programId: program.programId.toBase58(),
    verifiedAt: new Date().toISOString(),
    oracle: {
      source: "Pyth Hermes getPriceUpdatesAtTimestamp (authenticated)",
      feedId: SOL_USD_FEED,
      receiverProgram: PYTH_RECEIVER_PROGRAM_ID.toBase58(),
      priceUpdateAccount: evidenceAccount.toBase58(),
      thresholdPrice: threshold,
      thresholdExpo: -8,
      observation: {
        price: first.update.price,
        conf: first.update.conf,
        expo: first.update.expo,
        publishTime: first.update.publishTime,
        prevPublishTime: first.update.prevPublishTime,
      },
      rejectedLaterUpdate: {
        publishTime: later.update.publishTime,
        prevPublishTime: later.update.prevPublishTime,
      },
      outcome,
      finalizedAt: n(ev.finalizedAt),
      finalizedSlot: n(ev.finalizedSlot),
    },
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
      thirdParty: stranger.publicKey.toBase58(),
    },
    timeline: {
      participationCutoff: terms.participationCutoff,
      observationStart: terms.observationStart,
      observationEnd: terms.observationEnd,
      settlementDeadline: terms.settlementDeadline,
    },
    amounts: { start, end, vaults, released, payout },
    checks,
    steps,
  });
  console.log(JSON.stringify(checks, null, 2));
  await sweepSol([participant, stranger]);
  if (!Object.values(checks).every(Boolean)) process.exit(1);
})().catch((e) => {
  console.error(
    String(e?.stack ?? e)
      .split(process.env.PYTH_API_KEY || "\u0000")
      .join("<redacted>")
  );
  process.exit(1);
});
