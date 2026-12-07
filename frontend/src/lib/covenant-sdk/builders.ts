/**
 * Instruction builders for frontends: derive every PDA and default token account (owner ATAs),
 * return a TransactionInstruction to add to any transaction. No backend, no signing here.
 */
import { BN, Program } from "@anchor-lang/core";
import {
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  PublicKey,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  type Covenant,
  idl,
  marketAddresses,
  positionPda,
  requiredReserve,
} from "./index";

export interface MarketRef {
  creator: PublicKey;
  marketId: bigint;
  collateralMint: PublicKey;
}

const ata = (mint: PublicKey, owner: PublicKey) =>
  getAssociatedTokenAddressSync(mint, owner, true);
const bn = (v: bigint | number) => new BN(v.toString());

export interface CreateMarketArgs extends MarketRef {
  oracleFeedId: Buffer | number[];
  thresholdPrice: bigint;
  thresholdExpo: number;
  maxConfidenceBps: number;
  participationCutoff: bigint;
  observationStart: bigint;
  observationEnd: bigint;
  settlementDeadline: bigint;
  costPerSet: bigint;
  maxSets: bigint;
  benefitPerUnit: bigint;
}

export function buildCreateMarketIx(
  program: Program<Covenant>,
  a: CreateMarketArgs
): Promise<TransactionInstruction> {
  const p = marketAddresses(a.creator, a.marketId, program.programId);
  return program.methods
    .createMarket({
      marketId: bn(a.marketId),
      oracleFeedId: Array.from(Buffer.from(a.oracleFeedId)),
      thresholdPrice: bn(a.thresholdPrice),
      thresholdExpo: a.thresholdExpo,
      maxConfidenceBps: a.maxConfidenceBps,
      participationCutoff: bn(a.participationCutoff),
      observationStart: bn(a.observationStart),
      observationEnd: bn(a.observationEnd),
      settlementDeadline: bn(a.settlementDeadline),
      costPerSet: bn(a.costPerSet),
      maxSets: bn(a.maxSets),
      benefitPerUnit: bn(a.benefitPerUnit),
      expectedReserve: bn(requiredReserve(a.maxSets, a.benefitPerUnit)),
    })
    .accountsStrict({
      creator: a.creator,
      collateralMint: a.collateralMint,
      market: p.market,
      guarantee: p.guarantee,
      collateralVault: p.collateralVault,
      guaranteeVault: p.guaranteeVault,
      creatorTokenAccount: ata(a.collateralMint, a.creator),
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export function buildAcquireSetsIx(
  program: Program<Covenant>,
  m: MarketRef,
  participant: PublicKey,
  quantity: bigint
) {
  const p = marketAddresses(m.creator, m.marketId, program.programId);
  return program.methods
    .acquireSets(bn(quantity))
    .accountsStrict({
      participant,
      market: p.market,
      position: positionPda(p.market, participant, program.programId),
      collateralMint: m.collateralMint,
      collateralVault: p.collateralVault,
      participantTokenAccount: ata(m.collateralMint, participant),
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

/** Compute budget to request for finalize when composing with the Pyth receiver transaction builder. */
export const FINALIZE_COMPUTE_UNITS = 50_000;

/** `priceUpdate`: receiver-owned PriceUpdateV2 holding the first update at observation_start. */
export function buildFinalizeIx(
  program: Program<Covenant>,
  m: MarketRef,
  finalizer: PublicKey,
  priceUpdate: PublicKey
) {
  const p = marketAddresses(m.creator, m.marketId, program.programId);
  return program.methods
    .finalize()
    .accountsStrict({ finalizer, market: p.market, priceUpdate })
    .instruction();
}

export function buildExpireIx(
  program: Program<Covenant>,
  m: MarketRef,
  caller: PublicKey
) {
  const p = marketAddresses(m.creator, m.marketId, program.programId);
  return program.methods
    .expire()
    .accountsStrict({ caller, market: p.market, guarantee: p.guarantee })
    .instruction();
}

export function buildRedeemIx(
  program: Program<Covenant>,
  m: MarketRef,
  owner: PublicKey
) {
  const p = marketAddresses(m.creator, m.marketId, program.programId);
  return program.methods
    .redeem()
    .accountsStrict({
      owner,
      market: p.market,
      position: positionPda(p.market, owner, program.programId),
      collateralMint: m.collateralMint,
      collateralVault: p.collateralVault,
      ownerTokenAccount: ata(m.collateralMint, owner),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

export function buildClaimBenefitIx(
  program: Program<Covenant>,
  m: MarketRef,
  owner: PublicKey
) {
  const p = marketAddresses(m.creator, m.marketId, program.programId);
  return program.methods
    .claimBenefit()
    .accountsStrict({
      owner,
      market: p.market,
      guarantee: p.guarantee,
      position: positionPda(p.market, owner, program.programId),
      collateralMint: m.collateralMint,
      guaranteeVault: p.guaranteeVault,
      ownerTokenAccount: ata(m.collateralMint, owner),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

/** Permissionless; funds always go to the creator's ATA (enforced on-chain). */
export function buildReleaseReserveIx(
  program: Program<Covenant>,
  m: MarketRef,
  caller: PublicKey
) {
  const p = marketAddresses(m.creator, m.marketId, program.programId);
  return program.methods
    .releaseReserve()
    .accountsStrict({
      caller,
      market: p.market,
      guarantee: p.guarantee,
      collateralMint: m.collateralMint,
      guaranteeVault: p.guaranteeVault,
      creatorTokenAccount: ata(m.collateralMint, m.creator),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

/** Creator-only, after expiry. */
export function buildRecoverExcessReserveIx(
  program: Program<Covenant>,
  m: MarketRef
) {
  const p = marketAddresses(m.creator, m.marketId, program.programId);
  return program.methods
    .recoverExcessReserve()
    .accountsStrict({
      creator: m.creator,
      market: p.market,
      guarantee: p.guarantee,
      collateralMint: m.collateralMint,
      guaranteeVault: p.guaranteeVault,
      creatorTokenAccount: ata(m.collateralMint, m.creator),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

// ---- Error handling ----

const PROGRAM_ERRORS = new Map(idl.errors.map((e) => [e.code, e]));
const ANCHOR_ERRORS: Record<number, string> = {
  2001: "ConstraintHasOne",
  2006: "ConstraintSeeds",
  2012: "ConstraintAddress",
  2014: "ConstraintTokenMint",
  2015: "ConstraintTokenOwner",
  3002: "AccountDiscriminatorMismatch",
  3007: "AccountOwnedByWrongProgram",
  3010: "AccountNotSigner",
  3012: "AccountNotInitialized",
};

/** Maps a failed transaction's error (SendTransactionError, AnchorError, logs or raw code) to a name. */
export function decodeCovenantError(err: unknown): {
  code?: number;
  name: string;
  message?: string;
} {
  const e = err as any;
  let code: number | undefined = e?.error?.errorCode?.number ?? e?.code;
  const text = [e?.message, ...(e?.logs ?? e?.transactionLogs ?? [])]
    .filter(Boolean)
    .join("\n");
  if (typeof code !== "number") {
    const m =
      /custom program error: 0x([0-9a-f]+)/i.exec(text) ??
      /Error Number: (\d+)/.exec(text);
    if (m) code = m[0].includes("0x") ? parseInt(m[1], 16) : Number(m[1]);
  }
  if (/owner does not match/i.test(text))
    return { code, name: "TokenOwnerMismatch" };
  if (typeof code === "number") {
    const p = PROGRAM_ERRORS.get(code);
    if (p) return { code, name: p.name, message: p.msg };
    if (ANCHOR_ERRORS[code]) return { code, name: ANCHOR_ERRORS[code] };
    if (code === 1) return { code, name: "InsufficientFunds" };
  }
  return { code, name: "Unknown", message: text || String(err) };
}
