#![allow(unexpected_cfgs)]

pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod state;
pub mod utils;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("HnXMqxFnn5NLACF7RWckLhw84kiAnrQ1ZHVdHoMGhdL6");

#[program]
pub mod covenant {
    use super::*;

    /// Creates a market with immutable terms and atomically funds the full guarantee reserve.
    pub fn create_market(ctx: Context<CreateMarket>, params: CreateMarketParams) -> Result<()> {
        instructions::create_market::handle_create_market(ctx, params)
    }

    /// Buys `quantity` complete sets (1 YES + 1 NO each) before the participation cutoff.
    pub fn acquire_sets(ctx: Context<AcquireSets>, quantity: u64) -> Result<()> {
        instructions::acquire_sets::handle_acquire_sets(ctx, quantity)
    }

    /// Permissionless: at/after the deadline, marks the market Expired and the guarantee Triggered.
    pub fn expire(ctx: Context<Expire>) -> Result<()> {
        instructions::expire::handle_expire(ctx)
    }

    /// Owner redeems underlying collateral from a terminal market (once).
    pub fn redeem(ctx: Context<Redeem>) -> Result<()> {
        instructions::redeem::handle_redeem(ctx)
    }

    /// Owner claims the deadline benefit from the guarantee vault after expiry (once).
    pub fn claim_benefit(ctx: Context<ClaimBenefit>) -> Result<()> {
        instructions::claim_benefit::handle_claim_benefit(ctx)
    }

    /// Permissionless: settles from the first authenticated Pyth update in the observation window.
    pub fn finalize(ctx: Context<Finalize>) -> Result<()> {
        instructions::finalize::handle_finalize(ctx)
    }

    /// Permissionless: after finalization, returns the accounted reserve to the creator.
    pub fn release_reserve(ctx: Context<ReleaseReserve>) -> Result<()> {
        instructions::release_reserve::handle_release_reserve(ctx)
    }

    /// Creator-only, after expiry: recovers reserve not needed for any outstanding claim.
    pub fn recover_excess_reserve(ctx: Context<RecoverExcessReserve>) -> Result<()> {
        instructions::recover_excess_reserve::handle_recover_excess_reserve(ctx)
    }
}
