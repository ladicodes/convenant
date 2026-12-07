use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{
    constants::*,
    errors::CovenantError,
    events::CollateralRedeemed,
    state::*,
    utils::math::{expiry_refund, finalized_payout},
};

/// Returns underlying collateral from the market collateral vault. Never touches the guarantee.
#[derive(Accounts)]
pub struct Redeem<'info> {
    pub owner: Signer<'info>,

    #[account(
        mut,
        seeds = [MARKET_SEED, market.creator.as_ref(), &market.market_id.to_le_bytes()],
        bump = market.bump,
        has_one = collateral_mint,
        has_one = collateral_vault,
    )]
    pub market: Box<Account<'info, Market>>,

    #[account(
        mut,
        seeds = [POSITION_SEED, market.key().as_ref(), owner.key().as_ref()],
        bump = position.bump,
        has_one = market,
        has_one = owner,
    )]
    pub position: Box<Account<'info, Position>>,

    pub collateral_mint: Box<Account<'info, Mint>>,

    #[account(mut)]
    pub collateral_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = collateral_mint,
        token::authority = owner,
    )]
    pub owner_token_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_redeem(ctx: Context<Redeem>) -> Result<()> {
    let market = &ctx.accounts.market;
    let position = &ctx.accounts.position;

    require!(
        !position.collateral_redeemed,
        CovenantError::AlreadyRedeemed
    );
    let (amount, expired_path) = match market.status {
        MarketStatus::Open => return err!(CovenantError::MarketNotTerminal),
        MarketStatus::Expired => (
            expiry_refund(position.yes_units, position.no_units, market.cost_per_set)?,
            true,
        ),
        // Reachable only after authenticated finalization (Task 2).
        MarketStatus::Finalized => (
            finalized_payout(
                market.outcome,
                position.yes_units,
                position.no_units,
                market.cost_per_set,
            )?,
            false,
        ),
    };
    require!(amount > 0, CovenantError::NothingToRedeem);

    let new_total_redeemed = market
        .collateral_redeemed
        .checked_add(amount)
        .ok_or(error!(CovenantError::ArithmeticOverflow))?;

    let market_id = market.market_id.to_le_bytes();
    let seeds: &[&[u8]] = &[
        MARKET_SEED,
        market.creator.as_ref(),
        &market_id,
        &[market.bump],
    ];
    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.collateral_vault.to_account_info(),
                mint: ctx.accounts.collateral_mint.to_account_info(),
                to: ctx.accounts.owner_token_account.to_account_info(),
                authority: ctx.accounts.market.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        ctx.accounts.collateral_mint.decimals,
    )?;

    // Position is preserved: compensation entitlement survives redemption.
    let position = &mut ctx.accounts.position;
    position.collateral_redeemed = true;
    position.redeemed_amount = amount;
    ctx.accounts.market.collateral_redeemed = new_total_redeemed;

    emit!(CollateralRedeemed {
        market: ctx.accounts.market.key(),
        owner: ctx.accounts.owner.key(),
        amount,
        expired_path,
    });
    Ok(())
}
