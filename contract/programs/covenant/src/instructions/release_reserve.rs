use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{constants::*, errors::CovenantError, events::ReserveReleased, state::*};

/// Permissionless: after timely finalization, returns the accounted guarantee reserve to the
/// creator. The destination is fixed to a token account owned by `market.creator`.
/// Only accounted funds move (funded - claimed - released); unsolicited vault deposits stay put.
#[derive(Accounts)]
pub struct ReleaseReserve<'info> {
    pub caller: Signer<'info>,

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
        token::authority = market.creator,
    )]
    pub creator_token_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_release_reserve(ctx: Context<ReleaseReserve>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let market = &ctx.accounts.market;
    let guarantee = &ctx.accounts.guarantee;

    require!(
        market.status == MarketStatus::Finalized,
        CovenantError::MarketNotFinalized
    );
    require!(
        guarantee.status == GuaranteeStatus::Active,
        CovenantError::GuaranteeNotActive
    );

    let amount = guarantee
        .funded_reserve
        .checked_sub(guarantee.total_claimed)
        .and_then(|v| v.checked_sub(guarantee.released_amount))
        .ok_or(error!(CovenantError::ReserveAccountingViolation))?;
    let total_released = guarantee
        .released_amount
        .checked_add(amount)
        .ok_or(error!(CovenantError::ArithmeticOverflow))?;

    let market_key = market.key();
    let seeds: &[&[u8]] = &[GUARANTEE_SEED, market_key.as_ref(), &[guarantee.bump]];
    if amount > 0 {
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
            amount,
            ctx.accounts.collateral_mint.decimals,
        )?;
    }

    let guarantee = &mut ctx.accounts.guarantee;
    guarantee.status = GuaranteeStatus::Released;
    guarantee.released_amount = total_released;
    guarantee.released_at = now;

    emit!(ReserveReleased {
        market: market_key,
        creator: ctx.accounts.market.creator,
        amount,
    });
    Ok(())
}
