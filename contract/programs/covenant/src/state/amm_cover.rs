use anchor_lang::prelude::*;

use super::{GuaranteeStatus, MarketStatus, Outcome, SettlementEvidence};

/// PDA: ["amm_cover", pm_market]. A Covenant deadline guarantee wrapped around a pm-AMM market.
///
/// Covenant creates the pm-AMM market with the `amm_authority` PDA as its resolution authority, so the
/// pm-AMM outcome can only be set by Covenant from an authenticated Pyth observation (`finalize_amm`,
/// `resolve_amm_late`). Traders buy and sell YES/NO on the pm-AMM curve, and lock (cover) the tokens
/// they hold before the participation cutoff to become eligible for the deadline benefit.
#[account]
#[derive(InitSpace)]
pub struct AmmCover {
    pub creator: Pubkey,
    /// pm-AMM market PDA ["market", amm_market_id] owned by the pm-AMM program.
    pub pm_market: Pubkey,
    pub amm_market_id: u64,
    pub collateral_mint: Pubkey,
    pub yes_mint: Pubkey,
    pub no_mint: Pubkey,
    /// Decimals shared by collateral and outcome tokens (pm-AMM mints YES/NO with the collateral's).
    pub decimals: u8,

    // Committed settlement condition: YES iff observed price >= threshold_price x 10^threshold_expo.
    pub oracle_feed_id: [u8; 32],
    pub threshold_price: i64,
    pub threshold_expo: i32,
    pub max_confidence_bps: u16,

    // Committed timeline. participation_cutoff is also the pm-AMM market's end_ts (trading stops).
    pub participation_cutoff: i64,
    pub observation_start: i64,
    pub observation_end: i64,
    pub settlement_deadline: i64,

    /// Benefit paid per whole covered outcome token (10^decimals base units), collateral base units.
    pub benefit_per_token: u64,
    /// Cap on covered outcome tokens (YES + NO, base units); a multiple of 10^decimals.
    pub max_covered: u64,
    /// Currently covered outcome tokens (YES + NO, base units). Frozen at the cutoff.
    pub covered_total: u64,

    // Guarantee reserve (collateral base units), held in ["amm_reserve", cover].
    pub reserve_vault: Pubkey,
    pub required_reserve: u64,
    pub funded_reserve: u64,
    pub total_claimed: u64,
    pub released_amount: u64,
    pub guarantee_status: GuaranteeStatus,

    pub status: MarketStatus,
    pub outcome: Outcome,
    /// True once Covenant has resolved the pm-AMM market (on time or late).
    pub amm_resolved: bool,
    pub settlement: SettlementEvidence,
    pub created_at: i64,
    pub expired_at: i64,

    pub bump: u8,
    pub authority_bump: u8,
    pub reserve_vault_bump: u8,
    pub fee_vault_bump: u8,
}

/// PDA: ["amm_position", cover, owner]. Outcome tokens this owner locked in the cover escrows.
#[account]
#[derive(InitSpace)]
pub struct AmmPosition {
    pub cover: Pubkey,
    pub owner: Pubkey,
    pub yes_covered: u64,
    pub no_covered: u64,
    pub benefit_claimed: bool,
    pub benefit_amount: u64,
    pub tokens_withdrawn: bool,
    pub bump: u8,
}
