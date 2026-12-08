//! Cross-program calls into the Predict pm-AMM, plus the coverage arithmetic.
//!
//! The pm-AMM is called with hand-built instructions (Anchor discriminator + Borsh args) so Covenant
//! does not link the pm-AMM crate. Discriminators and account order match the pm-AMM IDL
//! (`initialize_market`, `resolve_market`); the LiteSVM suite runs them against the devnet binary.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::{AccountMeta, Instruction},
    program::invoke_signed,
};

use crate::{constants::*, errors::CovenantError, state::Outcome};

const IX_INITIALIZE_MARKET: [u8; 8] = [35, 35, 189, 193, 155, 48, 170, 203];
const IX_RESOLVE_MARKET: [u8; 8] = [155, 23, 80, 173, 46, 74, 23, 239];

/// pm-AMM addresses derived from its market id.
pub struct PmAddresses {
    pub market: Pubkey,
    pub yes_mint: Pubkey,
    pub no_mint: Pubkey,
    pub vault: Pubkey,
    pub yes_metadata: Pubkey,
    pub no_metadata: Pubkey,
}

pub fn pm_addresses(amm_market_id: u64) -> PmAddresses {
    let pid = PM_AMM_PROGRAM_ID;
    let (market, _) =
        Pubkey::find_program_address(&[PM_MARKET_SEED, &amm_market_id.to_le_bytes()], &pid);
    let (yes_mint, _) = Pubkey::find_program_address(&[PM_YES_MINT_SEED, market.as_ref()], &pid);
    let (no_mint, _) = Pubkey::find_program_address(&[PM_NO_MINT_SEED, market.as_ref()], &pid);
    let (vault, _) = Pubkey::find_program_address(&[PM_VAULT_SEED, market.as_ref()], &pid);
    let meta = |mint: &Pubkey| {
        Pubkey::find_program_address(
            &[
                b"metadata",
                TOKEN_METADATA_PROGRAM_ID.as_ref(),
                mint.as_ref(),
            ],
            &TOKEN_METADATA_PROGRAM_ID,
        )
        .0
    };
    PmAddresses {
        yes_metadata: meta(&yes_mint),
        no_metadata: meta(&no_mint),
        market,
        yes_mint,
        no_mint,
        vault,
    }
}

/// Borsh args of `initialize_market(market_id: u64, end_ts: i64, name: String, initial_price_bps: u16)`.
pub fn initialize_market_data(market_id: u64, end_ts: i64, name: &str, bps: u16) -> Vec<u8> {
    let mut d = Vec::with_capacity(8 + 8 + 8 + 4 + name.len() + 2);
    d.extend_from_slice(&IX_INITIALIZE_MARKET);
    d.extend_from_slice(&market_id.to_le_bytes());
    d.extend_from_slice(&end_ts.to_le_bytes());
    d.extend_from_slice(&(name.len() as u32).to_le_bytes());
    d.extend_from_slice(name.as_bytes());
    d.extend_from_slice(&bps.to_le_bytes());
    d
}

/// Borsh args of `resolve_market(winning_side: Side)` where Side = { Yes, No }.
pub fn resolve_market_data(outcome: Outcome) -> Result<Vec<u8>> {
    let side = match outcome {
        Outcome::Yes => 0u8,
        Outcome::No => 1u8,
        Outcome::Undecided => return err!(CovenantError::OutcomeNotSet),
    };
    let mut d = IX_RESOLVE_MARKET.to_vec();
    d.push(side);
    Ok(d)
}

/// Account infos for `initialize_market`, in IDL order.
pub struct InitializeMarketAccounts<'a, 'info> {
    pub authority: &'a AccountInfo<'info>,
    pub market: &'a AccountInfo<'info>,
    pub collateral_mint: &'a AccountInfo<'info>,
    pub yes_mint: &'a AccountInfo<'info>,
    pub no_mint: &'a AccountInfo<'info>,
    pub vault: &'a AccountInfo<'info>,
    pub yes_metadata: &'a AccountInfo<'info>,
    pub no_metadata: &'a AccountInfo<'info>,
    pub token_metadata_program: &'a AccountInfo<'info>,
    pub system_program: &'a AccountInfo<'info>,
    pub token_program: &'a AccountInfo<'info>,
    pub rent: &'a AccountInfo<'info>,
    pub pm_amm_program: &'a AccountInfo<'info>,
}

