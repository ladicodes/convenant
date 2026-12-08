use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{
    constants::*, errors::CovenantError, events::AmmBenefitClaimed, state::*,
    utils::pm_amm::amm_benefit,
};

/// After expiry: pays benefit_per_token for every covered YES and NO token, once per position.
#[derive(Accounts)]
pub struct ClaimAmmBenefit<'info> {
    pub owner: Signer<'info>,

    #[account(
        mut,
        seeds = [AMM_COVER_SEED, cover.pm_market.as_ref()],
        bump = cover.bump,
        has_one = collateral_mint,
        has_one = reserve_vault,
    )]
    pub cover: Box<Account<'info, AmmCover>>,

    #[account(
        mut,
        seeds = [AMM_POSITION_SEED, cover.key().as_ref(), owner.key().as_ref()],
        bump = position.bump,
        has_one = cover,
        has_one = owner,
    )]
    pub position: Box<Account<'info, AmmPosition>>,

    pub collateral_mint: Box<Account<'info, Mint>>,

    #[account(mut)]
    pub reserve_vault: Box<Account<'info, TokenAccount>>,

    #[account(mut, token::mint = collateral_mint, token::authority = owner)]
    pub owner_token_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_claim_amm_benefit(ctx: Context<ClaimAmmBenefit>) -> Result<()> {
    let cover = &ctx.accounts.cover;
    let p = &ctx.accounts.position;
    require!(
        cover.status == MarketStatus::Expired,
        CovenantError::MarketNotExpired
    );
    require!(
        cover.guarantee_status == GuaranteeStatus::Triggered,
        CovenantError::GuaranteeNotTriggered
    );
    require!(!p.benefit_claimed, CovenantError::BenefitAlreadyClaimed);

    let tokens = p
        .yes_covered
        .checked_add(p.no_covered)
        .ok_or(error!(CovenantError::ArithmeticOverflow))?;
    let amount = amm_benefit(tokens, cover.benefit_per_token, cover.decimals)?;
    require!(amount > 0, CovenantError::NoEligibleUnits);
    let new_total = cover
        .total_claimed
        .checked_add(amount)
        .ok_or(error!(CovenantError::ArithmeticOverflow))?;
    require!(
        new_total
            .checked_add(cover.released_amount)
            .ok_or(error!(CovenantError::ArithmeticOverflow))?
            <= cover.funded_reserve,
        CovenantError::ReserveExhausted
    );

    let pm_market = cover.pm_market;
    let seeds: &[&[u8]] = &[AMM_COVER_SEED, pm_market.as_ref(), &[cover.bump]];
    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.reserve_vault.to_account_info(),
                mint: ctx.accounts.collateral_mint.to_account_info(),
                to: ctx.accounts.owner_token_account.to_account_info(),
                authority: ctx.accounts.cover.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        ctx.accounts.collateral_mint.decimals,
    )?;

    let p = &mut ctx.accounts.position;
    p.benefit_claimed = true;
    p.benefit_amount = amount;
    ctx.accounts.cover.total_claimed = new_total;

    emit!(AmmBenefitClaimed {
        cover: ctx.accounts.cover.key(),
        owner: ctx.accounts.owner.key(),
        covered_tokens: tokens,
        amount,
        total_claimed: new_total,
    });
    Ok(())
}
