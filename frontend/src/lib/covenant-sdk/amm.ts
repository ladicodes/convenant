/**
 * Covenant x Predict pm-AMM: addresses, pm-AMM instruction builders and Covenant cover builders.
 *
 * A cover wraps one pm-AMM market. Covenant creates the market by CPI with its `amm_authority` PDA as
 * the resolution authority, so the outcome can only come from a Pyth observation through Covenant.
 * Traders swap YES/NO on the pm-AMM and cover the tokens they hold to become eligible for the
 * deadline benefit.
 */
import { BN, Program } from "@anchor-lang/core";
import {
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  PublicKey,
  SYSVAR_RENT_PUBKEY,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import { type Covenant, PROGRAM_ID } from "./index";

export const PM_AMM_PROGRAM_ID = new PublicKey(
  "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
);
export const TOKEN_METADATA_PROGRAM_ID = new PublicKey(
  "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"
);
/** Receives the protocol half of the pm-AMM swap fee. */
export const PM_PROTOCOL_DAO = new PublicKey(
  "4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph"
);
/** pm-AMM devnet mock USDC (6 decimals). Faucet: POST https://pm-amm-devnet.vercel.app/api/faucet */
export const DEVNET_MUSDC = new PublicKey(
  "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"
);
/** Covenant's devnet test dollar (6 decimals, no freeze authority); minted by the app's faucet. */
export const DEVNET_CUSD = new PublicKey(
  "BawPbCF2jXJ2qWJB7WzhafFgtiGQEcARAJcHpVA8FW7b"
);
/** pm-AMM swap fee on the USDC leg (2%), split 50/50 DAO / market authority. */
export const PM_SWAP_FEE_BPS = 200n;
/** Lamports given to the authority PDA to pay rent for the pm-AMM market, mints, vault and metadata. */
export const DEFAULT_AUTHORITY_FUNDING = 60_000_000n;

const u64 = (v: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(v);
  return b;
};
const bn = (v: bigint | number) => new BN(v.toString());
const pda = (seeds: (Buffer | Uint8Array)[], programId: PublicKey) =>
  PublicKey.findProgramAddressSync(seeds, programId)[0];

// ---- pm-AMM addresses ----

export function pmAddresses(ammMarketId: bigint) {
  const market = pda(
    [Buffer.from("market"), u64(ammMarketId)],
    PM_AMM_PROGRAM_ID
  );
  const yesMint = pda(
    [Buffer.from("yes_mint"), market.toBuffer()],
    PM_AMM_PROGRAM_ID
  );
  const noMint = pda(
    [Buffer.from("no_mint"), market.toBuffer()],
    PM_AMM_PROGRAM_ID
  );
  const vault = pda(
    [Buffer.from("vault"), market.toBuffer()],
    PM_AMM_PROGRAM_ID
  );
  const meta = (mint: PublicKey) =>
    pda(
      [
        Buffer.from("metadata"),
        TOKEN_METADATA_PROGRAM_ID.toBuffer(),
        mint.toBuffer(),
      ],
      TOKEN_METADATA_PROGRAM_ID
    );
  return {
    market,
    yesMint,
    noMint,
    vault,
    yesMetadata: meta(yesMint),
    noMetadata: meta(noMint),
  };
}

export const pmLpPositionPda = (market: PublicKey, owner: PublicKey) =>
  pda(
    [Buffer.from("lp"), market.toBuffer(), owner.toBuffer()],
    PM_AMM_PROGRAM_ID
  );

// ---- Covenant cover addresses ----

export function coverAddresses(pmMarket: PublicKey, programId = PROGRAM_ID) {
  const cover = pda([Buffer.from("amm_cover"), pmMarket.toBuffer()], programId);
  return {
    cover,
    authority: pda(
      [Buffer.from("amm_authority"), pmMarket.toBuffer()],
      programId
    ),
    reserveVault: pda(
      [Buffer.from("amm_reserve"), cover.toBuffer()],
      programId
    ),
    feeVault: pda([Buffer.from("amm_fees"), cover.toBuffer()], programId),
    escrowYes: pda(
      [Buffer.from("amm_escrow_yes"), cover.toBuffer()],
      programId
    ),
    escrowNo: pda([Buffer.from("amm_escrow_no"), cover.toBuffer()], programId),
  };
}

export const ammPositionPda = (
  cover: PublicKey,
  owner: PublicKey,
  programId = PROGRAM_ID
) =>
  pda(
    [Buffer.from("amm_position"), cover.toBuffer(), owner.toBuffer()],
    programId
  );

// ---- Coverage arithmetic (mirrors utils/pm_amm.rs) ----

export const ammRequiredReserve = (
  maxCovered: bigint,
  benefitPerToken: bigint,
  decimals: number
) => (maxCovered / 10n ** BigInt(decimals)) * benefitPerToken;

export const ammBenefit = (
  tokens: bigint,
  benefitPerToken: bigint,
  decimals: number
) => (tokens * benefitPerToken) / 10n ** BigInt(decimals);

// ---- pm-AMM instructions (raw; discriminators from the pm-AMM IDL) ----

const PM_IX = {
  depositLiquidity: [245, 99, 59, 25, 151, 71, 233, 249],
  swap: [248, 198, 158, 145, 225, 117, 135, 200],
  claimWinnings: [161, 215, 24, 59, 14, 236, 242, 221],
  resolveMarket: [155, 23, 80, 173, 46, 74, 23, 239],
  withdrawLiquidity: [149, 158, 33, 185, 47, 243, 253, 31],
  claimLpResiduals: [245, 137, 197, 230, 204, 93, 183, 28],
} as const;

export const SwapDirection = {
  UsdcToYes: 0,
  UsdcToNo: 1,
  YesToUsdc: 2,
  NoToUsdc: 3,
  YesToNo: 4,
  NoToYes: 5,
} as const;
export type SwapDirection = (typeof SwapDirection)[keyof typeof SwapDirection];

const w = (pubkey: PublicKey, isSigner = false) => ({
  pubkey,
  isSigner,
  isWritable: true,
});
const r = (pubkey: PublicKey, isSigner = false) => ({
  pubkey,
  isSigner,
  isWritable: false,
});

export interface PmMarketRef {
  ammMarketId: bigint;
  collateralMint: PublicKey;
}

/** Seeds or adds pool liquidity. The signer receives pm-AMM LP shares. */
export function pmDepositLiquidityIx(
  m: PmMarketRef,
  signer: PublicKey,
  userCollateral: PublicKey,
  amount: bigint
) {
  const p = pmAddresses(m.ammMarketId);
  return new TransactionInstruction({
    programId: PM_AMM_PROGRAM_ID,
    keys: [
      w(signer, true),
      w(p.market),
      r(m.collateralMint),
      w(p.vault),
      w(userCollateral),
      w(pmLpPositionPda(p.market, signer)),
      r(SystemProgram.programId),
      r(TOKEN_PROGRAM_ID),
    ],
    data: Buffer.concat([Buffer.from(PM_IX.depositLiquidity), u64(amount)]),
  });
}

/**
 * pm-AMM swap. The creator-fee account is the cover's fee vault (owned by the market authority PDA);
 * Covenant forwards it to the creator with `collect_amm_fees`. Both YES and NO accounts must exist.
 */
export function pmSwapIx(
  m: PmMarketRef,
  a: {
    signer: PublicKey;
    userCollateral: PublicKey;
    userYes: PublicKey;
    userNo: PublicKey;
    daoCollateral: PublicKey;
    direction: SwapDirection;
    amountIn: bigint;
    minOutput: bigint;
  },
  programId = PROGRAM_ID
) {
  const p = pmAddresses(m.ammMarketId);
  const c = coverAddresses(p.market, programId);
  return new TransactionInstruction({
    programId: PM_AMM_PROGRAM_ID,
    keys: [
      w(a.signer, true),
      w(p.market),
      r(m.collateralMint),
      w(p.yesMint),
      w(p.noMint),
      w(p.vault),
      w(a.userCollateral),
      w(a.userYes),
      w(a.userNo),
      w(a.daoCollateral),
      w(c.feeVault),
      r(TOKEN_PROGRAM_ID),
    ],
    data: Buffer.concat([
      Buffer.from(PM_IX.swap),
      Buffer.from([a.direction]),
      u64(a.amountIn),
      u64(a.minOutput),
    ]),
  });
}

/** After resolution: burns the caller's YES and NO and pays 1 collateral unit per winning token. */
export function pmClaimWinningsIx(
  m: PmMarketRef,
  a: {
    signer: PublicKey;
    userYes: PublicKey;
    userNo: PublicKey;
    userCollateral: PublicKey;
  }
) {
  const p = pmAddresses(m.ammMarketId);
  return new TransactionInstruction({
    programId: PM_AMM_PROGRAM_ID,
    keys: [
      w(a.signer, true),
      r(p.market),
      r(m.collateralMint),
      w(p.yesMint),
      w(p.noMint),
      w(p.vault),
      w(a.userYes),
      w(a.userNo),
      w(a.userCollateral),
      r(TOKEN_PROGRAM_ID),
    ],
    data: Buffer.concat([Buffer.from(PM_IX.claimWinnings), u64(0n)]),
  });
}

/**
 * Burns LP shares for the pool's proportional YES + NO (pending residuals are claimed first).
 * The pm-AMM rejects it once the market is resolved. Pass the position's raw `shares` for a full exit.
 */
export function pmWithdrawLiquidityIx(
  m: PmMarketRef,
  a: {
    signer: PublicKey;
    userYes: PublicKey;
    userNo: PublicKey;
    sharesToBurn: bigint;
  }
) {
  const p = pmAddresses(m.ammMarketId);
  const shares = Buffer.alloc(16);
  shares.writeBigUInt64LE(a.sharesToBurn & ((1n << 64n) - 1n));
  shares.writeBigUInt64LE(a.sharesToBurn >> 64n, 8);
  return new TransactionInstruction({
    programId: PM_AMM_PROGRAM_ID,
    keys: [
      w(a.signer, true),
      w(p.market),
      r(m.collateralMint),
      w(p.yesMint),
      w(p.noMint),
      w(pmLpPositionPda(p.market, a.signer)),
      w(a.userYes),
      w(a.userNo),
      r(TOKEN_PROGRAM_ID),
    ],
    data: Buffer.concat([Buffer.from(PM_IX.withdrawLiquidity), shares]),
  });
}

/** Mints the LP's pending YES + NO residuals (released as liquidity decays). Allowed after resolution. */
export function pmClaimLpResidualsIx(
  m: PmMarketRef,
  a: { signer: PublicKey; userYes: PublicKey; userNo: PublicKey }
) {
  const p = pmAddresses(m.ammMarketId);
  return new TransactionInstruction({
    programId: PM_AMM_PROGRAM_ID,
    keys: [
      r(a.signer, true),
      w(p.market),
      w(p.yesMint),
      w(p.noMint),
      w(pmLpPositionPda(p.market, a.signer)),
      w(a.userYes),
      w(a.userNo),
      r(TOKEN_PROGRAM_ID),
    ],
    data: Buffer.from(PM_IX.claimLpResiduals),
  });
}

/** Decodes a pm-AMM `LpPosition` account. `shares` is raw I80F48 bits. */
export function parsePmLpPosition(data: Buffer) {
  const u128 = (o: number) =>
    data.readBigUInt64LE(o) + (data.readBigUInt64LE(o + 8) << 64n);
  return {
    owner: new PublicKey(data.subarray(8, 40)),
    market: new PublicKey(data.subarray(40, 72)),
    shares: u128(72),
    collateralDeposited: data.readBigUInt64LE(88),
    yesPerShareCheckpoint: u128(96),
    noPerShareCheckpoint: u128(112),
  };
}

/**
 * YES and NO an LP can claim now with `claim_lp_residuals`: (cumulative - checkpoint) x shares,
 * all I80F48, so the product carries 96 fractional bits. Accrual since the market's last update is
 * not included, so this can be slightly low before resolution.
 */
export function pmPendingResiduals(
  market: { cumYesPerShare: bigint; cumNoPerShare: bigint },
  lp: {
    shares: bigint;
    yesPerShareCheckpoint: bigint;
    noPerShareCheckpoint: bigint;
  }
) {
  const owed = (cum: bigint, cp: bigint) =>
    cum > cp ? ((cum - cp) * lp.shares) >> 96n : 0n;
  return {
    yes: owed(market.cumYesPerShare, lp.yesPerShareCheckpoint),
    no: owed(market.cumNoPerShare, lp.noPerShareCheckpoint),
  };
}

/** Direct pm-AMM resolve. Only the market authority (Covenant's PDA) can sign it; used to prove that. */
export function pmResolveMarketIx(
  ammMarketId: bigint,
  signer: PublicKey,
  yes: boolean
) {
  const p = pmAddresses(ammMarketId);
  return new TransactionInstruction({
    programId: PM_AMM_PROGRAM_ID,
    keys: [r(signer, true), w(p.market)],
    data: Buffer.concat([
      Buffer.from(PM_IX.resolveMarket),
      Buffer.from([yes ? 0 : 1]),
    ]),
  });
}

/** I80F48 fixed-point (pm-AMM storage) to a JS number. */
export function i80f48ToNumber(raw: bigint): number {
  const SCALE = 1n << 48n;
  return Number(raw / SCALE) + Number(raw % SCALE) / 2 ** 48;
}

/** Standard normal CDF (Abramowitz & Stegun 7.1.26), as in the pm-AMM SDK. */
export function normalCdf(z: number): number {
  if (z < -8) return 0;
  if (z > 8) return 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-x * x);
  return 0.5 * (1 + (z < 0 ? -erf : erf));
}

