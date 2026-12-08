/**
 * Covenant x Predict pm-AMM, end to end against the real pm-AMM and Metaplex binaries dumped from
 * devnet (tests/fixtures/programs). Covers market creation by CPI, trading on the pm-AMM curve,
 * covering, Pyth settlement resolving the pm-AMM, the expiry benefit, late resolution, reserve
 * release and creator fees.
 */
import { ComputeBudgetProgram, Keypair, PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import path from "path";
import {
  PM_AMM_PROGRAM_ID,
  PM_PROTOCOL_DAO,
  SwapDirection,
  TOKEN_METADATA_PROGRAM_ID,
  ammBenefit,
  ammPositionPda,
  ammRequiredReserve,
  buildClaimAmmBenefitIx,
  buildCollectAmmFeesIx,
  buildCoverIx,
  buildCreateAmmMarketIx,
  buildExpireAmmIx,
  buildFinalizeAmmIx,
  buildReleaseAmmReserveIx,
  buildResolveAmmLateIx,
  buildUncoverIx,
  buildWithdrawCoveredIx,
  coverAddresses,
  parsePmMarket,
  pmAddresses,
  pmClaimWinningsIx,
  pmDepositLiquidityIx,
  pmResolveMarketIx,
  pmSwapIx,
} from "../sdk/amm";
import { DECIMALS, ERR, TOKEN } from "./helpers";
import { User, World, world } from "./world";

const FIX = path.join(__dirname, "fixtures/programs");
const FEED = Buffer.alloc(32, 9);
const BENEFIT = TOKEN / 10n; // 0.1 per covered token
const MAX_COVERED = 100n * TOKEN;
const CU = ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 });

interface Amm {
  id: bigint;
  pm: ReturnType<typeof pmAddresses>;
  c: ReturnType<typeof coverAddresses>;
  cutoff: bigint;
  obsStart: bigint;
  obsEnd: bigint;
  deadline: bigint;
  dao: PublicKey;
}

function setup() {
  const w = world();
  w.env.svm.addProgramFromFile(PM_AMM_PROGRAM_ID, path.join(FIX, "pm_amm.so"));
  w.env.svm.addProgramFromFile(
    TOKEN_METADATA_PROGRAM_ID,
    path.join(FIX, "mpl_token_metadata.so")
  );
  return w;
}

let nextId = 1_000n;

async function createAmm(w: World): Promise<Amm> {
  const id = nextId++;
  const now = w.env.now();
  const cutoff = now + 600n;
  const obsStart = cutoff + 30n;
  const obsEnd = obsStart + 120n;
  const deadline = obsEnd + 300n;
  w.env.ok(
    [
      CU,
      await buildCreateAmmMarketIx(w.env.program, {
        creator: w.creator.kp.publicKey,
        collateralMint: w.mint,
        creatorToken: w.creator.token,
        ammMarketId: id,
        name: "SOL above $200",
        initialPriceBps: 5000,
        oracleFeedId: FEED,
        thresholdPrice: 200_00000000n,
        thresholdExpo: -8,
        maxConfidenceBps: 100,
        participationCutoff: cutoff,
        observationStart: obsStart,
        observationEnd: obsEnd,
        settlementDeadline: deadline,
        benefitPerToken: BENEFIT,
        maxCovered: MAX_COVERED,
        decimals: DECIMALS,
      }),
    ],
    [w.creator.kp]
  );
  const pm = pmAddresses(id);
  const c = coverAddresses(pm.market, w.env.program.programId);
  w.tokenAccounts.push(c.reserveVault, c.feeVault, pm.vault);
  // Creator seeds the pool as the first LP.
  w.env.ok(
    [
      CU,
      pmDepositLiquidityIx(
        { ammMarketId: id, collateralMint: w.mint },
        w.creator.kp.publicKey,
        w.creator.token,
        200n * TOKEN
      ),
    ],
    [w.creator.kp]
  );
  const dao = w.env.createTokenAccount(w.mint, PM_PROTOCOL_DAO);
  w.tokenAccounts.push(dao);
  return { id, pm, c, cutoff, obsStart, obsEnd, deadline, dao };
}

