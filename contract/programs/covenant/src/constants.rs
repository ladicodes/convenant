//! PDA seeds and protocol bounds. Seeds are part of the public interface:
//! changing any of them changes every derived address.

use anchor_lang::prelude::*;

pub const MARKET_SEED: &[u8] = b"market";
pub const GUARANTEE_SEED: &[u8] = b"guarantee";
pub const POSITION_SEED: &[u8] = b"position";
pub const COLLATERAL_VAULT_SEED: &[u8] = b"collateral_vault";
pub const GUARANTEE_VAULT_SEED: &[u8] = b"guarantee_vault";

/// Every complete set contains one YES and one NO unit.
pub const UNITS_PER_SET: u64 = 2;

/// Accepted range for the committed threshold exponent (Pyth feeds use negative exponents).
pub const MIN_THRESHOLD_EXPO: i32 = -18;
pub const MAX_THRESHOLD_EXPO: i32 = 0;

/// Confidence bound is expressed in basis points of the observed price (Task 2 enforcement).
pub const MAX_CONFIDENCE_BPS: u16 = 10_000;

/// Largest amount an oracle publish_time may lead the Solana clock at finalize. Pyth publishers and
/// the cluster clock differ by a few seconds in practice; anything further ahead is rejected. Since
/// publish_time <= observation_end <= settlement_deadline, a positive bound always leaves a valid
/// finalization interval [publish_time - skew, settlement_deadline) on the cluster clock.
pub const MAX_ORACLE_CLOCK_SKEW_SECS: i64 = 30;

// ---- pm-AMM integration ----

pub const AMM_COVER_SEED: &[u8] = b"amm_cover";
pub const AMM_AUTHORITY_SEED: &[u8] = b"amm_authority";
pub const AMM_POSITION_SEED: &[u8] = b"amm_position";
pub const AMM_RESERVE_SEED: &[u8] = b"amm_reserve";
pub const AMM_FEES_SEED: &[u8] = b"amm_fees";
pub const AMM_ESCROW_YES_SEED: &[u8] = b"amm_escrow_yes";
pub const AMM_ESCROW_NO_SEED: &[u8] = b"amm_escrow_no";

/// Predict pm-AMM program (same id on devnet and mainnet).
pub const PM_AMM_PROGRAM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
/// Metaplex Token Metadata program (pm-AMM creates YES/NO metadata at market creation).
pub const TOKEN_METADATA_PROGRAM_ID: Pubkey =
    pubkey!("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

/// pm-AMM PDA seeds (from the pm-AMM program).
pub const PM_MARKET_SEED: &[u8] = b"market";
pub const PM_YES_MINT_SEED: &[u8] = b"yes_mint";
pub const PM_NO_MINT_SEED: &[u8] = b"no_mint";
pub const PM_VAULT_SEED: &[u8] = b"vault";

/// pm-AMM rejects markets shorter than 300 s; keep a margin for transaction latency.
pub const PM_MIN_DURATION_SECS: i64 = 330;
/// pm-AMM accepts 1..=64-byte names.
pub const PM_MAX_NAME_LEN: usize = 64;
