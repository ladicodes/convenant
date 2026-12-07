# Covenant: settlement-deadline guarantees for prediction markets

Covenant is a Solana (Anchor) program that makes a market creator's settlement promise enforceable. When a creator opens a market, they lock a **guarantee reserve** on-chain. If the market is settled from authenticated oracle data before the committed deadline, the reserve returns to the creator. If it is not, anyone can expire the market, and every participant claims compensation from the reserve in addition to a full refund of their collateral.

> Status: hackathon MVP, deployed on Solana **devnet**. It has not been audited and is not production-ready.

## How the guarantee works

1. **Create:** the creator commits immutable terms (Pyth feed, price threshold, participation cutoff, observation window and settlement deadline) and atomically funds the reserve **R = 2 × N × B** (N = maximum sets, B = compensation per outcome unit).
2. **Participate:** before the cutoff, participants buy complete sets (1 YES + 1 NO unit each) at cost C. Collateral goes to a program-owned vault.
3. **Promise kept:** before the deadline, anyone posts the **first authenticated Pyth update at or after `observation_start`** and calls `finalize`. Holders redeem winning units × C. Anyone can call `release_reserve`, which pays only the creator.
4. **Promise broken:** at or after the deadline, anyone calls `expire`. Each holder redeems (yes + no) × C/2 and claims (yes + no) × B from the reserve. The creator can recover only the part of the reserve that no holder can ever claim.

### State transitions

```mermaid
stateDiagram-v2
  [*] --> Open: create_market (reserve funded atomically)
  Open --> Locked: clock >= participation_cutoff (derived, not stored)
  Locked --> Finalized: finalize, first Pyth update in window, clock < deadline
  Open --> Finalized: finalize (window may open at cutoff)
  Locked --> Expired: expire, clock >= settlement_deadline
  Finalized --> [*]: redeem, release_reserve
  Expired --> [*]: redeem, claim_benefit, recover_excess_reserve
```

| Guarantee | Entered by | Then allowed |
|---|---|---|
| Active | `create_market` | nothing pays out |
| Released | `release_reserve` after Finalized | nothing (repeat release → `GuaranteeNotActive`) |
| Triggered | `expire` (same instruction as Market → Expired) | `claim_benefit` per holder, `recover_excess_reserve` by creator |

Every transition is one-way. Finalize and expire are mutually exclusive: finalize requires `clock < deadline`, and expire requires `clock ≥ deadline` with no prior finalization.

## Architecture

| Account | Seeds | Role |
|---|---|---|
| Market | `["market", creator, market_id u64 LE]` | terms, status (Open / Finalized / Expired), outcome, settlement evidence |
| Guarantee | `["guarantee", market]` | reserve accounting (funded / claimed / released), status (Active / Released / Triggered) |
| Position | `["position", market, owner]` | a participant's YES/NO units, redemption and claim flags |
| Collateral vault | `["collateral_vault", market]` | SPL token account, authority = Market PDA |
| Guarantee vault | `["guarantee_vault", market]` | SPL token account, authority = Guarantee PDA |

```mermaid
flowchart LR
  creator([Creator wallet]) -- create_market --> M[Market PDA]
  M --> G[Guarantee PDA]
  M -- authority --> CV[(Collateral vault)]
  G -- authority --> GV[(Guarantee vault)]
  P1([Participant]) -- acquire_sets: q x C --> CV
  P1 --- POS[Position PDA<br/>market + owner]
  POS -.-> M
  creator -- reserve R = 2NB --> GV
  PU[[Pyth PriceUpdateV2<br/>receiver-owned]] -. finalize .-> M
  CV -- redeem --> P1
  GV -- claim_benefit (expired) --> P1
  GV -- release_reserve / recover_excess_reserve --> creator
```

The two vaults hold the same mint but have separate PDA authorities, so collateral and reserve can never be moved by the same signer seeds. There is no admin key. Every state transition is one-way and governed by the cluster clock.

Instructions: `create_market`, `acquire_sets`, `finalize`, `release_reserve`, `expire`, `redeem`, `claim_benefit` and `recover_excess_reserve`. All arithmetic is checked integer math. Code: `programs/covenant/src/`.

## Devnet deployment