interface Trader extends User {
  yes: PublicKey;
  no: PublicKey;
}

function trader(w: World, m: Amm, u: User): Trader {
  return {
    ...u,
    yes: w.env.createTokenAccount(m.pm.yesMint, u.kp.publicKey),
    no: w.env.createTokenAccount(m.pm.noMint, u.kp.publicKey),
  };
}

function buy(w: World, m: Amm, t: Trader, dir: SwapDirection, amount: bigint) {
  w.env.ok(
    [
      CU,
      pmSwapIx(
        { ammMarketId: m.id, collateralMint: w.mint },
        {
          signer: t.kp.publicKey,
          userCollateral: t.token,
          userYes: t.yes,
          userNo: t.no,
          daoCollateral: m.dao,
          direction: dir,
          amountIn: amount,
          minOutput: 0n,
        },
        w.env.program.programId
      ),
    ],
    [t.kp]
  );
}

const owner = (t: Trader) => ({
  owner: t.kp.publicKey,
  ownerYes: t.yes,
  ownerNo: t.no,
});

function priceUpdate(w: World, m: Amm, price = 210_00000000n) {
  return w.env.setPriceUpdate({
    feedId: FEED,
    price,
    conf: 1_000_000n,
    expo: -8,
    publishTime: m.obsStart,
    prevPublishTime: m.obsStart - 1n,
  });
}

const cover = (w: World, m: Amm) =>
  w.env.decode<any>("ammCover" as any, m.c.cover);
const pmMarket = (w: World, m: Amm) =>
  parsePmMarket(Buffer.from(w.env.svm.getAccount(m.pm.market)!.data));

