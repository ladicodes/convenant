use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{
    constants::*, errors::CovenantError, events::MarketCreated, state::*,
    utils::validation::validate_market_params,
};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug, PartialEq, Eq)]
pub struct CreateMarketParams {
    pub market_id: u64,
    pub oracle_feed_id: [u8; 32],
    pub threshold_price: i64,
    pub threshold_expo: i32,
    pub max_confidence_bps: u16,
    pub participation_cutoff: i64,
    pub observation_start: i64,
    pub observation_end: i64,
    pub settlement_deadline: i64,
    pub cost_per_set: u64,
    pub max_sets: u64,
    pub benefit_per_unit: u64,
    /// Creator's explicit acknowledgement of the reserve to be debited; must equal 2 x N x B.
    pub expected_reserve: u64,
}

#[derive(Accounts)]
#[instruction(params: CreateMarketParams)]
pub struct CreateMarket<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    /// Standard SPL Token mint only (Account<Mint> enforces the legacy token program owner).
    pub collateral_mint: Box<Account<'info, Mint>>,

    #[account(
        init,
        payer = creator,
        space = 8 + Market::INIT_SPACE,
        seeds = [MARKET_SEED, creator.key().as_ref(), &params.market_id.to_le_bytes()],
        bump
    )]
    pub market: Box<Account<'info, Market>>,

    #[account(
        init,
        payer = creator,
        space = 8 + Guarantee::INIT_SPACE,
        seeds = [GUARANTEE_SEED, market.key().as_ref()],
        bump
    )]
    pub guarantee: Box<Account<'info, Guarantee>>,

    #[account(
        init,
        payer = creator,
        seeds = [COLLATERAL_VAULT_SEED, market.key().as_ref()],
        bump,
        token::mint = collateral_mint,
        token::authority = market,
        token::token_program = token_program,
    )]
    pub collateral_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        init,
        payer = creator,
        seeds = [GUARANTEE_VAULT_SEED, market.key().as_ref()],
        bump,
        token::mint = collateral_mint,
        token::authority = guarantee,
        token::token_program = token_program,
    )]
    pub guarantee_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = collateral_mint,
        token::authority = creator,
    )]
    pub creator_token_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_market(ctx: Context<CreateMarket>, params: CreateMarketParams) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let reserve = validate_market_params(&params, now)?;
    // A freeze authority could freeze either vault and block claims (MVP policy: reject).
    require!(
        ctx.accounts.collateral_mint.freeze_authority.is_none(),
        CovenantError::MintHasFreezeAuthority
    );
    require!(
        ctx.accounts.creator_token_account.amount >= reserve,
        CovenantError::InsufficientCreatorFunds
    );

    let market_key = ctx.accounts.market.key();
    let guarantee_key = ctx.accounts.guarantee.key();

    let market = &mut ctx.accounts.market;
    market.set_inner(Market {
        creator: ctx.accounts.creator.key(),
        market_id: params.market_id,
        collateral_mint: ctx.accounts.collateral_mint.key(),
        collateral_vault: ctx.accounts.collateral_vault.key(),
        guarantee: guarantee_key,
        oracle_feed_id: params.oracle_feed_id,
        threshold_price: params.threshold_price,
        threshold_expo: params.threshold_expo,
        max_confidence_bps: params.max_confidence_bps,
        participation_cutoff: params.participation_cutoff,
        observation_start: params.observation_start,
        observation_end: params.observation_end,
        settlement_deadline: params.settlement_deadline,
        cost_per_set: params.cost_per_set,
        max_sets: params.max_sets,
        issued_sets: 0,
        collateral_redeemed: 0,
        status: MarketStatus::Open,
        outcome: Outcome::Undecided,
        settlement: SettlementEvidence::default(),
        created_at: now,
        expired_at: 0,
        bump: ctx.bumps.market,
        collateral_vault_bump: ctx.bumps.collateral_vault,
    });

    ctx.accounts.guarantee.set_inner(Guarantee {
        market: market_key,
        vault: ctx.accounts.guarantee_vault.key(),
        benefit_per_unit: params.benefit_per_unit,
        required_reserve: reserve,
        funded_reserve: reserve,
        total_claimed: 0,
        status: GuaranteeStatus::Active,
        triggered_at: 0,
        released_amount: 0,
        released_at: 0,
        bump: ctx.bumps.guarantee,
        vault_bump: ctx.bumps.guarantee_vault,
    });

    token::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.creator_token_account.to_account_info(),
                mint: ctx.accounts.collateral_mint.to_account_info(),
                to: ctx.accounts.guarantee_vault.to_account_info(),
                authority: ctx.accounts.creator.to_account_info(),
            },
        ),
        reserve,
        ctx.accounts.collateral_mint.decimals,
    )?;

    // Standard SPL Token has no transfer fees, but verify the vault holds exactly R anyway.
    ctx.accounts.guarantee_vault.reload()?;
    require!(
        ctx.accounts.guarantee_vault.amount == reserve,
        CovenantError::ReserveFundingMismatch
    );

    emit!(MarketCreated {
        market: market_key,
        creator: ctx.accounts.creator.key(),
        market_id: params.market_id,
        collateral_mint: ctx.accounts.collateral_mint.key(),
        cost_per_set: params.cost_per_set,
        max_sets: params.max_sets,
        benefit_per_unit: params.benefit_per_unit,
        reserve_funded: reserve,
        participation_cutoff: params.participation_cutoff,
        settlement_deadline: params.settlement_deadline,
    });
    Ok(())
}
