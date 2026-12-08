use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{
    constants::*, errors::CovenantError, events::AmmReserveReleased, state::*,
    utils::pm_amm::amm_benefit,
};

/// Permissionless, pays the creator only.
/// Finalized: the whole remaining reserve returns to the creator.
/// Expired: only the part no covered position can ever claim (covered_total is frozen).
#[derive(Accounts)]
pub struct ReleaseAmmReserve<'info> {
    pub caller: Signer<'info>,

    #[account(
        mut,
        seeds = [AMM_COVER_SEED, cover.pm_market.as_ref()],
        bump = cover.bump,
        has_one = collateral_mint,
        has_one = reserve_vault,
    )]
    pub cover: Box<Account<'info, AmmCover>>,

    pub collateral_mint: Box<Account<'info, Mint>>,

    #[account(mut)]
    pub reserve_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = collateral_mint,
        constraint = creator_token_account.owner == cover.creator @ CovenantError::ReserveAccountingViolation,
    )]
    pub creator_token_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_release_amm_reserve(ctx: Context<ReleaseAmmReserve>) -> Result<()> {
    let c = &ctx.accounts.cover;
    let available = c
        .funded_reserve
        .checked_sub(c.total_claimed)
        .and_then(|v| v.checked_sub(c.released_amount))
        .ok_or(error!(CovenantError::ReserveAccountingViolation))?;
    let (amount, outstanding) = match c.status {
        MarketStatus::Open => return err!(CovenantError::MarketNotTerminal),
        MarketStatus::Finalized => {
            require!(
                c.guarantee_status == GuaranteeStatus::Active,
                CovenantError::GuaranteeNotActive
            );
            (available, 0)
        }
        MarketStatus::Expired => {
            let liability = amm_benefit(c.covered_total, c.benefit_per_token, c.decimals)?;
            let outstanding = liability.saturating_sub(c.total_claimed);
            let excess = available
                .checked_sub(outstanding)
                .ok_or(error!(CovenantError::ReserveAccountingViolation))?;
            require!(excess > 0, CovenantError::NoExcessReserve);
            (excess, outstanding)
        }
    };

    let pm_market = c.pm_market;
    let seeds: &[&[u8]] = &[AMM_COVER_SEED, pm_market.as_ref(), &[c.bump]];
    if amount > 0 {
        token::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.reserve_vault.to_account_info(),
                    mint: ctx.accounts.collateral_mint.to_account_info(),
                    to: ctx.accounts.creator_token_account.to_account_info(),
                    authority: ctx.accounts.cover.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            ctx.accounts.collateral_mint.decimals,
        )?;
    }

    let cover = &mut ctx.accounts.cover;
    cover.released_amount = cover
        .released_amount
        .checked_add(amount)
        .ok_or(error!(CovenantError::ArithmeticOverflow))?;
    if cover.status == MarketStatus::Finalized {
        cover.guarantee_status = GuaranteeStatus::Released;
    }

    emit!(AmmReserveReleased {
        cover: cover.key(),
        creator: cover.creator,
        amount,
        outstanding_liability: outstanding,
    });
    Ok(())
}
