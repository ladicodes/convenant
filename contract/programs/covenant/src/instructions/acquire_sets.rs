use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{
    constants::*, errors::CovenantError, events::SetsAcquired, state::*,
    utils::math::collateral_for_sets,
};

#[derive(Accounts)]
pub struct AcquireSets<'info> {
    #[account(mut)]
    pub participant: Signer<'info>,

    #[account(
        mut,
        seeds = [MARKET_SEED, market.creator.as_ref(), &market.market_id.to_le_bytes()],
        bump = market.bump,
        has_one = collateral_mint,
        has_one = collateral_vault,
    )]
    pub market: Box<Account<'info, Market>>,

    /// Created on first acquisition; never closed, so it cannot be re-initialized.
    #[account(
        init_if_needed,
        payer = participant,
        space = 8 + Position::INIT_SPACE,
        seeds = [POSITION_SEED, market.key().as_ref(), participant.key().as_ref()],
        bump
    )]
    pub position: Box<Account<'info, Position>>,

    pub collateral_mint: Box<Account<'info, Mint>>,

    #[account(mut)]
    pub collateral_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = collateral_mint,
        token::authority = participant,
    )]
    pub participant_token_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_acquire_sets(ctx: Context<AcquireSets>, quantity: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let market = &ctx.accounts.market;

    require!(quantity > 0, CovenantError::ZeroQuantity);
    require!(
        market.status == MarketStatus::Open,
        CovenantError::MarketNotOpen
    );
    require!(
        now < market.participation_cutoff,
        CovenantError::ParticipationClosed
    );

    let new_issued = market
        .issued_sets
        .checked_add(quantity)
        .ok_or(error!(CovenantError::ArithmeticOverflow))?;
    require!(
        new_issued <= market.max_sets,
        CovenantError::CapacityExceeded
    );

    let cost = collateral_for_sets(quantity, market.cost_per_set)?;
    require!(
        ctx.accounts.participant_token_account.amount >= cost,
        CovenantError::InsufficientParticipantFunds
    );

    let position = &ctx.accounts.position;
    let new_yes = position
        .yes_units
        .checked_add(quantity)
        .ok_or(error!(CovenantError::ArithmeticOverflow))?;
    let new_no = position
        .no_units
        .checked_add(quantity)
        .ok_or(error!(CovenantError::ArithmeticOverflow))?;
    let new_deposit = position
        .collateral_deposited
        .checked_add(cost)
        .ok_or(error!(CovenantError::ArithmeticOverflow))?;

    token::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.participant_token_account.to_account_info(),
                mint: ctx.accounts.collateral_mint.to_account_info(),
                to: ctx.accounts.collateral_vault.to_account_info(),
                authority: ctx.accounts.participant.to_account_info(),
            },
        ),
        cost,
        ctx.accounts.collateral_mint.decimals,
    )?;

    let market_key = ctx.accounts.market.key();
    let owner = ctx.accounts.participant.key();
    let position = &mut ctx.accounts.position;
    if position.owner == Pubkey::default() {
        position.market = market_key;
        position.owner = owner;
        position.bump = ctx.bumps.position;
    }
    position.yes_units = new_yes;
    position.no_units = new_no;
    position.collateral_deposited = new_deposit;

    ctx.accounts.market.issued_sets = new_issued;

    emit!(SetsAcquired {
        market: market_key,
        owner,
        quantity,
        collateral_paid: cost,
        position_yes_units: new_yes,
        position_no_units: new_no,
        market_issued_sets: new_issued,
    });
    Ok(())
}
