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

declare_id!("3tQzbodFN3k4MsdrB2QB51YVsyQeDiD8FZiNCnCpPDhv");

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

    // ---- Predict pm-AMM integration ----

    /// Creates a pm-AMM market (Covenant PDA as resolution authority) and funds its deadline reserve.
    pub fn create_amm_market(
        ctx: Context<CreateAmmMarket>,
        params: CreateAmmMarketParams,
    ) -> Result<()> {
        instructions::amm::create_amm_market::handle_create_amm_market(ctx, params)
    }

    /// Locks pm-AMM YES/NO tokens in escrow before the cutoff, making them eligible for the benefit.
    pub fn cover(ctx: Context<ChangeCover>, yes_amount: u64, no_amount: u64) -> Result<()> {
        instructions::amm::cover::handle_cover(ctx, yes_amount, no_amount)
    }

    /// Unlocks covered tokens before the cutoff.
    pub fn uncover(ctx: Context<ChangeCover>, yes_amount: u64, no_amount: u64) -> Result<()> {
        instructions::amm::cover::handle_uncover(ctx, yes_amount, no_amount)
    }

    /// Permissionless: settles from Pyth before the deadline and resolves the pm-AMM market.
    pub fn finalize_amm(ctx: Context<ResolveAmm>) -> Result<()> {
        instructions::amm::resolve::handle_finalize_amm(ctx)
    }

    /// Permissionless: after the deadline without settlement, triggers the guarantee.
    pub fn expire_amm(ctx: Context<ExpireAmm>) -> Result<()> {
        instructions::amm::expire_amm::handle_expire_amm(ctx)
    }

    /// Permissionless: after expiry, resolves the pm-AMM market from the committed Pyth rule.
    pub fn resolve_amm_late(ctx: Context<ResolveAmm>) -> Result<()> {
        instructions::amm::resolve::handle_resolve_amm_late(ctx)
    }

    /// After expiry: pays the deadline benefit for the position's covered tokens (once).
    pub fn claim_amm_benefit(ctx: Context<ClaimAmmBenefit>) -> Result<()> {
        instructions::amm::claim_amm_benefit::handle_claim_amm_benefit(ctx)
    }

    /// After settlement or expiry: returns the position's escrowed tokens (once).
    pub fn withdraw_covered(ctx: Context<WithdrawCovered>) -> Result<()> {
        instructions::amm::withdraw_covered::handle_withdraw_covered(ctx)
    }

    /// Permissionless: returns reserve no covered position can claim to the creator.
    pub fn release_amm_reserve(ctx: Context<ReleaseAmmReserve>) -> Result<()> {
        instructions::amm::release_amm_reserve::handle_release_amm_reserve(ctx)
    }

    /// Permissionless: forwards the creator's pm-AMM swap fees to the creator.
    pub fn collect_amm_fees(ctx: Context<CollectAmmFees>) -> Result<()> {
        instructions::amm::collect_amm_fees::handle_collect_amm_fees(ctx)
    }
}
