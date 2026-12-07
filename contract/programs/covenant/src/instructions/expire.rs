use anchor_lang::prelude::*;

use crate::{constants::*, errors::CovenantError, events::MarketExpired, state::*};

/// Permissionless: anyone may expire a market once the settlement deadline has passed
/// without timely finalization. Constant cost regardless of participant count.
#[derive(Accounts)]
pub struct Expire<'info> {
    pub caller: Signer<'info>,

    #[account(
        mut,
        seeds = [MARKET_SEED, market.creator.as_ref(), &market.market_id.to_le_bytes()],
        bump = market.bump,
        has_one = guarantee,
    )]
    pub market: Box<Account<'info, Market>>,

    #[account(
        mut,
        seeds = [GUARANTEE_SEED, market.key().as_ref()],
        bump = guarantee.bump,
        has_one = market,
    )]
    pub guarantee: Box<Account<'info, Guarantee>>,
}

pub fn handle_expire(ctx: Context<Expire>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let market = &mut ctx.accounts.market;
    let guarantee = &mut ctx.accounts.guarantee;

    match market.status {
        MarketStatus::Open => {}
        MarketStatus::Finalized => return err!(CovenantError::MarketAlreadyFinalized),
        MarketStatus::Expired => return err!(CovenantError::MarketAlreadyExpired),
    }
    require!(
        now >= market.settlement_deadline,
        CovenantError::DeadlineNotReached
    );
    require!(
        guarantee.status == GuaranteeStatus::Active,
        CovenantError::GuaranteeNotActive
    );

    market.status = MarketStatus::Expired;
    market.expired_at = now;
    guarantee.status = GuaranteeStatus::Triggered;
    guarantee.triggered_at = now;

    emit!(MarketExpired {
        market: market.key(),
        caller: ctx.accounts.caller.key(),
        expired_at: now,
        issued_sets: market.issued_sets,
    });
    Ok(())
}
