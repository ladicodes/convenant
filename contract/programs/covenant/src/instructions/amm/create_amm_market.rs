use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{
    constants::*,
    errors::CovenantError,
    events::AmmMarketCreated,
    state::*,
    utils::pm_amm::{
        amm_required_reserve, cpi_initialize_market, initialize_market_data, pm_addresses,
        InitializeMarketAccounts,
    },
};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug, PartialEq, Eq)]
pub struct CreateAmmMarketParams {
    /// pm-AMM market id (global in the pm-AMM program; pick a random u64).
    pub amm_market_id: u64,
    pub name: String,
    /// pm-AMM seed price for YES: 0 (50/50) or 100..=9900 bps.
    pub initial_price_bps: u16,
    pub oracle_feed_id: [u8; 32],
    pub threshold_price: i64,
    pub threshold_expo: i32,
    pub max_confidence_bps: u16,
    /// Also the pm-AMM end_ts: trading and covering both stop here.
    pub participation_cutoff: i64,
    pub observation_start: i64,
    pub observation_end: i64,
    pub settlement_deadline: i64,
    pub benefit_per_token: u64,
    pub max_covered: u64,
    /// Creator's acknowledgement of the reserve to be debited; must equal the computed reserve.
    pub expected_reserve: u64,
    /// Lamports moved to the authority PDA, which pays rent for the pm-AMM and Metaplex accounts.
    pub authority_funding: u64,
}

#[derive(Accounts)]
pub struct CreateAmmMarket<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    pub collateral_mint: Box<Account<'info, Mint>>,

    #[account(
        init,
        payer = creator,
        space = 8 + AmmCover::INIT_SPACE,
        seeds = [AMM_COVER_SEED, pm_market.key().as_ref()],
        bump
    )]
    pub cover: Box<Account<'info, AmmCover>>,

    /// CHECK: System-owned PDA with no data; becomes the pm-AMM market authority. Seeds checked.
    #[account(mut, seeds = [AMM_AUTHORITY_SEED, pm_market.key().as_ref()], bump)]
    pub amm_authority: UncheckedAccount<'info>,

    #[account(
        init,
        payer = creator,
        seeds = [AMM_RESERVE_SEED, cover.key().as_ref()],
        bump,
        token::mint = collateral_mint,
        token::authority = cover,
        token::token_program = token_program,
    )]
    pub reserve_vault: Box<Account<'info, TokenAccount>>,

    /// Receives the creator half of pm-AMM swap fees (pm-AMM pays fees to the market authority).
    #[account(
        init,
        payer = creator,
        seeds = [AMM_FEES_SEED, cover.key().as_ref()],
        bump,
        token::mint = collateral_mint,
        token::authority = amm_authority,
        token::token_program = token_program,
    )]
    pub fee_vault: Box<Account<'info, TokenAccount>>,

    #[account(mut, token::mint = collateral_mint, token::authority = creator)]
    pub creator_token_account: Box<Account<'info, TokenAccount>>,

    /// CHECK: pm-AMM market PDA, created by the pm-AMM CPI; address checked against the market id.
    #[account(mut)]
    pub pm_market: UncheckedAccount<'info>,
    /// CHECK: created by pm-AMM; address checked.
    #[account(mut)]
    pub yes_mint: UncheckedAccount<'info>,
    /// CHECK: created by pm-AMM; address checked.
    #[account(mut)]
    pub no_mint: UncheckedAccount<'info>,
    /// CHECK: created by pm-AMM; address checked.
    #[account(mut)]
    pub pm_vault: UncheckedAccount<'info>,
    /// CHECK: created by Metaplex via pm-AMM; address checked.
    #[account(mut)]
    pub yes_metadata: UncheckedAccount<'info>,
    /// CHECK: created by Metaplex via pm-AMM; address checked.
    #[account(mut)]
    pub no_metadata: UncheckedAccount<'info>,

    /// CHECK: Metaplex Token Metadata program.
    #[account(address = TOKEN_METADATA_PROGRAM_ID)]
    pub token_metadata_program: UncheckedAccount<'info>,
    /// CHECK: Predict pm-AMM program.
    #[account(address = PM_AMM_PROGRAM_ID, executable)]
    pub pm_amm_program: UncheckedAccount<'info>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

fn validate(p: &CreateAmmMarketParams, now: i64, decimals: u8) -> Result<u64> {
    require!(
        !p.name.is_empty() && p.name.len() <= PM_MAX_NAME_LEN,
        CovenantError::InvalidAmmName
    );
    require!(
        p.initial_price_bps == 0 || (100..=9900).contains(&p.initial_price_bps),
        CovenantError::InvalidAmmInitialPrice
    );
    require!(
        p.benefit_per_token > 0,
        CovenantError::InvalidBenefitPerUnit
    );
    require!(p.threshold_price > 0, CovenantError::InvalidThresholdPrice);
    require!(
        (MIN_THRESHOLD_EXPO..=MAX_THRESHOLD_EXPO).contains(&p.threshold_expo),
        CovenantError::InvalidThresholdExpo
    );
    require!(
        p.max_confidence_bps > 0 && p.max_confidence_bps <= MAX_CONFIDENCE_BPS,
        CovenantError::InvalidConfidenceBound
    );
    require!(
        p.participation_cutoff >= now.saturating_add(PM_MIN_DURATION_SECS),
        CovenantError::AmmDurationTooShort
    );
    // finalize accepts publish_time <= now + skew, and pm-AMM resolves only once now >= end_ts (= cutoff).
    require!(
        p.observation_start
            >= p.participation_cutoff
                .saturating_add(MAX_ORACLE_CLOCK_SKEW_SECS),
        CovenantError::InvalidAmmTimeline
    );
    require!(
        p.observation_start < p.observation_end && p.observation_end <= p.settlement_deadline,
        CovenantError::InvalidTimeline
    );
    let reserve = amm_required_reserve(p.max_covered, p.benefit_per_token, decimals)?;
    require!(
        p.expected_reserve == reserve,
        CovenantError::IncorrectReserveAmount
    );
    Ok(reserve)
}