describe("pm-AMM integration", () => {
  it("creates a pm-AMM market by CPI with Covenant's PDA as resolution authority", async () => {
    const w = setup();
    const m = await createAmm(w);
    const pm = pmMarket(w, m);
    expect(pm.authority.toBase58()).to.equal(m.c.authority.toBase58());
    expect(pm.endTs).to.equal(m.cutoff);
    expect(pm.resolved).to.equal(false);
    const reserve = ammRequiredReserve(MAX_COVERED, BENEFIT, DECIMALS);
    expect(w.env.balance(m.c.reserveVault)).to.equal(reserve);
    const c = cover(w, m);
    expect(c.pmMarket.toBase58()).to.equal(m.pm.market.toBase58());
    expect(c.yesMint.toBase58()).to.equal(m.pm.yesMint.toBase58());
  });

  it("nobody but Covenant can resolve the pm-AMM market", async () => {
    const w = setup();
    const m = await createAmm(w);
    w.env.setTime(m.cutoff + 1n);
    // pm-AMM error 6000-range Unauthorized: the creator does not hold the authority.
    w.env.fail(
      [pmResolveMarketIx(m.id, w.creator.kp.publicKey, true)],
      [w.creator.kp],
      "Unauthorized"
    );
  });

  it("on time: trade, cover, settle from Pyth, claim pm-AMM winnings, release reserve, collect fees", async () => {
    const w = setup();
    const m = await createAmm(w);
    const alice = trader(w, m, w.alice);
    const bob = trader(w, m, w.bob);

    buy(w, m, alice, SwapDirection.UsdcToYes, 20n * TOKEN);
    buy(w, m, bob, SwapDirection.UsdcToNo, 10n * TOKEN);
    const aliceYes = w.env.balance(alice.yes);
    const bobNo = w.env.balance(bob.no);
    expect(aliceYes > 0n && bobNo > 0n).to.equal(true);
    // 2% fee, half to the market authority's fee vault.
    expect(w.env.balance(m.c.feeVault)).to.equal(
      (30n * TOKEN * 200n) / 10_000n / 2n
    );

    const p = w.env.program;
    w.env.ok(
      [await buildCoverIx(p, m.id, owner(alice), aliceYes, 0n)],
      [alice.kp]
    );
    w.env.ok([await buildCoverIx(p, m.id, owner(bob), 0n, bobNo)], [bob.kp]);
    // Uncover part and re-cover: eligibility follows the escrow exactly.
    w.env.ok([await buildUncoverIx(p, m.id, owner(bob), 0n, TOKEN)], [bob.kp]);
    w.env.fail(
      [await buildUncoverIx(p, m.id, owner(bob), 0n, bobNo)],
      [bob.kp],
      ERR.InsufficientCovered
    );
    w.env.ok([await buildCoverIx(p, m.id, owner(bob), 0n, TOKEN)], [bob.kp]);
    expect(BigInt(cover(w, m).coveredTotal.toString())).to.equal(
      aliceYes + bobNo
    );

    // After the cutoff: no covering, no trading on the pm-AMM.
    w.env.setTime(m.cutoff);
    w.env.fail(
      [await buildCoverIx(p, m.id, owner(alice), 1n, 0n)],
      [alice.kp],
      ERR.ParticipationClosed
    );

    // Settle: Pyth says 210 >= 200 -> YES. Covenant resolves the pm-AMM market itself.
    w.env.setTime(m.obsStart + 5n);
    const finalizer = w.env.wallet();
    w.env.ok(
      [
        CU,
        await buildFinalizeAmmIx(
          p,
          m.id,
          finalizer.publicKey,
          priceUpdate(w, m)
        ),
      ],
      [finalizer]
    );
    const pm = pmMarket(w, m);
    expect(pm.resolved).to.equal(true);
    expect(pm.winningSide).to.equal(1);
    expect(cover(w, m).ammResolved).to.equal(true);

    // Finalized: no benefit, tokens come back, winnings come from the pm-AMM vault.
    w.env.fail(
      [
        await buildClaimAmmBenefitIx(
          p,
          { ammMarketId: m.id, collateralMint: w.mint },
          alice.kp.publicKey,
          alice.token
        ),
      ],
      [alice.kp],
      ERR.MarketNotExpired
    );
    w.env.ok([await buildWithdrawCoveredIx(p, m.id, owner(alice))], [alice.kp]);
    expect(w.env.balance(alice.yes)).to.equal(aliceYes);
    w.env.fail(
      [await buildWithdrawCoveredIx(p, m.id, owner(alice))],
      [alice.kp],
      ERR.TokensAlreadyWithdrawn
    );
    const before = w.env.balance(alice.token);
    w.env.ok(
      [
        CU,
        pmClaimWinningsIx(
          { ammMarketId: m.id, collateralMint: w.mint },
          {
            signer: alice.kp.publicKey,
            userYes: alice.yes,
            userNo: alice.no,
            userCollateral: alice.token,
          }
        ),
      ],
      [alice.kp]
    );
    expect(w.env.balance(alice.token) - before).to.equal(aliceYes);

    // Reserve returns in full; fees forwarded to the creator.
    const c0 = w.env.balance(w.creator.token);
    const caller = w.env.wallet();
    w.env.ok(
      [
        await buildReleaseAmmReserveIx(
          p,
          { ammMarketId: m.id, collateralMint: w.mint },
          caller.publicKey,
          w.creator.kp.publicKey,
          w.creator.token
        ),
        await buildCollectAmmFeesIx(
          p,
          { ammMarketId: m.id, collateralMint: w.mint },
          caller.publicKey,
          w.creator.kp.publicKey,
          w.creator.token
        ),
      ],
      [caller]
    );
    const fees = (30n * TOKEN * 200n) / 10_000n / 2n;
    expect(w.env.balance(w.creator.token) - c0).to.equal(
      ammRequiredReserve(MAX_COVERED, BENEFIT, DECIMALS) + fees
    );
    expect(w.env.balance(m.c.reserveVault)).to.equal(0n);
  });

  it("late: expiry pays covered holders, releases only the excess, and still resolves the pm-AMM from Pyth", async () => {
    const w = setup();
    const m = await createAmm(w);
    const alice = trader(w, m, w.alice);
    const p = w.env.program;
    buy(w, m, alice, SwapDirection.UsdcToNo, 15n * TOKEN);
    const no = w.env.balance(alice.no);
    w.env.ok([await buildCoverIx(p, m.id, owner(alice), 0n, no)], [alice.kp]);

    w.env.setTime(m.deadline - 1n);
    const caller = w.env.wallet();
    w.env.fail(
      [await buildExpireAmmIx(p, m.id, caller.publicKey)],
      [caller],
      ERR.DeadlineNotReached
    );
    w.env.setTime(m.deadline);
    w.env.fail(
      [await buildFinalizeAmmIx(p, m.id, caller.publicKey, priceUpdate(w, m))],
      [caller],
      ERR.SettlementDeadlinePassed
    );
    w.env.ok([await buildExpireAmmIx(p, m.id, caller.publicKey)], [caller]);

    const ref = { ammMarketId: m.id, collateralMint: w.mint };
    const before = w.env.balance(alice.token);
    w.env.ok(
      [await buildClaimAmmBenefitIx(p, ref, alice.kp.publicKey, alice.token)],
      [alice.kp]
    );
    const benefit = ammBenefit(no, BENEFIT, DECIMALS);
    expect(w.env.balance(alice.token) - before).to.equal(benefit);
    w.env.fail(
      [await buildClaimAmmBenefitIx(p, ref, alice.kp.publicKey, alice.token)],
      [alice.kp],
      ERR.BenefitAlreadyClaimed
    );

    // Excess release leaves exactly the outstanding liability (zero here: Alice already claimed).
    const reserve = ammRequiredReserve(MAX_COVERED, BENEFIT, DECIMALS);
    w.env.ok(
      [
        await buildReleaseAmmReserveIx(
          p,
          ref,
          caller.publicKey,
          w.creator.kp.publicKey,
          w.creator.token
        ),
      ],
      [caller]
    );
    expect(w.env.balance(m.c.reserveVault)).to.equal(0n);
    expect(BigInt(cover(w, m).releasedAmount.toString())).to.equal(
      reserve - benefit
    );

    // pm-AMM still resolves late from the committed observation: 190 < 200 -> NO wins.
    w.env.ok(
      [
        CU,
        await buildResolveAmmLateIx(
          p,
          m.id,
          caller.publicKey,
          priceUpdate(w, m, 190_00000000n)
        ),
      ],
      [caller]
    );
    expect(pmMarket(w, m).winningSide).to.equal(2);
    w.env.fail(
      [
        await buildResolveAmmLateIx(
          p,
          m.id,
          caller.publicKey,
          priceUpdate(w, m)
        ),
      ],
      [caller],
      ERR.AmmAlreadyResolved
    );
    const b2 = w.env.balance(alice.token);
    w.env.ok(
      [
        CU,
        await buildWithdrawCoveredIx(p, m.id, owner(alice)),
        pmClaimWinningsIx(ref, {
          signer: alice.kp.publicKey,
          userYes: alice.yes,
          userNo: alice.no,
          userCollateral: alice.token,
        }),
      ],
      [alice.kp]
    );
    expect(w.env.balance(alice.token) - b2).to.equal(no);
    expect(
      w.env.exists(ammPositionPda(m.c.cover, alice.kp.publicKey, p.programId))
    ).to.equal(true);
  });

  it("rejects coverage beyond the reserve's capacity", async () => {
    const w = setup();
    const m = await createAmm(w);
    const rich = trader(w, m, w.user(1_000n * TOKEN));
    buy(w, m, rich, SwapDirection.UsdcToYes, 150n * TOKEN);
    const yes = w.env.balance(rich.yes);
    expect(yes > MAX_COVERED).to.equal(true);
    w.env.fail(
      [
        await buildCoverIx(
          w.env.program,
          m.id,
          owner(rich),
          MAX_COVERED + 1n,
          0n
        ),
      ],
      [rich.kp],
      ERR.CapacityExceeded
    );
    w.env.ok(
      [await buildCoverIx(w.env.program, m.id, owner(rich), MAX_COVERED, 0n)],
      [rich.kp]
    );
  });
});
