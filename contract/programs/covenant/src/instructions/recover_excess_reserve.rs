use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{
    constants::*, errors::CovenantError, events::ExcessReserveRecovered, state::*,
    utils::math::excess_reserve,
};

/// Creator-only, after expiry: withdraws guarantee collateral that can never be owed.
/// issued_sets is frozen once the market is terminal, so the outstanding liability is exact.
/// The guarantee stays TRIGGERED; every eligible holder can still claim in full afterwards.
#[derive(Accounts)]
pub struct RecoverExcessReserve<'info> {
    pub creator: Signer<'info>,

    #[account(
        seeds = [MARKET_SEED, market.creator.as_ref(), &market.market_id.to_le_bytes()],
        bump = market.bump,
        has_one = creator,
        has_one = collateral_mint,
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

    pub collateral_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        address = guarantee.vault,
        seeds = [GUARANTEE_VAULT_SEED, market.key().as_ref()],
        bump = guarantee.vault_bump,
    )]
    pub guarantee_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = collateral_mint,
        token::authority = creator,
    )]
    pub creator_token_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_recover_excess_reserve(ctx: Context<RecoverExcessReserve>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let market = &ctx.accounts.market;
    let guarantee = &ctx.accounts.guarantee;

    require!(
        market.status == MarketStatus::Expired,
        CovenantError::MarketNotExpired
    );
    require!(
        guarantee.status == GuaranteeStatus::Triggered,
        CovenantError::GuaranteeNotTriggered
    );

    let (excess, outstanding) = excess_reserve(
        guarantee.funded_reserve,
        guarantee.total_claimed,
        guarantee.released_amount,
        market.issued_sets,
        guarantee.benefit_per_unit,
    )?;
    require!(excess > 0, CovenantError::NoExcessReserve);
    let total_released = guarantee
        .released_amount
        .checked_add(excess)
        .ok_or(error!(CovenantError::ArithmeticOverflow))?;

    let market_key = market.key();
    let seeds: &[&[u8]] = &[GUARANTEE_SEED, market_key.as_ref(), &[guarantee.bump]];
    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.guarantee_vault.to_account_info(),
                mint: ctx.accounts.collateral_mint.to_account_info(),
                to: ctx.accounts.creator_token_account.to_account_info(),
                authority: ctx.accounts.guarantee.to_account_info(),
            },
            &[seeds],
        ),
        excess,
        ctx.accounts.collateral_mint.decimals,
    )?;

    let guarantee = &mut ctx.accounts.guarantee;
    guarantee.released_amount = total_released;
    guarantee.released_at = now;

    emit!(ExcessReserveRecovered {
        market: market_key,
        creator: ctx.accounts.creator.key(),
        amount: excess,
        outstanding_liability: outstanding,
        total_released,
    });
    Ok(())
}
