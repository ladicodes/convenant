use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{constants::*, errors::CovenantError, events::AmmTokensWithdrawn, state::*};

/// Once the cover is terminal (finalized or expired), returns the owner's escrowed YES/NO tokens so
/// they can claim pm-AMM winnings. Benefit eligibility is recorded on the position and survives this.
#[derive(Accounts)]
pub struct WithdrawCovered<'info> {
    pub owner: Signer<'info>,

    #[account(
        seeds = [AMM_COVER_SEED, cover.pm_market.as_ref()],
        bump = cover.bump,
        has_one = yes_mint,
        has_one = no_mint,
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

    pub yes_mint: Box<Account<'info, Mint>>,
    pub no_mint: Box<Account<'info, Mint>>,

    #[account(mut, seeds = [AMM_ESCROW_YES_SEED, cover.key().as_ref()], bump)]
    pub escrow_yes: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [AMM_ESCROW_NO_SEED, cover.key().as_ref()], bump)]
    pub escrow_no: Box<Account<'info, TokenAccount>>,

    #[account(mut, token::mint = yes_mint, token::authority = owner)]
    pub owner_yes: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = no_mint, token::authority = owner)]
    pub owner_no: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_withdraw_covered(ctx: Context<WithdrawCovered>) -> Result<()> {
    let a = &ctx.accounts;
    require!(
        a.cover.status != MarketStatus::Open,
        CovenantError::MarketNotTerminal
    );
    require!(
        !a.position.tokens_withdrawn,
        CovenantError::TokensAlreadyWithdrawn
    );
    let (yes, no) = (a.position.yes_covered, a.position.no_covered);
    require!(yes > 0 || no > 0, CovenantError::NothingToRedeem);

    let pm_market = a.cover.pm_market;
    let seeds: &[&[u8]] = &[AMM_COVER_SEED, pm_market.as_ref(), &[a.cover.bump]];
    for (amount, from, to, mint) in [
        (yes, &a.escrow_yes, &a.owner_yes, &a.yes_mint),
        (no, &a.escrow_no, &a.owner_no, &a.no_mint),
    ] {
        if amount == 0 {
            continue;
        }
        token::transfer_checked(
            CpiContext::new_with_signer(
                a.token_program.key(),
                TransferChecked {
                    from: from.to_account_info(),
                    mint: mint.to_account_info(),
                    to: to.to_account_info(),
                    authority: a.cover.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            mint.decimals,
        )?;
    }
    ctx.accounts.position.tokens_withdrawn = true;

    emit!(AmmTokensWithdrawn {
        cover: ctx.accounts.cover.key(),
        owner: ctx.accounts.owner.key(),
        yes_amount: yes,
        no_amount: no,
    });
    Ok(())
}
