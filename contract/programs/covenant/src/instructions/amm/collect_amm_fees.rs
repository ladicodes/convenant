use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{constants::*, errors::CovenantError, events::AmmFeesCollected, state::*};

/// Permissionless: forwards the creator half of pm-AMM swap fees (paid to the authority PDA's fee vault)
/// to the creator.
#[derive(Accounts)]
pub struct CollectAmmFees<'info> {
    pub caller: Signer<'info>,

    #[account(
        seeds = [AMM_COVER_SEED, cover.pm_market.as_ref()],
        bump = cover.bump,
        has_one = collateral_mint,
    )]
    pub cover: Box<Account<'info, AmmCover>>,

    /// CHECK: fee vault authority PDA; seeds checked.
    #[account(seeds = [AMM_AUTHORITY_SEED, cover.pm_market.as_ref()], bump = cover.authority_bump)]
    pub amm_authority: UncheckedAccount<'info>,

    #[account(mut, seeds = [AMM_FEES_SEED, cover.key().as_ref()], bump = cover.fee_vault_bump)]
    pub fee_vault: Box<Account<'info, TokenAccount>>,

    pub collateral_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        token::mint = collateral_mint,
        constraint = creator_token_account.owner == cover.creator @ CovenantError::ReserveAccountingViolation,
    )]
    pub creator_token_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_collect_amm_fees(ctx: Context<CollectAmmFees>) -> Result<()> {
    let amount = ctx.accounts.fee_vault.amount;
    require!(amount > 0, CovenantError::NothingToCollect);
    let c = &ctx.accounts.cover;
    let pm_market = c.pm_market;
    let seeds: &[&[u8]] = &[AMM_AUTHORITY_SEED, pm_market.as_ref(), &[c.authority_bump]];
    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.fee_vault.to_account_info(),
                mint: ctx.accounts.collateral_mint.to_account_info(),
                to: ctx.accounts.creator_token_account.to_account_info(),
                authority: ctx.accounts.amm_authority.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        ctx.accounts.collateral_mint.decimals,
    )?;
    emit!(AmmFeesCollected {
        cover: c.key(),
        creator: c.creator,
        amount,
    });
    Ok(())
}
