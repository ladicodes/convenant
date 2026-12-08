# Covenant

[![contract](https://github.com/ladicodes/convenant/actions/workflows/contract.yml/badge.svg)](https://github.com/ladicodes/convenant/actions/workflows/contract.yml)

Settlement-deadline guarantees for Solana prediction markets, built on the [Predict pm-AMM](https://predict-pm-amm.dev). Markets trade on the pm-AMM curve. Pyth sets the result automatically, and a creator-funded on-chain reserve pays every covered YES/NO holder if the result is late.

| Directory | Contents |
|---|---|
| [`contract/`](contract/) | Anchor program, TypeScript SDK and IDL, tests, devnet scripts. Start with [contract/README.md](contract/README.md) |
| [`frontend/`](frontend/) | Web app |

## How it works with the pm-AMM

1. **Create.** The creator commits to a Pyth price condition, a settlement deadline and a benefit per token. `create_amm_market` creates a real pm-AMM market by CPI and locks the creator's reserve in the same transaction. The pm-AMM market's resolution authority is a Covenant PDA, so the creator can't pick the winner.
2. **Trade.** Traders buy and sell YES/NO with pm-AMM `swap`. Pricing and liquidity come entirely from the pm-AMM curve. The pm-AMM pays the market authority's half of the swap fee into a Covenant fee vault, and `collect_amm_fees` forwards it to the creator.
3. **Cover.** Before the participation cutoff, which is also the pm-AMM market's end time, holders lock YES/NO tokens in a Covenant escrow with `cover`. Covered tokens are eligible for the deadline benefit. `uncover` releases them so they can be sold.
4. **Settle on time.** Anyone can call `finalize_amm` with the first fully verified Pyth update in the observation window. Covenant checks it and resolves the pm-AMM market through its PDA. Holders `withdraw_covered`, claim winnings from the pm-AMM, and the reserve returns to the creator with `release_amm_reserve`.
5. **Late.** After the deadline, anyone can call `expire_amm`. Each covered holder gets `benefit_per_token` for every covered token with `claim_amm_benefit`. Only the reserve no covered position can claim is released. `resolve_amm_late` still resolves the pm-AMM from the same Pyth rule, so winnings stay claimable.

### Why the pm-AMM

- **Built for outcome tokens.** It prices YES as a Gaussian score, so liquidity sits where prediction prices move. Constant-product curves waste depth near 0 and 1, and LMSR needs an up-front subsidy.
- **Built for deadlines.** Dynamic liquidity, `L_eff = L0·√(T−t)`, keeps LP losses constant over time instead of spiking near expiry. Every Covenant market has a hard trading end.
- **Composable.** Markets, mints and authority are PDAs, which is what lets Covenant create markets and hold their resolution authority on-chain.

The original complete-set markets (`create_market`, `acquire_sets`, …) are unchanged and still supported.

## Status

| Piece | State |
|---|---|
| pm-AMM instructions in the program | Done. Rust unit tests and clippy pass |
| End-to-end tests against the real pm-AMM binary (LiteSVM, dumped from devnet) | 5/5 pass: create by CPI, foreign resolve rejected, on-time lifecycle, late lifecycle, coverage cap |
| Devnet deployment | Live: [`3tQzbodFN3k4MsdrB2QB51YVsyQeDiD8FZiNCnCpPDhv`](https://explorer.solana.com/address/3tQzbodFN3k4MsdrB2QB51YVsyQeDiD8FZiNCnCpPDhv?cluster=devnet) |
| Devnet lifecycle against the live pm-AMM | 8/8 checks true, both paths ([evidence](contract/docs/devnet-amm-evidence.json)) |
| Frontend: create, trade, cover, settle with Pyth, collect, release, fees | Done. Driven end to end in a browser with a wallet on devnet |

**Settled on time with Pyth** (Covenant resolves the pm-AMM): [create (CPI)](https://explorer.solana.com/tx/482J9ZB88q2iFgrzPcExSNDsyQzHGLoJaCUUY8UpuSVhV7knQ6pDJNLREG9HfdwEvJGPLSf8JkNRCedVx9ZDgSEv?cluster=devnet) · [swap](https://explorer.solana.com/tx/pUuh2YTG9JkevYwjvPc8PiPADgjycEiEY8rsE5yQiTFzGkmNzRSBX8jMNSuNwx2tEcXey9qoMK6LXm4MUSzEbB2?cluster=devnet) · [cover](https://explorer.solana.com/tx/mREMMGcYg9WQYgd1vUGKaJyzfonxuCaZTnMHNnSdMRCc7h4q7DjW4Upqic7MGAvuCsB2LHyZtDrJNCZS1qdKPBV?cluster=devnet) · [finalize_amm](https://explorer.solana.com/tx/4RYfsJ4zagwN5sKu4P6r9Cbki6QtC9U1LUvJaQNQzxBLg8M1FccQP5PxQRwye6Ng1hymE9pmqKjHKDoUqNQq4aQH?cluster=devnet) · [winnings](https://explorer.solana.com/tx/2ew5kV9PKkLtttV6G1uwzweU5oF6SSrdrJeBknd34uUV39ndVRtTpKGviooHVdBTRfC4QqAXmXccz4RXDpw7EHps?cluster=devnet) · [release](https://explorer.solana.com/tx/53HEfmVHV43MZN3j3NtgjMQdKkh2brZY1Grx6aUuCAxwrA8TVe5W5j7MjkhRq12YSXrSPJ4xmTop5F4ExADTck8E?cluster=devnet)

**Deadline missed** (covered holders paid from the reserve): [create (CPI)](https://explorer.solana.com/tx/2SLva58NjbcsVUctNgcBjcSLpUfuh6keeJ7sMy9etArc11jdzoDk3KZEPWK35wnyRPef2Dnbc9aaMGCtdMuUTMJX?cluster=devnet) · [swap](https://explorer.solana.com/tx/2iRQ3Snvuf8yK5JyCb1zKADCqViPGNSBMz1Ek2XaPSXZNveptvZfB8rpxWMFKXdrcR1mZRCczvNpHckuwSrxepiG?cluster=devnet) · [cover after cutoff (rejected)](https://explorer.solana.com/tx/2wSxj5gLGCrfUJZFfomzbv97cKABwTgqZuzi4yW4nf5e3Gsqhsi7vEM8d7DnKMPuwbamX7mhn7fKcrZzxLBgJhpe?cluster=devnet) · [expire](https://explorer.solana.com/tx/46Gb7a5M3ExMhtrDC5ATheFsgxHqsgNoZEHbuMgUX9KGX6M55r6pxdQmTkdq5h4rQskXEYnSs7nec9VvcK3G62c2?cluster=devnet) · [benefit](https://explorer.solana.com/tx/2ZWoRYbGudkbC4CodfvdtJhPmGGogvrULQXbFFVe9D3didEXzLbQieguRJ5KazFCFTQaWqJ9g7bEiXr96jyXmehB?cluster=devnet) · [double claim (rejected)](https://explorer.solana.com/tx/4M7sJBT9Hoz28g2ptjXAY7H8PGZt9P9cfKXSWB98nmLHpkv2toSgzKLeAUa319NcnZMhhR3EMJngP4H3G41b4UiT?cluster=devnet) · [release excess](https://explorer.solana.com/tx/3snWiM7dw3jyzrm648dj1YwLYbsaWTMdFoZN6UizNYTgcmVdr9uUGj9gyBpQQa7QsGgBnVar7cZKehghim55pUMb?cluster=devnet) · [creator fees](https://explorer.solana.com/tx/VYeAuoQF31LVaTNPbZJwYU85T7yfhntLXFcUyJKZNXyaS1vKs1aZKkZzQr68DanqvWZoAx2udM3ytp9H5FZXxXB?cluster=devnet)

Collateral on devnet is **cUSD** `BawPbCF2jXJ2qWJB7WzhafFgtiGQEcARAJcHpVA8FW7b` (6 decimals, no freeze authority). The site's wallet menu has a *Get test cUSD* button (1,000 per wallet every 10 minutes). The pm-AMM team's mock-USDC faucet was offline during the build, so we run our own.

The previous complete-set-only program is still live on devnet at `HnXMqxFnn5NLACF7RWckLhw84kiAnrQ1ZHVdHoMGhdL6` and is no longer used by the site.

Predict pm-AMM program: `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`. It accepts any SPL collateral mint; Covenant markets use cUSD on devnet.

## Documentation

| Topic | Document |
|---|---|
| Frontend integration (SDK, wallets, discovery, errors, transactions) | [contract/docs/INTEGRATION.md](contract/docs/INTEGRATION.md) |
| pm-AMM SDK helpers (addresses, swaps, cover builders) | [contract/sdk/amm.ts](contract/sdk/amm.ts) |
| Threat model and financial invariants | [contract/docs/SECURITY.md](contract/docs/SECURITY.md) |
| Oracle verification | [contract/docs/ORACLE.md](contract/docs/ORACLE.md) |
| Deployment and upgrades | [contract/docs/DEPLOYMENT.md](contract/docs/DEPLOYMENT.md) |
| Troubleshooting | [contract/docs/TROUBLESHOOTING.md](contract/docs/TROUBLESHOOTING.md) |
| Devnet evidence (complete-set markets, both lifecycles) | [timely](contract/docs/devnet-timely-evidence.json), [expiry](contract/docs/devnet-expiry-evidence.json) |
