use anchor_lang::prelude::*;

/// Stored lifecycle. `LOCKED` is derived (Open && now >= participation_cutoff), never stored.
/// Transitions are one-way: Open -> Finalized | Expired.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum MarketStatus {
    Open,
    Finalized,
    Expired,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum Outcome {
    Undecided,
    Yes,
    No,
}

/// Authenticated oracle observation that finalized the market.
/// Written only by the Task 2 `finalize` instruction; zeroed until then.
#[derive(
    AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default, InitSpace,
)]
pub struct SettlementEvidence {
    /// Pyth `PriceUpdateV2` account that supplied the observation.
    pub price_update: Pubkey,
    pub price: i64,
    pub conf: u64,
    pub expo: i32,
    pub publish_time: i64,
    /// Authenticated predecessor timestamp; prev_publish_time < observation_start <= publish_time.
    pub prev_publish_time: i64,
    /// Permissionless caller that submitted the evidence.
    pub finalizer: Pubkey,
    pub finalized_at: i64,
    pub finalized_slot: u64,
}

/// PDA: ["market", creator, market_id.to_le_bytes()]. Constant size; all terms immutable after creation.
#[account]
#[derive(InitSpace)]
pub struct Market {
    pub creator: Pubkey,
    pub market_id: u64,
    pub collateral_mint: Pubkey,
    /// PDA token account ["collateral_vault", market], authority = this market PDA.
    pub collateral_vault: Pubkey,
    /// PDA ["guarantee", market].
    pub guarantee: Pubkey,

    // Committed settlement condition: YES iff observed price >= threshold_price x 10^threshold_expo.
    pub oracle_feed_id: [u8; 32],
    pub threshold_price: i64,
    pub threshold_expo: i32,
    pub max_confidence_bps: u16,

    // Committed timeline (unix seconds, on-chain Clock).
    pub participation_cutoff: i64,
    pub observation_start: i64,
    pub observation_end: i64,
    pub settlement_deadline: i64,

    // Complete-set economics (collateral base units).
    pub cost_per_set: u64,
    pub max_sets: u64,
    pub issued_sets: u64,
    /// Total collateral paid out of the collateral vault by `redeem`.
    pub collateral_redeemed: u64,

    pub status: MarketStatus,
    pub outcome: Outcome,
    pub settlement: SettlementEvidence,
    pub created_at: i64,
    pub expired_at: i64,

    pub bump: u8,
    pub collateral_vault_bump: u8,
}

impl Market {
    pub fn is_locked(&self, now: i64) -> bool {
        self.status == MarketStatus::Open && now >= self.participation_cutoff
    }
}