| | |
|---|---|
| Program ID | [`HnXMqxFnn5NLACF7RWckLhw84kiAnrQ1ZHVdHoMGhdL6`](https://explorer.solana.com/address/HnXMqxFnn5NLACF7RWckLhw84kiAnrQ1ZHVdHoMGhdL6?cluster=devnet) |
| Cluster | devnet (`https://api.devnet.solana.com`) |
| Test token mint | `DizfqNmqAjzCBkREh3WAwmUAc9JUAYntQJGZo5gQHCyX` (6 decimals, no freeze authority) |
| Oracle | Pyth Core receiver `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` |
| Binary | SBPF v3, sha256 `94d1bc9755a282d394b047a376c2a4bf8b4a8d0a8e4d6d995eaba0501c183109` (matches the on-chain dump) |
| Upgrade authority | `EmxaQmLrYPdsmLzh1cCJ92muz6DCr5LeZ48ZWqsFU51X` (upgradeable, not revoked) |

### Verified on-chain lifecycles

| Flow | Result | Key transactions |
|---|---|---|
| **Promise kept**: genuine Hermes update posted by a third party, outcome NO | reserve of 20 returned to the creator, participant redeemed 10; 18/18 checks true | [finalize](https://explorer.solana.com/tx/fSg6CZcDL9XL2Cbsz3fRTCu1SM72DuDX8FdcSjvemievqywvCfgYrAtai6yff38eYSnnDp6bxjmjqxEpJuEM9Wb?cluster=devnet) · [release](https://explorer.solana.com/tx/2kivQkgp4QSGQgkkTLmc5gVtNiMCr1EHEj97vAL2nE6yTdaBGyroTXwpeyVpiCwCcL5qDMULhxJru9PdPN8S2zjg?cluster=devnet) · [redeem](https://explorer.solana.com/tx/3MR3ntYouMLcpU5MsjR1YpoRRSJVEoHWjSD67YKEhLJ491gndfoJZr79AGmfUHXEuWNb9FFQqSfuGMYzKGamFoQC?cluster=devnet) · [redirect attack (rejected)](https://explorer.solana.com/tx/2ccSNPXynsERhkGMy17ThVXAKxYUr21LAUWEPzK1Fx7TdrgCrcJvEWxBDFeQheqMjAPBTuQFzHBL4ViWDLXrdCKr?cluster=devnet) · [later-update attack (rejected)](https://explorer.solana.com/tx/49vFbYfjKLNeB1wpjkuZRqWv1ymrtqbF29p6GtxM4NmiCh6njUWQYy9htSc5UM48diSmVqRFKhLGPfrkdzkARkCC?cluster=devnet) |
| **Promise broken**: deadline missed | participant got refund 10 + compensation 2, creator recovered 18; 12/12 checks true | [expire](https://explorer.solana.com/tx/2KnyrBv9YzbsGBvdc2fcUcSdj5j9T2rzkE77ZDoqMASuYEubgXihUEQrka4hRhc4ah4vvFHodXDAgT1TF3ucWAJo?cluster=devnet) · [recover](https://explorer.solana.com/tx/5KDQdKED2m6HVRjqfNkw4skQaZcs8ku6pFm88ZsW5Tjhg7CwUGDajrKZvQnooiLKYpa61fXgWWMfmA2KXLwugCac?cluster=devnet) · [redeem](https://explorer.solana.com/tx/LJkxANAeDrG3AUHpPNwp9w2qUCPSLz6HHptvc1JugRUjyi6ETYCmYipNrrvtYWQfYARYtX92iBAftgbua8TeVzj?cluster=devnet) · [claim](https://explorer.solana.com/tx/5weZLgxo58pbxuSXQVbaDcia7mLbjDwJrGiDupdK4R5bdCmivBVd9uetkqrRcCNQrABUDR5cxLnmXSvojKMseTii?cluster=devnet) · [unauthorized recovery (rejected)](https://explorer.solana.com/tx/5fqjESeNy1KNRxxc4vmmwES2j1tc4Qp2H8UZqNYZvASMbYvCGcniZcjTi5W5BxHjnwWm9f31bA4P4HFWAX4zVE2b?cluster=devnet) |

Every step, including the rejected attack transactions, is listed in [docs/INTEGRATION.md](docs/INTEGRATION.md#8-confirmed-devnet-transactions). The raw evidence is in `docs/devnet-timely-evidence.json` and `docs/devnet-expiry-evidence.json`.

## Local setup

Prerequisites: Rust 1.89.0 (pinned in `rust-toolchain.toml`), Solana CLI 3.1.x (provides `cargo build-sbf`), Anchor CLI 1.2.0, Node.js 24 (≥ 20.12 for the CLI; the LiteSVM suite crashed on Node 22 in CI), pnpm 9.

```bash
pnpm install
pnpm build          # anchor build --arch v3 (deploy binary) + sync IDL into sdk/idl
pnpm test           # builds an SBPF v0 test binary of the same source, runs the LiteSVM suite
cargo test --manifest-path programs/covenant/Cargo.toml --lib     # Rust unit tests
cargo clippy --manifest-path programs/covenant/Cargo.toml --all-targets -- -D warnings
pnpm lint && pnpm typecheck
```

Devnet operations use a local wallet (`~/.config/solana/id.json` or `WALLET`). For oracle settlement, copy `.env.example` to `.env` and set `PYTH_API_KEY`. `.env` is git-ignored.

```bash
pnpm cli help                       # operator CLI: setup-mint, create-market, acquire, finalize, expire, redeem, claim, release, recover, status
pnpm verify:timely --mint=<mint>    # promise-kept lifecycle on devnet (needs PYTH_API_KEY)
pnpm verify:expiry --mint=<mint>    # promise-broken lifecycle on devnet
SOLANA_BIN=<agave-4.x>/bin/solana ./scripts/deploy-devnet.sh   # preflight; --execute deploys or upgrades
```

Something failing? See [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

Deployment, upgrades, buffer recovery and authority revocation: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). `pnpm verify:deployed` checks that the on-chain program equals your local build.

## SDK

`sdk/` is a dependency-light TypeScript SDK for frontends (`@anchor-lang/core` 1.2.0, `@solana/web3.js` 1.98.4, `@solana/spl-token` 0.4.14):

- `sdk/idl/`: the generated Anchor IDL and TypeScript types
- `sdk/index.ts`: PDA derivation, accounting helpers, `marketPhase`, `checkObservation`, `parsePriceUpdateV2`
- `sdk/builders.ts`: one transaction-instruction builder per instruction, plus `decodeCovenantError`

The full frontend guide covers install, wallet signing, market discovery, demo tokens and error handling: [docs/INTEGRATION.md](docs/INTEGRATION.md).

## Security model

- **Authenticated oracle data:** `finalize` accepts only a Pyth receiver-owned `PriceUpdateV2` with full Wormhole verification, the committed feed and a bounded confidence interval.
- **First observation only:** the accepted update must satisfy `prev_publish_time < observation_start ≤ publish_time ≤ observation_end`. Only one update meets that, so a finalizer cannot pick a later, more favourable price.
- **Clock-skew bound:** `publish_time` may lead the cluster clock by at most 30 s (`ObservationInFuture`). Since publish_time ≤ observation_end ≤ deadline, a valid settlement interval always exists.
- **Full funding at creation:** the reserve covers every unit at full capacity, and claims can never exceed the funded reserve.
- **Fixed payout destinations:** releases and recoveries pay only a token account owned by `market.creator`. Redemptions and claims pay only the signer's own account. Vaults are pinned by PDA seeds and stored addresses.
- **No double spending:** duplicate redemption, claim, finalization, release and recovery are rejected. Only accounted amounts move, so tokens sent straight to a vault are never treated as reserve.
- **Mint policy:** standard SPL Token only. Mints with a freeze authority are rejected, because a frozen vault would block claims.

Oracle verification rationale (uniqueness argument, clock-skew bound, retrieval workflow): [docs/ORACLE.md](docs/ORACLE.md). The full threat model (trust assumptions, 14 threats with their tests or devnet evidence, and the financial invariants) is in [docs/SECURITY.md](docs/SECURITY.md).

Local coverage: 41 LiteSVM integration tests and 12 Rust unit tests, including boundary cases. Manual mutation checks confirmed that removing a critical guard makes tests fail.

## Known limitations

- **Complete-set positions:** positions are non-transferable complete sets (equal YES and NO), not directional trading. The MVP demonstrates the settlement guarantee, not price discovery. There is no AMM or order book.
- **Upgradeable program:** the upgrade authority can change program logic, so users must trust the authority until it is revoked.
- **Pyth API key required:** historical Pyth data comes from Hermes, which requires an API key.
- **CLI-based oracle posting:** settlement is posted by an operator using the CLI. Frontends never handle the key. `finalize` is permissionless, so anyone with Hermes access can settle.
- **Different SBPF version in tests:** devnet only accepts SBPF v3, while LiteSVM 0.8 can load only v0–v2. Local tests therefore run an SBPF v0 build of the identical source, and the exact deployed v3 bytes are exercised only by the devnet runs. Deploying needs an Agave 4.x CLI, because solana-cli 3.1.x cannot parse v3 binaries.
- Settlement depends on a first-in-window Pyth update existing. If none can be posted before the deadline, the market expires and compensation is paid.
- Tokens sent directly to a vault are not recoverable. Unclaimed collateral and compensation remain claimable indefinitely, with no sweep.
