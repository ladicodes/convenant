use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{constants::*, errors::CovenantError, events::AmmCoverChanged, state::*};

/// Locks (cover) or unlocks (uncover) pm-AMM outcome tokens in the cover escrows before the cutoff.
/// Covered tokens are eligible for the deadline benefit; uncovered tokens trade freely on the pm-AMM.
#[derive(Accounts)]
pub struct ChangeCover<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(
        mut,
        seeds = [AMM_COVER_SEED, cover.pm_market.as_ref()],
        bump = cover.bump,
        has_one = yes_mint,
        has_one = no_mint,
    )]
    pub cover: Box<Account<'info, AmmCover>>,

    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + AmmPosition::INIT_SPACE,
        seeds = [AMM_POSITION_SEED, cover.key().as_ref(), owner.key().as_ref()],
        bump
    )]
    pub position: Box<Account<'info, AmmPosition>>,

    pub yes_mint: Box<Account<'info, Mint>>,
    pub no_mint: Box<Account<'info, Mint>>,

    #[account(
        init_if_needed,
        payer = owner,
        seeds = [AMM_ESCROW_YES_SEED, cover.key().as_ref()],
        bump,
        token::mint = yes_mint,
        token::authority = cover,
        token::token_program = token_program,
    )]
    pub escrow_yes: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = owner,
        seeds = [AMM_ESCROW_NO_SEED, cover.key().as_ref()],
        bump,
        token::mint = no_mint,
        token::authority = cover,
        token::token_program = token_program,
    )]
    pub escrow_no: Box<Account<'info, TokenAccount>>,

    #[account(mut, token::mint = yes_mint, token::authority = owner)]
    pub owner_yes: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = no_mint, token::authority = owner)]
    pub owner_no: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

fn require_open(cover: &AmmCover, yes: u64, no: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(yes > 0 || no > 0, CovenantError::ZeroQuantity);
    require!(
        cover.status == MarketStatus::Open,
        CovenantError::MarketNotOpen
    );
    require!(
        now < cover.participation_cutoff,
        CovenantError::ParticipationClosed
    );
    Ok(())
}

fn move_tokens<'info>(a: &ChangeCover<'info>, from_escrow: bool, yes: u64, no: u64) -> Result<()> {
    let pm_market = a.cover.pm_market;
    let seeds: &[&[u8]] = &[AMM_COVER_SEED, pm_market.as_ref(), &[a.cover.bump]];
    let legs = [
        (yes, &a.owner_yes, &a.escrow_yes, &a.yes_mint),
        (no, &a.owner_no, &a.escrow_no, &a.no_mint),
    ];
    for (amount, user, escrow, mint) in legs {
        if amount == 0 {
            continue;
        }
        let (from, to, authority) = if from_escrow {
            (
                escrow.to_account_info(),
                user.to_account_info(),
                a.cover.to_account_info(),
            )
        } else {
            (
                user.to_account_info(),
                escrow.to_account_info(),
                a.owner.to_account_info(),
            )
        };
        let accounts = TransferChecked {
            from,
            mint: mint.to_account_info(),
            to,
            authority,
        };
        let ctx = if from_escrow {
            CpiContext::new_with_signer(
                a.token_program.key(),
                accounts,
                std::slice::from_ref(&seeds),
            )
        } else {
            CpiContext::new(a.token_program.key(), accounts)
        };
        token::transfer_checked(ctx, amount, mint.decimals)?;
    }
    Ok(())
}

fn add(a: u64, b: u64) -> Result<u64> {
    a.checked_add(b)
        .ok_or(error!(CovenantError::ArithmeticOverflow))
}

pub fn handle_cover(ctx: Context<ChangeCover>, yes_amount: u64, no_amount: u64) -> Result<()> {
    require_open(&ctx.accounts.cover, yes_amount, no_amount)?;
    let new_total = add(
        ctx.accounts.cover.covered_total,
        add(yes_amount, no_amount)?,
    )?;
    require!(
        new_total <= ctx.accounts.cover.max_covered,
        CovenantError::CapacityExceeded
    );
    move_tokens(ctx.accounts, false, yes_amount, no_amount)?;

    let cover_key = ctx.accounts.cover.key();
    let owner = ctx.accounts.owner.key();
    let p = &mut ctx.accounts.position;
    if p.owner == Pubkey::default() {
        p.cover = cover_key;
        p.owner = owner;
        p.bump = ctx.bumps.position;
    }
    p.yes_covered = add(p.yes_covered, yes_amount)?;
    p.no_covered = add(p.no_covered, no_amount)?;
    ctx.accounts.cover.covered_total = new_total;

    emit!(AmmCoverChanged {
        cover: cover_key,
        owner,
        covering: true,
        yes_amount,
        no_amount,
        position_yes_covered: ctx.accounts.position.yes_covered,
        position_no_covered: ctx.accounts.position.no_covered,
        covered_total: new_total,
    });
    Ok(())
}

pub fn handle_uncover(ctx: Context<ChangeCover>, yes_amount: u64, no_amount: u64) -> Result<()> {
    require_open(&ctx.accounts.cover, yes_amount, no_amount)?;
    let p = &ctx.accounts.position;
    require!(
        p.owner == ctx.accounts.owner.key(),
        CovenantError::InsufficientCovered
    );
    let new_yes = p
        .yes_covered
        .checked_sub(yes_amount)
        .ok_or(error!(CovenantError::InsufficientCovered))?;
    let new_no = p
        .no_covered
        .checked_sub(no_amount)
        .ok_or(error!(CovenantError::InsufficientCovered))?;
    // yes + no <= covered_total by construction; checked anyway.
    let new_total = ctx
        .accounts
        .cover
        .covered_total
        .checked_sub(add(yes_amount, no_amount)?)
        .ok_or(error!(CovenantError::ReserveAccountingViolation))?;
    move_tokens(ctx.accounts, true, yes_amount, no_amount)?;

    let p = &mut ctx.accounts.position;
    p.yes_covered = new_yes;
    p.no_covered = new_no;
    ctx.accounts.cover.covered_total = new_total;

    emit!(AmmCoverChanged {
        cover: ctx.accounts.cover.key(),
        owner: ctx.accounts.owner.key(),
        covering: false,
        yes_amount,
        no_amount,
        position_yes_covered: new_yes,
        position_no_covered: new_no,
        covered_total: new_total,
    });
    Ok(())
}
