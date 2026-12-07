use anchor_lang::prelude::*;

/// PDA: ["position", market, owner]. One per participant per market; owner-bound, non-transferable.
#[account]
#[derive(InitSpace)]
pub struct Position {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub yes_units: u64,
    pub no_units: u64,
    pub collateral_deposited: u64,
    pub collateral_redeemed: bool,
    pub redeemed_amount: u64,
    pub compensation_claimed: bool,
    pub compensation_amount: u64,
    pub bump: u8,
}
