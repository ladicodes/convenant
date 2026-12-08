use anchor_lang::prelude::*;

/// Stable error codes: Anchor numbers these from 6000 in declaration order.
/// Append new variants at the end only; never reorder or remove.
#[error_code]
pub enum CovenantError {
    // 6000-6009: market parameter validation
    #[msg("Cost per complete set must be positive")]
    InvalidCostPerSet,
    #[msg("Cost per complete set must be even so each outcome unit refunds exactly half")]
    CostPerSetNotEven,
    #[msg("Maximum set capacity must be positive")]
    InvalidMaxSets,
    #[msg("Compensation per outcome unit must be positive")]
    InvalidBenefitPerUnit,
    #[msg("Threshold price must be positive")]
    InvalidThresholdPrice,
    #[msg("Threshold exponent out of supported range")]
    InvalidThresholdExpo,
    #[msg("Confidence bound must be between 1 and 10000 basis points")]
    InvalidConfidenceBound,
    #[msg("Participation cutoff must be in the future")]
    CutoffNotInFuture,
    #[msg(
        "Required ordering: cutoff <= observation start < observation end <= settlement deadline"
    )]
    InvalidTimeline,
    #[msg("Stated reserve does not equal the required reserve 2 x max_sets x benefit_per_unit")]
    IncorrectReserveAmount,

    // 6010-6013: funding and arithmetic
    #[msg("Creator token balance is insufficient to fund the guarantee reserve")]
    InsufficientCreatorFunds,
    #[msg("Guarantee vault balance does not match the required reserve after funding")]
    ReserveFundingMismatch,
    #[msg("Arithmetic overflow")]
    ArithmeticOverflow,
    #[msg("Participant token balance is insufficient")]
    InsufficientParticipantFunds,

    // 6014-6030: lifecycle
    #[msg("Quantity must be positive")]
    ZeroQuantity,
    #[msg("Market is not open")]
    MarketNotOpen,
    #[msg("Participation cutoff has passed")]
    ParticipationClosed,
    #[msg("Acquisition would exceed maximum market capacity")]
    CapacityExceeded,
    #[msg("Settlement deadline has not been reached")]
    DeadlineNotReached,
    #[msg("Market is already finalized")]
    MarketAlreadyFinalized,
    #[msg("Market is already expired")]
    MarketAlreadyExpired,
    #[msg("Guarantee is not active")]
    GuaranteeNotActive,
    #[msg("Market is not in a terminal state")]
    MarketNotTerminal,
    #[msg("Position collateral already redeemed")]
    AlreadyRedeemed,
    #[msg("Position has nothing to redeem")]
    NothingToRedeem,
    #[msg("Market is not expired")]
    MarketNotExpired,
    #[msg("Guarantee is not triggered")]
    GuaranteeNotTriggered,
    #[msg("Compensation already claimed")]
    BenefitAlreadyClaimed,
    #[msg("Position has no eligible units")]
    NoEligibleUnits,
    #[msg("Claim would exceed the funded reserve")]
    ReserveExhausted,
    #[msg("Finalized market has no recorded outcome")]
    OutcomeNotSet,

    // 6031-: Task 2 (oracle settlement, reserve release and recovery)
    #[msg("Collateral mint has an active freeze authority")]
    MintHasFreezeAuthority,
    #[msg("Settlement deadline has passed; market can only expire")]
    SettlementDeadlinePassed,
    #[msg("Price update is not fully verified")]
    PriceNotFullyVerified,
    #[msg("Price update feed does not match the committed feed")]
    OracleFeedMismatch,
    #[msg("Observation published before the observation window")]
    ObservationBeforeWindow,
    #[msg("Observation published after the observation window")]
    ObservationAfterWindow,
    #[msg("Observation is not the first update at or after observation start")]
    ObservationNotFirstInWindow,
    #[msg("Oracle price must be positive")]
    InvalidOraclePrice,
    #[msg("Oracle exponent out of supported range")]
    InvalidOracleExponent,
    #[msg("Oracle confidence interval exceeds the committed bound")]
    OracleConfidenceTooWide,
    #[msg("Market is not finalized")]
    MarketNotFinalized,
    #[msg("No excess reserve available to recover")]
    NoExcessReserve,
    #[msg("Guarantee accounting invariant violated")]
    ReserveAccountingViolation,
    #[msg("Oracle publish time is too far ahead of the cluster clock")]
    ObservationInFuture,
    #[msg("pm-AMM market name must be 1 to 64 bytes")]
    InvalidAmmName,
    #[msg("pm-AMM initial price must be 0 or between 100 and 9900 basis points")]
    InvalidAmmInitialPrice,
    #[msg("Participation cutoff must leave the pm-AMM its minimum trading duration")]
    AmmDurationTooShort,
    #[msg("Observation must start at least the oracle clock skew after the cutoff")]
    InvalidAmmTimeline,
    #[msg("Coverage cap must be a positive whole number of outcome tokens")]
    InvalidMaxCovered,
    #[msg("Account does not match the pm-AMM address derived for this market")]
    AmmAddressMismatch,
    #[msg("Uncover amount exceeds the covered balance")]
    InsufficientCovered,
    #[msg("Covered tokens already withdrawn")]
    TokensAlreadyWithdrawn,
    #[msg("pm-AMM market is already resolved")]
    AmmAlreadyResolved,
    #[msg("No creator fees to collect")]
    NothingToCollect,
}
