//! Settlement-condition evaluation for an authenticated Pyth observation. Pure and integer-only.

use anchor_lang::prelude::*;

use crate::{constants::*, errors::CovenantError, state::Outcome};

/// Fields taken from a receiver-owned, fully verified `PriceUpdateV2`.
#[derive(Clone, Copy, Debug)]
pub struct Observation {
    pub feed_id: [u8; 32],
    pub price: i64,
    pub conf: u64,
    pub exponent: i32,
    pub publish_time: i64,
    pub prev_publish_time: i64,
    pub fully_verified: bool,
}

/// Committed market terms relevant to settlement.
#[derive(Clone, Copy, Debug)]
pub struct SettlementTerms {
    pub feed_id: [u8; 32],
    pub threshold_price: i64,
    pub threshold_expo: i32,
    pub max_confidence_bps: u16,
    pub observation_start: i64,
    pub observation_end: i64,
}

fn scale(v: i64, from_expo: i32, to_expo: i32) -> Result<i128> {
    // to_expo <= from_expo, both within [MIN_THRESHOLD_EXPO, MAX_THRESHOLD_EXPO], so k <= 18.
    let k = u32::try_from(from_expo - to_expo)
        .map_err(|_| error!(CovenantError::ArithmeticOverflow))?;
    10i128
        .checked_pow(k)
        .and_then(|m| (v as i128).checked_mul(m))
        .ok_or(error!(CovenantError::ArithmeticOverflow))
}

