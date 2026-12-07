//! Integer-only settlement accounting. All products use u128 intermediates and checked
//! conversion back to u64; no floating point anywhere.

use anchor_lang::prelude::*;

use crate::{constants::UNITS_PER_SET, errors::CovenantError, state::Outcome};

fn to_u64(v: u128) -> Result<u64> {
    u64::try_from(v).map_err(|_| error!(CovenantError::ArithmeticOverflow))
}

fn mul(a: u64, b: u64) -> Result<u64> {
    to_u64((a as u128) * (b as u128))
}

/// R = 2 x N x B.
pub fn required_reserve(max_sets: u64, benefit_per_unit: u64) -> Result<u64> {
    to_u64((UNITS_PER_SET as u128) * (max_sets as u128) * (benefit_per_unit as u128))
}

/// Collateral owed for `quantity` complete sets.
pub fn collateral_for_sets(quantity: u64, cost_per_set: u64) -> Result<u64> {
    mul(quantity, cost_per_set)
}

/// Expired path: every outcome unit (YES or NO) refunds exactly C/2 (C is even).
pub fn expiry_refund(yes_units: u64, no_units: u64, cost_per_set: u64) -> Result<u64> {
    let units = (yes_units as u128) + (no_units as u128);
    to_u64(units * ((cost_per_set / 2) as u128))
}

/// Finalized path: each winning unit redeems the full set cost C.
pub fn finalized_payout(
    outcome: Outcome,
    yes_units: u64,
    no_units: u64,
    cost_per_set: u64,
) -> Result<u64> {
    match outcome {
        Outcome::Yes => mul(yes_units, cost_per_set),
        Outcome::No => mul(no_units, cost_per_set),
        Outcome::Undecided => err!(CovenantError::OutcomeNotSet),
    }
}

/// Eligible units and compensation = (YES + NO) x B.
pub fn benefit_amount(yes_units: u64, no_units: u64, benefit_per_unit: u64) -> Result<(u64, u64)> {
    let units = yes_units
        .checked_add(no_units)
        .ok_or(error!(CovenantError::ArithmeticOverflow))?;
    Ok((units, mul(units, benefit_per_unit)?))
}

/// Guarantee funds the creator may recover after expiry without touching any outstanding claim.
/// liability = 2 x issued x B; outstanding = liability - claimed;
/// remaining = funded - claimed - released; excess = remaining - outstanding.
/// Returns (excess, outstanding). Any underflow means accounting is inconsistent and fails closed.
pub fn excess_reserve(
    funded: u64,
    claimed: u64,
    released: u64,
    issued_sets: u64,
    benefit_per_unit: u64,
) -> Result<(u64, u64)> {
    let violation = || error!(CovenantError::ReserveAccountingViolation);
    let liability = required_reserve(issued_sets, benefit_per_unit)?;
    let outstanding = liability.checked_sub(claimed).ok_or_else(violation)?;
    let remaining = funded
        .checked_sub(claimed)
        .and_then(|v| v.checked_sub(released))
        .ok_or_else(violation)?;
    let excess = remaining.checked_sub(outstanding).ok_or_else(violation)?;
    Ok((excess, outstanding))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn excess_reserve_is_independent_of_claim_progress() {
        // R = 20 tokens, 22 sets issued at 0.1 => liability 4.4 tokens.
        let (r, b, n) = (20_000_000, 100_000, 22);
        assert_eq!(
            excess_reserve(r, 0, 0, n, b).unwrap(),
            (15_600_000, 4_400_000)
        );
        assert_eq!(
            excess_reserve(r, 2_000_000, 0, n, b).unwrap(),
            (15_600_000, 2_400_000)
        );
        assert_eq!(
            excess_reserve(r, 0, 15_600_000, n, b).unwrap(),
            (0, 4_400_000)
        );
        assert_eq!(
            excess_reserve(r, 4_400_000, 15_600_000, n, b).unwrap(),
            (0, 0)
        );
        assert_eq!(excess_reserve(r, 0, 0, 0, b).unwrap(), (r, 0));
        // Over-release or over-claim is an accounting violation, never a negative excess.
        assert!(excess_reserve(r, 0, 15_600_001, n, b).is_err());
        assert!(excess_reserve(r, 4_400_001, 0, n, b).is_err());
    }

    #[test]
    fn reserve_example_from_spec() {
        // 100 sets, 0.10 token per unit at 6 decimals => 20 tokens.
        assert_eq!(required_reserve(100, 100_000).unwrap(), 20_000_000);
    }

    #[test]
    fn reserve_overflow_rejected() {
        assert!(required_reserve(u64::MAX, 1).is_err());
        assert!(required_reserve(u64::MAX / 2, 1).is_ok());
    }

    #[test]
    fn expiry_refund_equals_set_cost_for_complete_sets() {
        assert_eq!(expiry_refund(7, 7, 1_000_000).unwrap(), 7_000_000);
    }

    #[test]
    fn finalized_payout_by_outcome() {
        assert_eq!(finalized_payout(Outcome::Yes, 3, 3, 10).unwrap(), 30);
        assert_eq!(finalized_payout(Outcome::No, 3, 5, 10).unwrap(), 50);
        assert!(finalized_payout(Outcome::Undecided, 3, 3, 10).is_err());
    }

    #[test]
    fn benefit_overflow_rejected() {
        assert_eq!(benefit_amount(10, 10, 100_000).unwrap(), (20, 2_000_000));
        assert!(benefit_amount(u64::MAX, 1, 1).is_err());
        assert!(benefit_amount(u64::MAX / 2, u64::MAX / 2, 2).is_err());
    }
}
