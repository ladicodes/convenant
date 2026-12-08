use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::{PriceUpdateV2, VerificationLevel};

use crate::{
    constants::*,
    errors::CovenantError,
    events::AmmMarketResolved,
    state::*,
    utils::{
        oracle::{evaluate_observation, Observation, SettlementTerms},
        pm_amm::cpi_resolve_market,
    },
};

/// Settles a cover from an authenticated Pyth observation and resolves the pm-AMM market through
/// Covenant's authority PDA. Permissionless: no human ever picks the pm-AMM winner.
#[derive(Accounts)]
pub struct ResolveAmm<'info> {
    pub finalizer: Signer<'info>,

    #[account(
        mut,
        seeds = [AMM_COVER_SEED, cover.pm_market.as_ref()],
        bump = cover.bump,
        has_one = pm_market,
    )]
    pub cover: Box<Account<'info, AmmCover>>,

    /// CHECK: pm-AMM market authority PDA; seeds checked. Signs the resolve CPI.
    #[account(
        seeds = [AMM_AUTHORITY_SEED, cover.pm_market.as_ref()],
        bump = cover.authority_bump,
    )]
    pub amm_authority: UncheckedAccount<'info>,

    /// CHECK: pm-AMM market; matched to the cover by has_one, validated by pm-AMM.
    #[account(mut)]
    pub pm_market: UncheckedAccount<'info>,

    pub price_update: Box<Account<'info, PriceUpdateV2>>,

    /// CHECK: Predict pm-AMM program.
    #[account(address = PM_AMM_PROGRAM_ID, executable)]
    pub pm_amm_program: UncheckedAccount<'info>,
}

fn settle(ctx: &mut Context<ResolveAmm>, on_time: bool) -> Result<()> {
    let clock = Clock::get()?;
    let update = &ctx.accounts.price_update;
    let m = &update.price_message;
    let obs = Observation {
        feed_id: m.feed_id,
        price: m.price,
        conf: m.conf,
        exponent: m.exponent,
        publish_time: m.publish_time,
        prev_publish_time: m.prev_publish_time,
        fully_verified: matches!(update.verification_level, VerificationLevel::Full),
    };
    let c = &ctx.accounts.cover;
    let terms = SettlementTerms {
        feed_id: c.oracle_feed_id,
        threshold_price: c.threshold_price,
        threshold_expo: c.threshold_expo,
        max_confidence_bps: c.max_confidence_bps,
        observation_start: c.observation_start,
        observation_end: c.observation_end,
    };
    let outcome = evaluate_observation(&terms, &obs, clock.unix_timestamp)?;

    let pm_market = c.pm_market;
    let seeds: &[&[u8]] = &[AMM_AUTHORITY_SEED, pm_market.as_ref(), &[c.authority_bump]];
    cpi_resolve_market(
        &ctx.accounts.pm_amm_program.to_account_info(),
        &ctx.accounts.amm_authority.to_account_info(),
        &ctx.accounts.pm_market.to_account_info(),
        outcome,
        seeds,
    )?;

    let price_update = update.key();
    let finalizer = ctx.accounts.finalizer.key();
    let cover = &mut ctx.accounts.cover;
    if on_time {
        cover.status = MarketStatus::Finalized;
    }
    cover.outcome = outcome;
    cover.amm_resolved = true;
    cover.settlement = SettlementEvidence {
        price_update,
        price: obs.price,
        conf: obs.conf,
        expo: obs.exponent,
        publish_time: obs.publish_time,
        prev_publish_time: obs.prev_publish_time,
        finalizer,
        finalized_at: clock.unix_timestamp,
        finalized_slot: clock.slot,
    };

    emit!(AmmMarketResolved {
        cover: cover.key(),
        pm_market,
        finalizer,
        outcome_yes: outcome == Outcome::Yes,
        on_time,
        price_update,
        price: obs.price,
        publish_time: obs.publish_time,
    });
    Ok(())
}

/// Before the deadline: finalize the cover (reserve becomes releasable) and resolve the pm-AMM.
pub fn handle_finalize_amm(mut ctx: Context<ResolveAmm>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    match ctx.accounts.cover.status {
        MarketStatus::Open => {}
        MarketStatus::Finalized => return err!(CovenantError::MarketAlreadyFinalized),
        MarketStatus::Expired => return err!(CovenantError::MarketAlreadyExpired),
    }
    require!(
        now < ctx.accounts.cover.settlement_deadline,
        CovenantError::SettlementDeadlinePassed
    );
    settle(&mut ctx, true)
}

/// After expiry: the guarantee has already triggered, but the pm-AMM still needs an outcome so traders
/// can claim winnings. Resolves it from the same committed Pyth observation rule.
pub fn handle_resolve_amm_late(mut ctx: Context<ResolveAmm>) -> Result<()> {
    require!(
        ctx.accounts.cover.status == MarketStatus::Expired,
        CovenantError::MarketNotExpired
    );
    require!(
        !ctx.accounts.cover.amm_resolved,
        CovenantError::AmmAlreadyResolved
    );
    settle(&mut ctx, false)
}
