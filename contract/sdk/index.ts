/**
 * Covenant client helpers: PDA derivation, integer accounting mirrors and derived lifecycle.
 * Pure functions only; no RPC, no signing. Amounts are bigint base units.
 */
import { PublicKey } from "@solana/web3.js";
import idl from "./idl/covenant.json";

export { idl };
export type { Covenant } from "./idl/covenant";

export const PROGRAM_ID = new PublicKey(idl.address);

export const SEEDS = {
  market: Buffer.from("market"),
  guarantee: Buffer.from("guarantee"),
  position: Buffer.from("position"),
  collateralVault: Buffer.from("collateral_vault"),
  guaranteeVault: Buffer.from("guarantee_vault"),
} as const;

const u64le = (v: bigint | number): Buffer => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(v));
  return b;
};

const pda = (seeds: Buffer[], programId: PublicKey) =>
  PublicKey.findProgramAddressSync(seeds, programId)[0];

export const marketPda = (
  creator: PublicKey,
  marketId: bigint | number,
  programId = PROGRAM_ID
) => pda([SEEDS.market, creator.toBuffer(), u64le(marketId)], programId);

export const guaranteePda = (market: PublicKey, programId = PROGRAM_ID) =>
  pda([SEEDS.guarantee, market.toBuffer()], programId);

export const positionPda = (
  market: PublicKey,
  owner: PublicKey,
  programId = PROGRAM_ID
) => pda([SEEDS.position, market.toBuffer(), owner.toBuffer()], programId);

export const collateralVaultPda = (market: PublicKey, programId = PROGRAM_ID) =>
  pda([SEEDS.collateralVault, market.toBuffer()], programId);

export const guaranteeVaultPda = (market: PublicKey, programId = PROGRAM_ID) =>
  pda([SEEDS.guaranteeVault, market.toBuffer()], programId);

/** All addresses owned by one market. */
export function marketAddresses(
  creator: PublicKey,
  marketId: bigint | number,
  programId = PROGRAM_ID
) {
  const market = marketPda(creator, marketId, programId);
  return {
    market,
    guarantee: guaranteePda(market, programId),
    collateralVault: collateralVaultPda(market, programId),
    guaranteeVault: guaranteeVaultPda(market, programId),
  };
}

// ---- Accounting mirrors of programs/covenant/src/utils/math.rs ----

export const requiredReserve = (maxSets: bigint, benefitPerUnit: bigint) =>
  2n * maxSets * benefitPerUnit;

export const collateralForSets = (quantity: bigint, costPerSet: bigint) =>
  quantity * costPerSet;

export const expiryRefund = (yes: bigint, no: bigint, costPerSet: bigint) =>
  (yes + no) * (costPerSet / 2n);

export const benefitAmount = (
  yes: bigint,
  no: bigint,
  benefitPerUnit: bigint
) => (yes + no) * benefitPerUnit;

/** Mirror of `excess_reserve`: creator-recoverable guarantee after expiry. Throws on inconsistency. */
export function excessReserve(g: {
  fundedReserve: bigint;
  totalClaimed: bigint;
  releasedAmount: bigint;
  issuedSets: bigint;
  benefitPerUnit: bigint;
}): { excess: bigint; outstanding: bigint } {
  const liability = requiredReserve(g.issuedSets, g.benefitPerUnit);
  const outstanding = liability - g.totalClaimed;
  const remaining = g.fundedReserve - g.totalClaimed - g.releasedAmount;
  const excess = remaining - outstanding;
  if (outstanding < 0n || remaining < 0n || excess < 0n)
    throw new Error("ReserveAccountingViolation");
  return { excess, outstanding };
}

// ---- Pyth observation (mirror of programs/covenant/src/utils/oracle.rs) ----

/** Pyth Core receiver; `finalize` only accepts PriceUpdateV2 accounts owned by it. */
export const PYTH_RECEIVER_PROGRAM_ID = new PublicKey(
  "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ"
);

export interface PriceUpdateV2 {
  fullyVerified: boolean;
  feedId: Buffer;
  price: bigint;
  conf: bigint;
  expo: number;
  publishTime: bigint;
  prevPublishTime: bigint;
  postedSlot: bigint;
}

