use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::{PriceUpdateV2, VerificationLevel};

use crate::{
    constants::*,
    errors::CovenantError,
    events::MarketFinalized,
    state::*,
    utils::oracle::{evaluate_observation, Observation, SettlementTerms},
};

/// Permissionless settlement from an authenticated Pyth observation.
/// `Account<PriceUpdateV2>` enforces owner == Pyth receiver program and the account discriminator;
/// the receiver only writes accounts after verifying the Wormhole-signed Merkle root and leaf proof.
#[derive(Accounts)]
pub struct Finalize<'info> {
    pub finalizer: Signer<'info>,

    #[account(
        mut,
        seeds = [MARKET_SEED, market.creator.as_ref(), &market.market_id.to_le_bytes()],
        bump = market.bump,
    )]
    pub market: Box<Account<'info, Market>>,

    pub price_update: Box<Account<'info, PriceUpdateV2>>,
}

pub fn handle_finalize(ctx: Context<Finalize>) -> Result<()> {
    let clock = Clock::get()?;
    let market = &mut ctx.accounts.market;

    match market.status {
        MarketStatus::Open => {}
        MarketStatus::Finalized => return err!(CovenantError::MarketAlreadyFinalized),
        MarketStatus::Expired => return err!(CovenantError::MarketAlreadyExpired),
    }
    require!(
        clock.unix_timestamp < market.settlement_deadline,
        CovenantError::SettlementDeadlinePassed
    );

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
    let terms = SettlementTerms {
        feed_id: market.oracle_feed_id,
        threshold_price: market.threshold_price,
        threshold_expo: market.threshold_expo,
        max_confidence_bps: market.max_confidence_bps,
        observation_start: market.observation_start,
        observation_end: market.observation_end,
    };
    let outcome = evaluate_observation(&terms, &obs, clock.unix_timestamp)?;

    market.status = MarketStatus::Finalized;
    market.outcome = outcome;
    market.settlement = SettlementEvidence {
        price_update: update.key(),
        price: obs.price,
        conf: obs.conf,
        expo: obs.exponent,
        publish_time: obs.publish_time,
        prev_publish_time: obs.prev_publish_time,
        finalizer: ctx.accounts.finalizer.key(),
        finalized_at: clock.unix_timestamp,
        finalized_slot: clock.slot,
    };

    emit!(MarketFinalized {
        market: market.key(),
        finalizer: ctx.accounts.finalizer.key(),
        outcome_yes: outcome == Outcome::Yes,
        price_update: update.key(),
        price: obs.price,
        conf: obs.conf,
        expo: obs.exponent,
        publish_time: obs.publish_time,
        prev_publish_time: obs.prev_publish_time,
    });
    Ok(())
}
