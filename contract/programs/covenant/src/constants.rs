//! PDA seeds and protocol bounds. Seeds are part of the public interface:
//! changing any of them changes every derived address.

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