pub fn cpi_initialize_market(
    a: InitializeMarketAccounts,
    data: Vec<u8>,
    authority_seeds: &[&[u8]],
) -> Result<()> {
    let ix = Instruction {
        program_id: PM_AMM_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(a.authority.key(), true),
            AccountMeta::new(a.market.key(), false),
            AccountMeta::new_readonly(a.collateral_mint.key(), false),
            AccountMeta::new(a.yes_mint.key(), false),
            AccountMeta::new(a.no_mint.key(), false),
            AccountMeta::new(a.vault.key(), false),
            AccountMeta::new(a.yes_metadata.key(), false),
            AccountMeta::new(a.no_metadata.key(), false),
            AccountMeta::new_readonly(a.token_metadata_program.key(), false),
            AccountMeta::new_readonly(a.system_program.key(), false),
            AccountMeta::new_readonly(a.token_program.key(), false),
            AccountMeta::new_readonly(a.rent.key(), false),
        ],
        data,
    };
    invoke_signed(
        &ix,
        &[
            a.authority.clone(),
            a.market.clone(),
            a.collateral_mint.clone(),
            a.yes_mint.clone(),
            a.no_mint.clone(),
            a.vault.clone(),
            a.yes_metadata.clone(),
            a.no_metadata.clone(),
            a.token_metadata_program.clone(),
            a.system_program.clone(),
            a.token_program.clone(),
            a.rent.clone(),
            a.pm_amm_program.clone(),
        ],
        &[authority_seeds],
    )?;
    Ok(())
}

pub fn cpi_resolve_market<'info>(
    pm_amm_program: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    market: &AccountInfo<'info>,
    outcome: Outcome,
    authority_seeds: &[&[u8]],
) -> Result<()> {
    let ix = Instruction {
        program_id: PM_AMM_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new_readonly(authority.key(), true),
            AccountMeta::new(market.key(), false),
        ],
        data: resolve_market_data(outcome)?,
    };
    invoke_signed(
        &ix,
        &[authority.clone(), market.clone(), pm_amm_program.clone()],
        &[authority_seeds],
    )?;
    Ok(())
}

// ---- Coverage arithmetic (integer only) ----

fn one_token(decimals: u8) -> Result<u128> {
    10u128
        .checked_pow(decimals as u32)
        .ok_or(error!(CovenantError::ArithmeticOverflow))
}

/// Reserve = (max_covered / 10^d) x benefit_per_token. max_covered must be a positive whole-token multiple,
/// which makes the reserve exact and at least the sum of every position's floored benefit.
pub fn amm_required_reserve(max_covered: u64, benefit_per_token: u64, decimals: u8) -> Result<u64> {
    let one = one_token(decimals)?;
    require!(
        max_covered > 0 && (max_covered as u128) % one == 0,
        CovenantError::InvalidMaxCovered
    );
    let r = (max_covered as u128 / one) * benefit_per_token as u128;
    u64::try_from(r).map_err(|_| error!(CovenantError::ArithmeticOverflow))
}

/// floor(tokens x benefit_per_token / 10^d). Summing per-position floors never exceeds the floor of the total.
pub fn amm_benefit(tokens: u64, benefit_per_token: u64, decimals: u8) -> Result<u64> {
    let v = (tokens as u128) * (benefit_per_token as u128) / one_token(decimals)?;
    u64::try_from(v).map_err(|_| error!(CovenantError::ArithmeticOverflow))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reserve_is_exact_for_whole_tokens() {
        assert_eq!(
            amm_required_reserve(10_000_000, 50_000, 6).unwrap(),
            500_000
        );
        assert!(amm_required_reserve(10_000_001, 50_000, 6).is_err());
        assert!(amm_required_reserve(0, 50_000, 6).is_err());
    }

    #[test]
    fn position_floors_never_exceed_reserve() {
        let (b, d) = (333_333u64, 6u8);
        let parts = [1u64, 999_999, 2_500_001, 6_499_999];
        let total: u64 = parts.iter().sum();
        assert_eq!(total, 10_000_000);
        let paid: u64 = parts.iter().map(|p| amm_benefit(*p, b, d).unwrap()).sum();
        assert!(paid <= amm_required_reserve(total, b, d).unwrap());
    }

    #[test]
    fn instruction_data_layout() {
        let d = initialize_market_data(7, 1_000, "BTC", 5000);
        assert_eq!(&d[..8], &IX_INITIALIZE_MARKET);
        assert_eq!(d.len(), 8 + 8 + 8 + 4 + 3 + 2);
        assert_eq!(&d[24..28], &3u32.to_le_bytes());
        assert_eq!(resolve_market_data(Outcome::No).unwrap()[8], 1);
        assert!(resolve_market_data(Outcome::Undecided).is_err());
    }
}