/**
 * Decodes a pm-AMM `Market` account (layout from the pm-AMM program). `yesPrice` is the curve price
 * P = Phi((y - x) / L_eff) with L_eff = L0 * sqrt(T - t) at the last accrual; null before liquidity.
 */
export function parsePmMarket(data: Buffer) {
  const u128 = (o: number) =>
    data.readBigUInt64LE(o) + (data.readBigUInt64LE(o + 8) << 64n);
  let o = 8;
  const authority = new PublicKey(data.subarray(o, o + 32));
  o += 32;
  const marketId = data.readBigUInt64LE(o);
  o += 8 + 4 * 32;
  const startTs = data.readBigInt64LE(o);
  const endTs = data.readBigInt64LE(o + 8);
  o += 16;
  const lZero = u128(o);
  const reserveYes = u128(o + 16);
  const reserveNo = u128(o + 32);
  o += 48;
  const lastAccrualTs = data.readBigInt64LE(o);
  const cumYesPerShare = u128(o + 8);
  const cumNoPerShare = u128(o + 24);
  o += 8 + 32 + 16;
  const totalLpShares = u128(o);
  o += 16;
  const resolved = data[o] === 1;
  const winningSide = data[o + 1]; // 0 unresolved, 1 YES, 2 NO
  const nameBytes = data.subarray(o + 3, o + 3 + 64);
  const end = nameBytes.indexOf(0);
  const name = nameBytes.subarray(0, end < 0 ? 64 : end).toString("utf8");
  const remaining = Number(endTs - lastAccrualTs);
  const lEff = i80f48ToNumber(lZero) * Math.sqrt(Math.max(remaining, 1));
  const yesPrice =
    lZero === 0n
      ? null
      : normalCdf(
          (i80f48ToNumber(reserveNo) - i80f48ToNumber(reserveYes)) / lEff
        );
  return {
    authority,
    marketId,
    startTs,
    endTs,
    lZero,
    reserveYes,
    reserveNo,
    lastAccrualTs,
    cumYesPerShare,
    cumNoPerShare,
    totalLpShares,
    resolved,
    winningSide,
    name,
    yesPrice,
  };
}