pub fn handle_create_amm_market(
    ctx: Context<CreateAmmMarket>,
    params: CreateAmmMarketParams,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let decimals = ctx.accounts.collateral_mint.decimals;
    let reserve = validate(&params, now, decimals)?;
    require!(
        ctx.accounts.collateral_mint.freeze_authority.is_none(),
        CovenantError::MintHasFreezeAuthority
    );
    require!(
        ctx.accounts.creator_token_account.amount >= reserve,
        CovenantError::InsufficientCreatorFunds
    );

    let pm = pm_addresses(params.amm_market_id);
    let a = &ctx.accounts;
    require!(
        a.pm_market.key() == pm.market
            && a.yes_mint.key() == pm.yes_mint
            && a.no_mint.key() == pm.no_mint
            && a.pm_vault.key() == pm.vault
            && a.yes_metadata.key() == pm.yes_metadata
            && a.no_metadata.key() == pm.no_metadata,
        CovenantError::AmmAddressMismatch
    );

    // Fund the authority PDA so it can pay rent for the pm-AMM and metadata accounts it creates.
    if params.authority_funding > 0 {
        system_program::transfer(
            CpiContext::new(
                a.system_program.key(),
                system_program::Transfer {
                    from: a.creator.to_account_info(),
                    to: a.amm_authority.to_account_info(),
                },
            ),
            params.authority_funding,
        )?;
    }

    let pm_market_key = a.pm_market.key();
    let authority_bump = ctx.bumps.amm_authority;
    let authority_seeds: &[&[u8]] = &[
        AMM_AUTHORITY_SEED,
        pm_market_key.as_ref(),
        &[authority_bump],
    ];
    cpi_initialize_market(
        InitializeMarketAccounts {
            authority: &a.amm_authority.to_account_info(),
            market: &a.pm_market.to_account_info(),
            collateral_mint: &a.collateral_mint.to_account_info(),
            yes_mint: &a.yes_mint.to_account_info(),
            no_mint: &a.no_mint.to_account_info(),
            vault: &a.pm_vault.to_account_info(),
            yes_metadata: &a.yes_metadata.to_account_info(),
            no_metadata: &a.no_metadata.to_account_info(),
            token_metadata_program: &a.token_metadata_program.to_account_info(),
            system_program: &a.system_program.to_account_info(),
            token_program: &a.token_program.to_account_info(),
            rent: &a.rent.to_account_info(),
            pm_amm_program: &a.pm_amm_program.to_account_info(),
        },
        initialize_market_data(
            params.amm_market_id,
            params.participation_cutoff,
            &params.name,
            params.initial_price_bps,
        ),
        authority_seeds,
    )?;

    let cover_key = ctx.accounts.cover.key();
    ctx.accounts.cover.set_inner(AmmCover {
        creator: ctx.accounts.creator.key(),
        pm_market: pm_market_key,
        amm_market_id: params.amm_market_id,
        collateral_mint: ctx.accounts.collateral_mint.key(),
        yes_mint: pm.yes_mint,
        no_mint: pm.no_mint,
        decimals,
        oracle_feed_id: params.oracle_feed_id,
        threshold_price: params.threshold_price,
        threshold_expo: params.threshold_expo,
        max_confidence_bps: params.max_confidence_bps,
        participation_cutoff: params.participation_cutoff,
        observation_start: params.observation_start,
        observation_end: params.observation_end,
        settlement_deadline: params.settlement_deadline,
        benefit_per_token: params.benefit_per_token,
        max_covered: params.max_covered,
        covered_total: 0,
        reserve_vault: ctx.accounts.reserve_vault.key(),
        required_reserve: reserve,
        funded_reserve: reserve,
        total_claimed: 0,
        released_amount: 0,
        guarantee_status: GuaranteeStatus::Active,
        status: MarketStatus::Open,
        outcome: Outcome::Undecided,
        amm_resolved: false,
        settlement: SettlementEvidence::default(),
        created_at: now,
        expired_at: 0,
        bump: ctx.bumps.cover,
        authority_bump,
        reserve_vault_bump: ctx.bumps.reserve_vault,
        fee_vault_bump: ctx.bumps.fee_vault,
    });

    token::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.creator_token_account.to_account_info(),
                mint: ctx.accounts.collateral_mint.to_account_info(),
                to: ctx.accounts.reserve_vault.to_account_info(),
                authority: ctx.accounts.creator.to_account_info(),
            },
        ),
        reserve,
        decimals,
    )?;
    ctx.accounts.reserve_vault.reload()?;
    require!(
        ctx.accounts.reserve_vault.amount == reserve,
        CovenantError::ReserveFundingMismatch
    );

    emit!(AmmMarketCreated {
        cover: cover_key,
        pm_market: pm_market_key,
        creator: ctx.accounts.creator.key(),
        amm_market_id: params.amm_market_id,
        collateral_mint: ctx.accounts.collateral_mint.key(),
        benefit_per_token: params.benefit_per_token,
        max_covered: params.max_covered,
        reserve_funded: reserve,
        participation_cutoff: params.participation_cutoff,
        settlement_deadline: params.settlement_deadline,
    });
    Ok(())
}
