use anchor_lang::prelude::*;

use crate::{constants::*, errors::CovenantError, events::AmmCoverExpired, state::*};

/// Permissionless: at/after the deadline without timely settlement, triggers the guarantee.
#[derive(Accounts)]
pub struct ExpireAmm<'info> {
    pub caller: Signer<'info>,

    #[account(
        mut,
        seeds = [AMM_COVER_SEED, cover.pm_market.as_ref()],
        bump = cover.bump,
    )]
    pub cover: Box<Account<'info, AmmCover>>,
}

pub fn handle_expire_amm(ctx: Context<ExpireAmm>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let cover = &mut ctx.accounts.cover;
    match cover.status {
        MarketStatus::Open => {}
        MarketStatus::Finalized => return err!(CovenantError::MarketAlreadyFinalized),
        MarketStatus::Expired => return err!(CovenantError::MarketAlreadyExpired),
    }
    require!(
        now >= cover.settlement_deadline,
        CovenantError::DeadlineNotReached
    );
    require!(
        cover.guarantee_status == GuaranteeStatus::Active,
        CovenantError::GuaranteeNotActive
    );
    cover.status = MarketStatus::Expired;
    cover.expired_at = now;
    cover.guarantee_status = GuaranteeStatus::Triggered;

    emit!(AmmCoverExpired {
        cover: cover.key(),
        caller: ctx.accounts.caller.key(),
        expired_at: now,
        covered_total: cover.covered_total,
    });
    Ok(())
}
