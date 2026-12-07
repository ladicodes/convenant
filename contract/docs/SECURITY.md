# Threat model and financial invariants

Scope: the `covenant` program at `HnXMqxFnn5NLACF7RWckLhw84kiAnrQ1ZHVdHoMGhdL6` (devnet). This is an unaudited hackathon MVP. This document records what the design defends against and where each defence is tested.

## Trust assumptions

| Party | Trusted for | Not trusted for |
|---|---|---|
| Pyth / Wormhole guardians | signing correct price messages and `prev_publish_time` semantics | nothing else |
| Upgrade authority (`EmxaQm…FU51X`) | not replacing program logic. **The program is upgradeable**, so this is a real trust assumption until the authority is revoked | — |
| Creator | nothing after `create_market` | withdrawing collateral, or any reserve that holders can still claim |
| Finalizer / any caller | nothing | choosing the price, outcome or payout destination |
| Cluster clock | ordering cutoff, deadline and expiry (±30 s tolerance for oracle timestamps) | — |

## Threats and mitigations

| # | Adversary → attack | Mitigation | Evidence |
|---|---|---|---|
| T1 | Finalizer picks a favourable later price in the window | Only the unique update with `prev_publish_time < observation_start ≤ publish_time` is accepted (6037) | `competing observations` test. Devnet: genuine later update rejected (`devnet-timely-evidence.json`) |
| T2 | Forged or partially verified price account | `Account<PriceUpdateV2>` checks owner = Pyth receiver plus discriminator. `verification_level == Full` (6033) | `rejects unverified, wrong feed, wrong owner…` test |
| T3 | Price from the wrong feed | `feed_id == market.oracle_feed_id` (6034) | same test |
| T4 | Future-dated update settles before the window opens on-chain | `publish_time ≤ clock + 30 s` (6044) | `future publish_time` test (boundary ±1 s), Rust unit test |
| T5 | Settlement after the deadline (late settlement dodging compensation) | `finalize` requires `clock < deadline` (6032) | `deadline boundary` test |
| T6 | Creator withdraws the reserve or collateral | Vault authorities are PDAs. The only creator paths are `release_reserve` (after Finalized) and `recover_excess_reserve` (excess only) | `creator cannot withdraw…` test. Devnet: direct transfer rejected |
| T7 | Anyone redirects a reserve release | `creator_token_account` must be owned by `market.creator` (2015) | Devnet: redirected release rejected |
| T8 | Creator recovers reserve that holders are owed | excess = funded − released − 2·issued·B. `issued_sets` is frozen once the market is terminal | `recovery after partial claims…` test, `excessReserve` SDK tests |
| T9 | Double redeem, claim, finalize, release or recover | Position flags, status machine, `NoExcessReserve` | duplicate-action tests. Devnet: 6 duplicate attempts rejected |
| T10 | Claim using another market's guarantee or a substituted vault | `has_one` plus PDA seeds on every vault and guarantee | `substituted vaults, wrong mint, cross-market guarantee` tests |
| T11 | Payout to someone else's token account | redeem and claim require `token::authority = signer` | `foreign destination` tests |
| T12 | Frozen vault blocks claims | Mints with a freeze authority are rejected at creation (6031). Token-2022 is rejected | `collateral mint policy` test |
| T13 | Unsolicited vault deposits distort accounting | Only accounted amounts move. Extra tokens are ignored | `moves only accounted funds` test |
| T14 | Overflow or rounding | checked u64/u128 math, even C, exact reserve equality at creation | Rust unit tests, overflow tests |

Out of scope: liveness of Hermes access (if nobody can post, the market expires and compensation is paid), RPC censorship, upgrade-authority compromise, and Pyth producing a wrong but signed price.

## Financial invariants

Notation: C cost per set, N max sets, B benefit per unit, I issued sets.

1. **Full funding:** guarantee funded = R = 2·N·B at creation, atomically. `expected_reserve` must equal R.
2. **Collateral vault** = I·C − collateral_redeemed, at every step.
3. **Guarantee vault** ≥ funded − total_claimed − released_amount. Equality holds unless someone made an unsolicited deposit.
4. **Claims never exceed funding:** total_claimed + released_amount ≤ funded_reserve, enforced in `claim_benefit`.
5. **Outstanding liability stays funded after recovery:** remaining − (2·I·B − claimed) = excess ≥ 0. Recovery moves exactly the excess, so every unclaimed holder is still covered.
6. **Conservation:** across creator, holders and both vaults, token totals are unchanged by every instruction. Asserted after every step in the LiteSVM suite and checked on devnet for both lifecycles.
7. **Exclusive terminal states:** a market ends either Finalized with the guarantee Released, or Expired with it Triggered. Never both.

Invariants 2, 3 and 6 are asserted throughout the LiteSVM suite by `assertInvariants` in `tests/world.ts`. Invariant 4 is enforced on-chain in `claim_benefit`. Invariant 6 is also checked end to end in both `docs/devnet-*-evidence.json` files.
