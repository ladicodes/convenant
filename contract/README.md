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

### pm-AMM markets

`create_amm_market` CPIs the Predict pm-AMM (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) `initialize_market` with Covenant's `amm_authority` PDA as the market authority, so only Covenant can resolve it, and locks the creator's reserve in the same transaction. Traders swap on the pm-AMM curve directly. `cover` / `uncover` escrow YES or NO tokens before trading closes (the pm-AMM `end_ts`). `finalize_amm` reads an authenticated Pyth price and CPIs `resolve_market`. Past the deadline, `expire_amm` opens `claim_amm_benefit` (a fixed amount per covered token from the reserve), and `resolve_amm_late` can still resolve the pm-AMM so winnings unlock. `withdraw_covered`, `release_amm_reserve` and `collect_amm_fees` (the creator's half of the 2% swap fee, held in a Covenant fee vault) close the loop. Code: `programs/covenant/src/instructions/amm/`, SDK: `sdk/amm.ts`, tests: `tests/amm.test.ts` (runs against the real pm-AMM binary in `tests/fixtures/programs/`).

## Devnet deployment

| | |
|---|---|
| Program ID | [`3tQzbodFN3k4MsdrB2QB51YVsyQeDiD8FZiNCnCpPDhv`](https://explorer.solana.com/address/3tQzbodFN3k4MsdrB2QB51YVsyQeDiD8FZiNCnCpPDhv?cluster=devnet) |
| Cluster | devnet (`https://api.devnet.solana.com`) |
| pm-AMM | Predict `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| Collateral | cUSD `BawPbCF2jXJ2qWJB7WzhafFgtiGQEcARAJcHpVA8FW7b` (6 decimals, no freeze authority; minted by the site faucet) |
| Oracle | Pyth Core receiver `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` |
| Binary | SBPF v3, sha256 `c13393b49d70966a7a1cc1c2797114d21024603e09da7596335ee9858d21d885` |
| Upgrade authority | `9MgBxuW5htGtMkjep14R5DNBMULGePTC5ccxiML9Bucv` (upgradeable, not revoked) |

The earlier complete-set-only deployment `HnXMqxFnn5NLACF7RWckLhw84kiAnrQ1ZHVdHoMGhdL6` is retired.

### Verified on-chain lifecycles

| Flow | Result | Key transactions |
|---|---|---|
| **pm-AMM, settled on time**: Pyth update posted, `finalize_amm` resolves the pm-AMM | winnings paid 1 per token, reserve returned to creator | [create (CPI)](https://explorer.solana.com/tx/482J9ZB88q2iFgrzPcExSNDsyQzHGLoJaCUUY8UpuSVhV7knQ6pDJNLREG9HfdwEvJGPLSf8JkNRCedVx9ZDgSEv?cluster=devnet) · [swap](https://explorer.solana.com/tx/pUuh2YTG9JkevYwjvPc8PiPADgjycEiEY8rsE5yQiTFzGkmNzRSBX8jMNSuNwx2tEcXey9qoMK6LXm4MUSzEbB2?cluster=devnet) · [cover](https://explorer.solana.com/tx/mREMMGcYg9WQYgd1vUGKaJyzfonxuCaZTnMHNnSdMRCc7h4q7DjW4Upqic7MGAvuCsB2LHyZtDrJNCZS1qdKPBV?cluster=devnet) · [finalize_amm](https://explorer.solana.com/tx/4RYfsJ4zagwN5sKu4P6r9Cbki6QtC9U1LUvJaQNQzxBLg8M1FccQP5PxQRwye6Ng1hymE9pmqKjHKDoUqNQq4aQH?cluster=devnet) · [winnings](https://explorer.solana.com/tx/2ew5kV9PKkLtttV6G1uwzweU5oF6SSrdrJeBknd34uUV39ndVRtTpKGviooHVdBTRfC4QqAXmXccz4RXDpw7EHps?cluster=devnet) · [release](https://explorer.solana.com/tx/53HEfmVHV43MZN3j3NtgjMQdKkh2brZY1Grx6aUuCAxwrA8TVe5W5j7MjkhRq12YSXrSPJ4xmTop5F4ExADTck8E?cluster=devnet) |
| **pm-AMM, deadline missed** | covered holders paid exactly, excess released, creator fees collected; attacks rejected | [create (CPI)](https://explorer.solana.com/tx/2SLva58NjbcsVUctNgcBjcSLpUfuh6keeJ7sMy9etArc11jdzoDk3KZEPWK35wnyRPef2Dnbc9aaMGCtdMuUTMJX?cluster=devnet) · [swap](https://explorer.solana.com/tx/2iRQ3Snvuf8yK5JyCb1zKADCqViPGNSBMz1Ek2XaPSXZNveptvZfB8rpxWMFKXdrcR1mZRCczvNpHckuwSrxepiG?cluster=devnet) · [cover after cutoff (rejected)](https://explorer.solana.com/tx/2wSxj5gLGCrfUJZFfomzbv97cKABwTgqZuzi4yW4nf5e3Gsqhsi7vEM8d7DnKMPuwbamX7mhn7fKcrZzxLBgJhpe?cluster=devnet) · [expire](https://explorer.solana.com/tx/46Gb7a5M3ExMhtrDC5ATheFsgxHqsgNoZEHbuMgUX9KGX6M55r6pxdQmTkdq5h4rQskXEYnSs7nec9VvcK3G62c2?cluster=devnet) · [benefit](https://explorer.solana.com/tx/2ZWoRYbGudkbC4CodfvdtJhPmGGogvrULQXbFFVe9D3didEXzLbQieguRJ5KazFCFTQaWqJ9g7bEiXr96jyXmehB?cluster=devnet) · [double claim (rejected)](https://explorer.solana.com/tx/4M7sJBT9Hoz28g2ptjXAY7H8PGZt9P9cfKXSWB98nmLHpkv2toSgzKLeAUa319NcnZMhhR3EMJngP4H3G41b4UiT?cluster=devnet) · [release excess](https://explorer.solana.com/tx/3snWiM7dw3jyzrm648dj1YwLYbsaWTMdFoZN6UizNYTgcmVdr9uUGj9gyBpQQa7QsGgBnVar7cZKehghim55pUMb?cluster=devnet) · [creator fees](https://explorer.solana.com/tx/VYeAuoQF31LVaTNPbZJwYU85T7yfhntLXFcUyJKZNXyaS1vKs1aZKkZzQr68DanqvWZoAx2udM3ytp9H5FZXxXB?cluster=devnet) |
| **Promise kept**: genuine Hermes update posted by a third party, outcome NO | reserve of 20 returned to the creator, participant redeemed 10; 18/18 checks true | [finalize](https://explorer.solana.com/tx/3GfWYNraEo5xcpd6CRWTqUKkZ6NQ2Q314Qi5jqPKoeoHYziFAcwiu46XotTFN29oVA79rx84xaCWpLrACjYf6Wo7?cluster=devnet) · [release](https://explorer.solana.com/tx/4mdza3utcDccoGkVzDcDuzHkq454mHikXq3uDKMPu9jqkPpFqMU5kKzymGA256e5j7L6yPCg5PeoumbFhh5JxHCX?cluster=devnet) · [redeem](https://explorer.solana.com/tx/22i4R6Vp2pxRvwjmTsNyofcnkiFkpwLt4rfc6QwFza74Q1tNJarHM73348rCbJNQNoDYGJz3aprFi3vcMGAMf2L9?cluster=devnet) · [redirect attack (rejected)](https://explorer.solana.com/tx/298sVvLUnNT4TR3HxPc7Ue5S5uJmU5juipc2kXNT2h6ksymhvVxzCKRxWE2iXDEgFYcwmZHREHZLMueuaB5nNRmN?cluster=devnet) · [later-update attack (rejected)](https://explorer.solana.com/tx/2byUdm1AbK3rDo2abcuVmCSz3csufXToba6swXzySoyQpLjL9MTGXisH6ULtue8cw34wx3gZEXT3ZhoEgsggGNkg?cluster=devnet) |
| **Promise broken**: deadline missed | participant got refund 10 + compensation 2, creator recovered 18; 12/12 checks true | [expire](https://explorer.solana.com/tx/4YsAsqF96oFi2AmyX9DmQshjMm6J8mr9UgPaUKwqKQjssS8PW2WBFNYSGKRZjEnuY1NtvKSHFhuoFH1aYrX2GjYj?cluster=devnet) · [recover](https://explorer.solana.com/tx/4UU1qM48SzCnue2q8WPQrUk3yCAoWd2N7AqvsD2dV8cd8ELdSGVqM3jRunEp3mEnYCj1SVxDqLqo9hP1vcXWX6yi?cluster=devnet) · [redeem](https://explorer.solana.com/tx/2dmPgdKy9mqKKsZsSEd1uRGugL6VVFbzUJx9EndmkQogfmcJaWczKYVoX3mB1Zh4n5fFuuvto8eYtnratERPfJ3e?cluster=devnet) · [claim](https://explorer.solana.com/tx/2r1eLtSc2SKT5NdJjRbwVQ5AkPW8ffkfdVMnvoCeF5Pho3SF5EeHfv59bVwiNnvkxm4WgmwCHPGDvVY9aHea2Y4a?cluster=devnet) · [unauthorized recovery (rejected)](https://explorer.solana.com/tx/43taHhCdwSuJ4WdMvBxCNA89TTRxFtbNStcwsnevoHoXzuLuNjBGprmuagDsbvC1BwyFwqSrrN77pcv5Qn4QgRRK?cluster=devnet) |

Every step, including the rejected attack transactions, is listed in [docs/INTEGRATION.md](docs/INTEGRATION.md#8-confirmed-devnet-transactions). The raw evidence is in `docs/devnet-amm-evidence.json`, `docs/devnet-timely-evidence.json` and `docs/devnet-expiry-evidence.json`.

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
pnpm verify:amm                     # both pm-AMM lifecycles on devnet (faucet key in .secrets/; Pyth path needs PYTH_API_KEY)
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
