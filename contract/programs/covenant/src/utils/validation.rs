use anchor_lang::prelude::*;

use crate::{
    constants::*,
    errors::CovenantError,
    instructions::create_market::CreateMarketParams,
    utils::math::{collateral_for_sets, required_reserve},
};

/// Validates immutable market terms and returns the required guarantee reserve.
pub fn validate_market_params(p: &CreateMarketParams, now: i64) -> Result<u64> {
    require!(p.cost_per_set > 0, CovenantError::InvalidCostPerSet);
    require!(p.cost_per_set % 2 == 0, CovenantError::CostPerSetNotEven);
    require!(p.max_sets > 0, CovenantError::InvalidMaxSets);
    require!(p.benefit_per_unit > 0, CovenantError::InvalidBenefitPerUnit);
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
        p.participation_cutoff > now,
        CovenantError::CutoffNotInFuture
    );
    require!(
        p.participation_cutoff <= p.observation_start
            && p.observation_start < p.observation_end
            && p.observation_end <= p.settlement_deadline,
        CovenantError::InvalidTimeline
    );

    // Full capacity must be representable in the collateral vault.
    collateral_for_sets(p.max_sets, p.cost_per_set)?;
    let reserve = required_reserve(p.max_sets, p.benefit_per_unit)?;
    require!(
        p.expected_reserve == reserve,
        CovenantError::IncorrectReserveAmount
    );
    Ok(reserve)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params() -> CreateMarketParams {
        CreateMarketParams {
            market_id: 1,
            oracle_feed_id: [7; 32],
            threshold_price: 200,
            threshold_expo: 0,
            max_confidence_bps: 100,
            participation_cutoff: 100,
            observation_start: 100,
            observation_end: 200,
            settlement_deadline: 300,
            cost_per_set: 1_000_000,
            max_sets: 100,
            benefit_per_unit: 100_000,
            expected_reserve: 20_000_000,
        }
    }

    fn code(r: Result<u64>) -> u32 {
        match r.unwrap_err() {
            Error::AnchorError(e) => e.error_code_number,
            e => panic!("unexpected {e:?}"),
        }
    }

    fn c(e: CovenantError) -> u32 {
        6000 + e as u32
    }

    #[test]
    fn accepts_valid() {
        assert_eq!(validate_market_params(&params(), 0).unwrap(), 20_000_000);
    }

    #[test]
    fn rejects_bad_terms() {
        let mut p = params();
        p.cost_per_set = 3;
        assert_eq!(
            code(validate_market_params(&p, 0)),
            c(CovenantError::CostPerSetNotEven)
        );
        let mut p = params();
        p.observation_end = p.observation_start;
        assert_eq!(
            code(validate_market_params(&p, 0)),
            c(CovenantError::InvalidTimeline)
        );
        let mut p = params();
        p.settlement_deadline = p.observation_end - 1;
        assert_eq!(
            code(validate_market_params(&p, 0)),
            c(CovenantError::InvalidTimeline)
        );
        assert_eq!(
            code(validate_market_params(&params(), 100)),
            c(CovenantError::CutoffNotInFuture)
        );
        let mut p = params();
        p.expected_reserve -= 1;
        assert_eq!(
            code(validate_market_params(&p, 0)),
            c(CovenantError::IncorrectReserveAmount)
        );
        let mut p = params();
        p.max_sets = u64::MAX;
        assert_eq!(
            code(validate_market_params(&p, 0)),
            c(CovenantError::ArithmeticOverflow)
        );
    }
}
