use anchor_lang::prelude::*;

/// One-way: Active -> Released (timely finalization, Task 2) | Triggered (expiry).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum GuaranteeStatus {
    Active,
    Released,
    Triggered,
}

/// PDA: ["guarantee", market]. Authority of the guarantee vault.
#[account]
#[derive(InitSpace)]
pub struct Guarantee {
    pub market: Pubkey,
    /// PDA token account ["guarantee_vault", market], authority = this guarantee PDA.
    pub vault: Pubkey,
    /// Compensation per eligible outcome unit (YES or NO), collateral base units.
    pub benefit_per_unit: u64,
    /// 2 x max_sets x benefit_per_unit.
    pub required_reserve: u64,
    pub funded_reserve: u64,
    pub total_claimed: u64,
    pub status: GuaranteeStatus,
    pub triggered_at: i64,
    /// Reserve release metadata (Task 2 `release_reserve`).
    pub released_amount: u64,
    pub released_at: i64,
    pub bump: u8,
    pub vault_bump: u8,
}