/** Decodes a PriceUpdateV2 account's data (Anchor discriminator included). */
export function parsePriceUpdateV2(data: Buffer): PriceUpdateV2 {
  let o = 8 + 32;
  const fullyVerified = data[o] === 1;
  o += fullyVerified ? 1 : 2;
  const feedId = Buffer.from(data.subarray(o, o + 32));
  o += 32;
  const price = data.readBigInt64LE(o);
  const conf = data.readBigUInt64LE(o + 8);
  const expo = data.readInt32LE(o + 16);
  const publishTime = data.readBigInt64LE(o + 20);
  const prevPublishTime = data.readBigInt64LE(o + 28);
  const postedSlot = data.readBigUInt64LE(o + 52);
  return {
    fullyVerified,
    feedId,
    price,
    conf,
    expo,
    publishTime,
    prevPublishTime,
    postedSlot,
  };
}

export type ObservationCheck =
  | { ok: true; outcome: "yes" | "no" }
  | { ok: false; error: string };

/** Mirrors MAX_ORACLE_CLOCK_SKEW_SECS: how far publish_time may lead the cluster clock at finalize. */
export const MAX_ORACLE_CLOCK_SKEW_SECS = 30n;

/**
 * Off-chain pre-check with the same rules and order as on-chain `finalize` (excluding status and
 * deadline). Pass `now` (cluster unix time) to include the clock-skew bound.
 */
export function checkObservation(
  terms: {
    oracleFeedId: Buffer | number[];
    thresholdPrice: bigint;
    thresholdExpo: number;
    maxConfidenceBps: number;
    observationStart: bigint;
    observationEnd: bigint;
  },
  u: PriceUpdateV2,
  now?: bigint
): ObservationCheck {
  const fail = (error: string): ObservationCheck => ({ ok: false, error });
  if (!u.fullyVerified) return fail("PriceNotFullyVerified");
  if (!u.feedId.equals(Buffer.from(terms.oracleFeedId)))
    return fail("OracleFeedMismatch");
  if (u.publishTime < terms.observationStart)
    return fail("ObservationBeforeWindow");
  if (u.publishTime > terms.observationEnd)
    return fail("ObservationAfterWindow");
  if (now !== undefined && u.publishTime > now + MAX_ORACLE_CLOCK_SKEW_SECS)
    return fail("ObservationInFuture");
  if (u.prevPublishTime >= terms.observationStart)
    return fail("ObservationNotFirstInWindow");
  if (u.price <= 0n) return fail("InvalidOraclePrice");
  if (u.expo < -18 || u.expo > 0) return fail("InvalidOracleExponent");
  if (u.conf * 10_000n > BigInt(terms.maxConfidenceBps) * u.price)
    return fail("OracleConfidenceTooWide");
  const e = Math.min(u.expo, terms.thresholdExpo);
  const observed = u.price * 10n ** BigInt(u.expo - e);
  const threshold =
    terms.thresholdPrice * 10n ** BigInt(terms.thresholdExpo - e);
  return { ok: true, outcome: observed >= threshold ? "yes" : "no" };
}

// ---- Derived lifecycle ----

export type MarketPhase =
  | "OPEN"
  | "LOCKED"
  | "FINALIZED"
  | "EXPIRED"
  | "EXPIRABLE";

/**
 * Stored status is Open | Finalized | Expired. LOCKED is derived from the cutoff;
 * EXPIRABLE means the deadline passed and anyone may call `expire`.
 * `now` must be cluster time (getBlockTime / Clock sysvar), not the browser clock.
 */
export function marketPhase(
  market: {
    status: object;
    participationCutoff: { toString(): string };
    settlementDeadline: { toString(): string };
  },
  now: bigint
): MarketPhase {
  const s = Object.keys(market.status)[0];
  if (s === "finalized") return "FINALIZED";
  if (s === "expired") return "EXPIRED";
  if (now >= BigInt(market.settlementDeadline.toString())) return "EXPIRABLE";
  if (now >= BigInt(market.participationCutoff.toString())) return "LOCKED";
  return "OPEN";
}
