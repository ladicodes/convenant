# Oracle verification

Covenant settles a market from the authenticated Pyth price that was current when the observation window opened. This document explains why `finalize` accepts exactly one price and what that guarantee relies on. The rule list itself is in [INTEGRATION.md §10](INTEGRATION.md#10-protocol-reference), and the code is in `programs/covenant/src/utils/oracle.rs`.

## Authentication

`finalize` takes `price_update: Account<PriceUpdateV2>`. Anchor rejects the account unless its owner is the **Pyth Core receiver** (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`) and its discriminator matches. The receiver only writes these accounts after verifying a Wormhole guardian-signed Merkle root and the leaf proof of the `PriceFeedMessage`. Covenant additionally requires `verification_level == Full`, which rejects partially verified posts with fewer guardian signatures. `price`, `conf`, `expo`, `publish_time` and `prev_publish_time` all come from the signed message.

## Uniqueness: the first observation

pythnet-sdk defines `prev_publish_time` so that, for any instant *t*, exactly one update satisfies `prev_publish_time < t ≤ publish_time`. Covenant applies this with *t* = `observation_start`:

```
prev_publish_time < observation_start ≤ publish_time ≤ observation_end
```

Every later update in the window has `prev_publish_time ≥ observation_start`, so it is rejected with `ObservationNotFirstInWindow` (6037). The finalizer is permissionless, but cannot choose the outcome. This was demonstrated on devnet: a genuine, fully verified update published 10 s after the window opened was rejected, and the first update was accepted (see `devnet-timely-evidence.json`).

This relies on Pyth honouring those semantics. pythnet-sdk notes two edge cases:

- Such an update may not exist for a given instant (a feed outage). If none is published by `observation_end`, finalization fails closed, the market expires, and holders are compensated.
- Failed-aggregation messages can have `prev_publish_time == publish_time`. The strict `<` always rejects them.

**Window length does not affect price age.** Because only the first update at or after `observation_start` is accepted, a longer window only tolerates feed gaps. It cannot let anyone use a later price. The observed devnet cadence was one update per second (`prev_publish_time = publish_time − 1` in every sample).

## Clock-skew bound (6044)

`publish_time` must satisfy `publish_time ≤ clock + 30 s`, where `clock` is the Solana Clock sysvar at finalize.

- **Why some tolerance is needed:** in measurements on 2026-12-07, the newest Hermes `publish_time` ran about 2 s ahead of local wall time, while devnet's block time was within about 1 s of it. A strict `publish_time ≤ clock` would reject genuine fresh updates whenever finalize is submitted within seconds of the window opening.
- **Why the bound is safe for liveness:** `publish_time ≤ observation_end ≤ settlement_deadline`, so finalization is always possible somewhere in `[publish_time − 30 s, settlement_deadline)` on the cluster clock. Cluster-clock lag delays settlement but never prevents it, because the deadline is measured on the same clock.
- **What it prevents:** a future-dated signed update (for example from a publisher clock fault) cannot settle a market more than 30 s before the window opens on-chain.

Boundaries tested: exactly 30 s ahead is accepted, 31 s is rejected, and the extremes `i64::MIN` and `i64::MAX` behave correctly (Rust unit test, LiteSVM test, SDK parity test).

## Retrieving the update

Sponsored Pyth push accounts on devnet are rewritten every 10–25 s, so they rarely hold the exact first update after an arbitrary instant. The finalizer therefore:

1. calls Hermes `GET /v2/updates/price/{observation_start}` (`HermesClient.getPriceUpdatesAtTimestamp`), which returns the first update at or after that timestamp, as verified on devnet;
2. pre-checks it with the SDK's `checkObservation(terms, update, clusterTime)` (same rules and order as on-chain);
3. posts it with `PythTransactionBuilder.addPostPriceUpdates` (full verification), keeping the account open as public evidence (`closeUpdateAccounts: false`);
4. calls `finalize` in the consumer transaction with an explicit compute budget (`FINALIZE_COMPUTE_UNITS`), because the builder's tight budget otherwise starves the consumer instruction.

Hermes has required an API key since Pyth's August 2026 Core upgrade (base URL `https://pyth.dourolabs.app/hermes`, Bearer token). The key is only needed by whoever posts, never by a frontend.

## Confidence and price checks

- `price > 0` (6038)
- `expo ∈ [−18, 0]` (6039)
- `conf × 10000 ≤ max_confidence_bps × price` (6040), using a u128 product so it cannot overflow

The outcome is YES iff `price·10^expo ≥ threshold·10^threshold_expo`, compared after aligning both sides to the smaller exponent in i128, with no floating point.

## Known limitations

- Only Pyth Core receiver accounts are accepted. Updates posted through the newer "Pyth Core Compatible" receiver are not.
- Settlement requires someone with Hermes access to post before the deadline. Otherwise the market expires (the guarantee pays out).
- The guarantee assumes Pyth publishes correct prices and honest `prev_publish_time` values.
