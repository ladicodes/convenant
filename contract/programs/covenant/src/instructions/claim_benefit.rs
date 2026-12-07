use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{
    constants::*, errors::CovenantError, events::BenefitClaimed, state::*,
    utils::math::benefit_amount,
};

/// Pays the deadline benefit from the guarantee vault. Independent of `redeem`;
/// may run before or after it. The market account is read-only here.
#[derive(Accounts)]
pub struct ClaimBenefit<'info> {
    pub owner: Signer<'info>,

    #[account(
        seeds = [MARKET_SEED, market.creator.as_ref(), &market.market_id.to_le_bytes()],
        bump = market.bump,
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

    #[account(
        mut,
        seeds = [POSITION_SEED, market.key().as_ref(), owner.key().as_ref()],
        bump = position.bump,
        has_one = market,
        has_one = owner,
    )]
    pub position: Box<Account<'info, Position>>,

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
        token::authority = owner,
    )]
    pub owner_token_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_claim_benefit(ctx: Context<ClaimBenefit>) -> Result<()> {
    let market = &ctx.accounts.market;
    let guarantee = &ctx.accounts.guarantee;
    let position = &ctx.accounts.position;

    require!(
        market.status == MarketStatus::Expired,
        CovenantError::MarketNotExpired
    );
    require!(
        guarantee.status == GuaranteeStatus::Triggered,
        CovenantError::GuaranteeNotTriggered
    );
    require!(
        !position.compensation_claimed,
        CovenantError::BenefitAlreadyClaimed
    );

    let (units, amount) = benefit_amount(
        position.yes_units,
        position.no_units,
        guarantee.benefit_per_unit,
    )?;
    require!(amount > 0, CovenantError::NoEligibleUnits);
    let new_total = guarantee
        .total_claimed
        .checked_add(amount)
        .ok_or(error!(CovenantError::ArithmeticOverflow))?;
    let committed = new_total
        .checked_add(guarantee.released_amount)
        .ok_or(error!(CovenantError::ArithmeticOverflow))?;
    require!(
        committed <= guarantee.funded_reserve,
        CovenantError::ReserveExhausted
    );

    let market_key = market.key();
    let seeds: &[&[u8]] = &[GUARANTEE_SEED, market_key.as_ref(), &[guarantee.bump]];
    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.guarantee_vault.to_account_info(),
                mint: ctx.accounts.collateral_mint.to_account_info(),
                to: ctx.accounts.owner_token_account.to_account_info(),
                authority: ctx.accounts.guarantee.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        ctx.accounts.collateral_mint.decimals,
    )?;

    let position = &mut ctx.accounts.position;
    position.compensation_claimed = true;
    position.compensation_amount = amount;
    ctx.accounts.guarantee.total_claimed = new_total;

    emit!(BenefitClaimed {
        market: market_key,
        owner: ctx.accounts.owner.key(),
        eligible_units: units,
        amount,
        guarantee_total_claimed: new_total,
    });
    Ok(())
}