// ---- Covenant cover instructions ----

export interface CreateAmmMarketArgs {
  creator: PublicKey;
  collateralMint: PublicKey;
  creatorToken?: PublicKey;
  ammMarketId: bigint;
  name: string;
  initialPriceBps: number;
  oracleFeedId: Buffer | number[];
  thresholdPrice: bigint;
  thresholdExpo: number;
  maxConfidenceBps: number;
  participationCutoff: bigint;
  observationStart: bigint;
  observationEnd: bigint;
  settlementDeadline: bigint;
  benefitPerToken: bigint;
  maxCovered: bigint;
  decimals: number;
  authorityFunding?: bigint;
}

export function buildCreateAmmMarketIx(
  program: Program<Covenant>,
  a: CreateAmmMarketArgs
): Promise<TransactionInstruction> {
  const p = pmAddresses(a.ammMarketId);
  const c = coverAddresses(p.market, program.programId);
  return program.methods
    .createAmmMarket({
      ammMarketId: bn(a.ammMarketId),
      name: a.name,
      initialPriceBps: a.initialPriceBps,
      oracleFeedId: Array.from(Buffer.from(a.oracleFeedId)),
      thresholdPrice: bn(a.thresholdPrice),
      thresholdExpo: a.thresholdExpo,
      maxConfidenceBps: a.maxConfidenceBps,
      participationCutoff: bn(a.participationCutoff),
      observationStart: bn(a.observationStart),
      observationEnd: bn(a.observationEnd),
      settlementDeadline: bn(a.settlementDeadline),
      benefitPerToken: bn(a.benefitPerToken),
      maxCovered: bn(a.maxCovered),
      expectedReserve: bn(
        ammRequiredReserve(a.maxCovered, a.benefitPerToken, a.decimals)
      ),
      authorityFunding: bn(a.authorityFunding ?? DEFAULT_AUTHORITY_FUNDING),
    })
    .accountsStrict({
      creator: a.creator,
      collateralMint: a.collateralMint,
      cover: c.cover,
      ammAuthority: c.authority,
      reserveVault: c.reserveVault,
      feeVault: c.feeVault,
      creatorTokenAccount:
        a.creatorToken ??
        getAssociatedTokenAddressSync(a.collateralMint, a.creator),
      pmMarket: p.market,
      yesMint: p.yesMint,
      noMint: p.noMint,
      pmVault: p.vault,
      yesMetadata: p.yesMetadata,
      noMetadata: p.noMetadata,
      tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
      pmAmmProgram: PM_AMM_PROGRAM_ID,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .instruction();
}

export interface OwnerTokens {
  owner: PublicKey;
  ownerYes?: PublicKey;
  ownerNo?: PublicKey;
}

function coverAccounts(
  program: Program<Covenant>,
  ammMarketId: bigint,
  o: OwnerTokens
) {
  const p = pmAddresses(ammMarketId);
  const c = coverAddresses(p.market, program.programId);
  return {
    owner: o.owner,
    cover: c.cover,
    position: ammPositionPda(c.cover, o.owner, program.programId),
    yesMint: p.yesMint,
    noMint: p.noMint,
    escrowYes: c.escrowYes,
    escrowNo: c.escrowNo,
    ownerYes: o.ownerYes ?? getAssociatedTokenAddressSync(p.yesMint, o.owner),
    ownerNo: o.ownerNo ?? getAssociatedTokenAddressSync(p.noMint, o.owner),
    tokenProgram: TOKEN_PROGRAM_ID,
  };
}

export function buildCoverIx(
  program: Program<Covenant>,
  ammMarketId: bigint,
  o: OwnerTokens,
  yes: bigint,
  no: bigint
) {
  return program.methods
    .cover(bn(yes), bn(no))
    .accountsStrict({
      ...coverAccounts(program, ammMarketId, o),
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export function buildUncoverIx(
  program: Program<Covenant>,
  ammMarketId: bigint,
  o: OwnerTokens,
  yes: bigint,
  no: bigint
) {
  return program.methods
    .uncover(bn(yes), bn(no))
    .accountsStrict({
      ...coverAccounts(program, ammMarketId, o),
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export function buildWithdrawCoveredIx(
  program: Program<Covenant>,
  ammMarketId: bigint,
  o: OwnerTokens
) {
  return program.methods
    .withdrawCovered()
    .accountsStrict(coverAccounts(program, ammMarketId, o))
    .instruction();
}

function resolveAccounts(
  program: Program<Covenant>,
  ammMarketId: bigint,
  finalizer: PublicKey,
  priceUpdate: PublicKey
) {
  const p = pmAddresses(ammMarketId);
  const c = coverAddresses(p.market, program.programId);
  return {
    finalizer,
    cover: c.cover,
    ammAuthority: c.authority,
    pmMarket: p.market,
    priceUpdate,
    pmAmmProgram: PM_AMM_PROGRAM_ID,
  };
}

export const FINALIZE_AMM_COMPUTE_UNITS = 120_000;

export function buildFinalizeAmmIx(
  program: Program<Covenant>,
  ammMarketId: bigint,
  finalizer: PublicKey,
  priceUpdate: PublicKey
) {
  return program.methods
    .finalizeAmm()
    .accountsStrict(
      resolveAccounts(program, ammMarketId, finalizer, priceUpdate)
    )
    .instruction();
}

export function buildResolveAmmLateIx(
  program: Program<Covenant>,
  ammMarketId: bigint,
  finalizer: PublicKey,
  priceUpdate: PublicKey
) {
  return program.methods
    .resolveAmmLate()
    .accountsStrict(
      resolveAccounts(program, ammMarketId, finalizer, priceUpdate)
    )
    .instruction();
}

export function buildExpireAmmIx(
  program: Program<Covenant>,
  ammMarketId: bigint,
  caller: PublicKey
) {
  const c = coverAddresses(pmAddresses(ammMarketId).market, program.programId);
  return program.methods
    .expireAmm()
    .accountsStrict({ caller, cover: c.cover })
    .instruction();
}

export function buildClaimAmmBenefitIx(
  program: Program<Covenant>,
  m: PmMarketRef,
  owner: PublicKey,
  ownerToken?: PublicKey
) {
  const c = coverAddresses(
    pmAddresses(m.ammMarketId).market,
    program.programId
  );
  return program.methods
    .claimAmmBenefit()
    .accountsStrict({
      owner,
      cover: c.cover,
      position: ammPositionPda(c.cover, owner, program.programId),
      collateralMint: m.collateralMint,
      reserveVault: c.reserveVault,
      ownerTokenAccount:
        ownerToken ?? getAssociatedTokenAddressSync(m.collateralMint, owner),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

export function buildReleaseAmmReserveIx(
  program: Program<Covenant>,
  m: PmMarketRef,
  caller: PublicKey,
  creator: PublicKey,
  creatorToken?: PublicKey
) {
  const c = coverAddresses(
    pmAddresses(m.ammMarketId).market,
    program.programId
  );
  return program.methods
    .releaseAmmReserve()
    .accountsStrict({
      caller,
      cover: c.cover,
      collateralMint: m.collateralMint,
      reserveVault: c.reserveVault,
      creatorTokenAccount:
        creatorToken ??
        getAssociatedTokenAddressSync(m.collateralMint, creator),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

export function buildCollectAmmFeesIx(
  program: Program<Covenant>,
  m: PmMarketRef,
  caller: PublicKey,
  creator: PublicKey,
  creatorToken?: PublicKey
) {
  const c = coverAddresses(
    pmAddresses(m.ammMarketId).market,
    program.programId
  );
  return program.methods
    .collectAmmFees()
    .accountsStrict({
      caller,
      cover: c.cover,
      ammAuthority: c.authority,
      feeVault: c.feeVault,
      collateralMint: m.collateralMint,
      creatorTokenAccount:
        creatorToken ??
        getAssociatedTokenAddressSync(m.collateralMint, creator),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}