/// Accepts only the unique Pyth update with prev_publish_time < observation_start <= publish_time,
/// published inside the window and no more than MAX_ORACLE_CLOCK_SKEW_SECS ahead of `now` (cluster
/// clock), and returns YES iff price x 10^expo >= threshold x 10^threshold_expo.
pub fn evaluate_observation(t: &SettlementTerms, o: &Observation, now: i64) -> Result<Outcome> {
    require!(o.fully_verified, CovenantError::PriceNotFullyVerified);
    require!(o.feed_id == t.feed_id, CovenantError::OracleFeedMismatch);
    require!(
        o.publish_time >= t.observation_start,
        CovenantError::ObservationBeforeWindow
    );
    require!(
        o.publish_time <= t.observation_end,
        CovenantError::ObservationAfterWindow
    );
    require!(
        o.publish_time <= now.saturating_add(MAX_ORACLE_CLOCK_SKEW_SECS),
        CovenantError::ObservationInFuture
    );
    require!(
        o.prev_publish_time < t.observation_start,
        CovenantError::ObservationNotFirstInWindow
    );
    require!(o.price > 0, CovenantError::InvalidOraclePrice);
    require!(
        (MIN_THRESHOLD_EXPO..=MAX_THRESHOLD_EXPO).contains(&o.exponent),
        CovenantError::InvalidOracleExponent
    );
    require!(
        (o.conf as u128) * 10_000 <= (t.max_confidence_bps as u128) * (o.price as u128),
        CovenantError::OracleConfidenceTooWide
    );

    let e = o.exponent.min(t.threshold_expo);
    let observed = scale(o.price, o.exponent, e)?;
    let threshold = scale(t.threshold_price, t.threshold_expo, e)?;
    Ok(if observed >= threshold {
        Outcome::Yes
    } else {
        Outcome::No
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn terms() -> SettlementTerms {
        SettlementTerms {
            feed_id: [1; 32],
            threshold_price: 200,
            threshold_expo: 0,
            max_confidence_bps: 100,
            observation_start: 1_000,
            observation_end: 1_100,
        }
    }

    fn obs(price: i64, expo: i32) -> Observation {
        Observation {
            feed_id: [1; 32],
            price,
            conf: 0,
            exponent: expo,
            publish_time: 1_000,
            prev_publish_time: 999,
            fully_verified: true,
        }
    }

    /// Evaluates with the cluster clock past the window (no skew involvement).
    fn ev(t: &SettlementTerms, o: &Observation) -> Result<Outcome> {
        evaluate_observation(t, o, 2_000)
    }

    fn code(r: Result<Outcome>) -> u32 {
        match r.unwrap_err() {
            Error::AnchorError(e) => e.error_code_number,
            e => panic!("unexpected {e:?}"),
        }
    }

    fn c(e: CovenantError) -> u32 {
        6000 + e as u32
    }

    #[test]
    fn threshold_comparison_with_exponent_alignment() {
        let t = terms();
        assert_eq!(ev(&t, &obs(200_00000000, -8)).unwrap(), Outcome::Yes);
        assert_eq!(ev(&t, &obs(199_99999999, -8)).unwrap(), Outcome::No);
        let mut t2 = t;
        t2.threshold_price = 2_000_000_000_000_000_000; // 2.0 x 10^18 at expo -18 == 2.0
        t2.threshold_expo = -18;
        assert_eq!(ev(&t2, &obs(2, 0)).unwrap(), Outcome::Yes);
        assert_eq!(ev(&t2, &obs(1, 0)).unwrap(), Outcome::No);
        assert_eq!(ev(&t2, &obs(i64::MAX, 0)).unwrap(), Outcome::Yes);
    }

    #[test]
    fn window_and_uniqueness_boundaries() {
        let t = terms();
        let mut o = obs(300, 0);
        o.prev_publish_time = 999;
        o.publish_time = 1_000; // exactly at start
        assert!(ev(&t, &o).is_ok());
        o.publish_time = 1_100; // exactly at end, still first update
        assert!(ev(&t, &o).is_ok());
        o.publish_time = 1_101;
        assert_eq!(code(ev(&t, &o)), c(CovenantError::ObservationAfterWindow));
        o.publish_time = 999;
        o.prev_publish_time = 998;
        assert_eq!(code(ev(&t, &o)), c(CovenantError::ObservationBeforeWindow));
        o.publish_time = 1_005;
        o.prev_publish_time = 1_000; // a later in-window update: not the first
        assert_eq!(
            code(ev(&t, &o)),
            c(CovenantError::ObservationNotFirstInWindow)
        );
        o.prev_publish_time = 1_005; // failed-aggregation message (prev == publish)
        assert_eq!(
            code(ev(&t, &o)),
            c(CovenantError::ObservationNotFirstInWindow)
        );
    }

    #[test]
    fn future_publish_time_bounded_by_clock_skew() {
        let t = terms();
        let o = obs(300, 0); // publish_time 1_000
        let skew = MAX_ORACLE_CLOCK_SKEW_SECS;
        assert!(evaluate_observation(&t, &o, 1_000 - skew).is_ok());
        assert_eq!(
            code(evaluate_observation(&t, &o, 1_000 - skew - 1)),
            c(CovenantError::ObservationInFuture)
        );
        assert_eq!(
            code(evaluate_observation(&t, &o, i64::MIN)),
            c(CovenantError::ObservationInFuture)
        );
        assert!(evaluate_observation(&t, &o, i64::MAX).is_ok());
    }

    #[test]
    fn rejects_unverified_feed_price_expo_conf() {
        let t = terms();
        let mut o = obs(300, 0);
        o.fully_verified = false;
        assert_eq!(code(ev(&t, &o)), c(CovenantError::PriceNotFullyVerified));
        let mut o = obs(300, 0);
        o.feed_id = [2; 32];
        assert_eq!(code(ev(&t, &o)), c(CovenantError::OracleFeedMismatch));
        assert_eq!(
            code(ev(&t, &obs(0, 0))),
            c(CovenantError::InvalidOraclePrice)
        );
        assert_eq!(
            code(ev(&t, &obs(300, 1))),
            c(CovenantError::InvalidOracleExponent)
        );
        assert_eq!(
            code(ev(&t, &obs(300, -19))),
            c(CovenantError::InvalidOracleExponent)
        );
        let mut o = obs(10_000, 0);
        o.conf = 100; // exactly 1% == 100 bps
        assert!(ev(&t, &o).is_ok());
        o.conf = 101;
        assert_eq!(code(ev(&t, &o)), c(CovenantError::OracleConfidenceTooWide));
    }
}
