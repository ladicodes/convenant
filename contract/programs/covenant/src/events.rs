use anchor_lang::prelude::*;

#[event]
pub struct MarketCreated {
    pub market: Pubkey,
    pub creator: Pubkey,
    pub market_id: u64,
    pub collateral_mint: Pubkey,
    pub cost_per_set: u64,
    pub max_sets: u64,
    pub benefit_per_unit: u64,
    pub reserve_funded: u64,
    pub participation_cutoff: i64,
    pub settlement_deadline: i64,
}

#[event]
pub struct SetsAcquired {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub quantity: u64,
    pub collateral_paid: u64,
    pub position_yes_units: u64,
    pub position_no_units: u64,
    pub market_issued_sets: u64,
}

#[event]
pub struct MarketExpired {
    pub market: Pubkey,
    pub caller: Pubkey,
    pub expired_at: i64,
    pub issued_sets: u64,
}

#[event]
pub struct CollateralRedeemed {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
    pub expired_path: bool,
}

#[event]
pub struct BenefitClaimed {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub eligible_units: u64,
    pub amount: u64,
    pub guarantee_total_claimed: u64,
}

#[event]
pub struct MarketFinalized {
    pub market: Pubkey,
    pub finalizer: Pubkey,
    pub outcome_yes: bool,
    pub price_update: Pubkey,
    pub price: i64,
    pub conf: u64,
    pub expo: i32,
    pub publish_time: i64,
    pub prev_publish_time: i64,
}

#[event]
pub struct ReserveReleased {
    pub market: Pubkey,
    pub creator: Pubkey,
    pub amount: u64,
}

#[event]
pub struct ExcessReserveRecovered {
    pub market: Pubkey,
    pub creator: Pubkey,
    pub amount: u64,
    pub outstanding_liability: u64,
    pub total_released: u64,
}

#[event]
pub struct AmmMarketCreated {
    pub cover: Pubkey,
    pub pm_market: Pubkey,
    pub creator: Pubkey,
    pub amm_market_id: u64,
    pub collateral_mint: Pubkey,
    pub benefit_per_token: u64,
    pub max_covered: u64,
    pub reserve_funded: u64,
    pub participation_cutoff: i64,
    pub settlement_deadline: i64,
}

#[event]
pub struct AmmCoverChanged {
    pub cover: Pubkey,
    pub owner: Pubkey,
    /// True when covering, false when uncovering.
    pub covering: bool,
    pub yes_amount: u64,
    pub no_amount: u64,
    pub position_yes_covered: u64,
    pub position_no_covered: u64,
    pub covered_total: u64,
}

#[event]
pub struct AmmMarketResolved {
    pub cover: Pubkey,
    pub pm_market: Pubkey,
    pub finalizer: Pubkey,
    pub outcome_yes: bool,
    /// False when resolved after the deadline (the guarantee had already triggered).
    pub on_time: bool,
    pub price_update: Pubkey,
    pub price: i64,
    pub publish_time: i64,
}

#[event]
pub struct AmmCoverExpired {
    pub cover: Pubkey,
    pub caller: Pubkey,
    pub expired_at: i64,
    pub covered_total: u64,
}

#[event]
pub struct AmmBenefitClaimed {
    pub cover: Pubkey,
    pub owner: Pubkey,
    pub covered_tokens: u64,
    pub amount: u64,
    pub total_claimed: u64,
}

#[event]
pub struct AmmTokensWithdrawn {
    pub cover: Pubkey,
    pub owner: Pubkey,
    pub yes_amount: u64,
    pub no_amount: u64,
}

#[event]
pub struct AmmReserveReleased {
    pub cover: Pubkey,
    pub creator: Pubkey,
    pub amount: u64,
    pub outstanding_liability: u64,
}

#[event]
pub struct AmmFeesCollected {
    pub cover: Pubkey,
    pub creator: Pubkey,
    pub amount: u64,
}
