# Covenant

[![contract](https://github.com/ladicodes/convenant/actions/workflows/contract.yml/badge.svg)](https://github.com/ladicodes/convenant/actions/workflows/contract.yml)

Settlement-deadline guarantees for Solana prediction markets: a market creator locks a reserve on-chain that pays participants if the market is not settled from authenticated Pyth data before its committed deadline.

| Directory | Contents |
|---|---|
| [`contract/`](contract/) | Anchor program, TypeScript SDK and IDL, tests, devnet scripts. Start with [contract/README.md](contract/README.md) |
| [`frontend/`](frontend/) | Web app |

Devnet program: `HnXMqxFnn5NLACF7RWckLhw84kiAnrQ1ZHVdHoMGhdL6`

## Documentation

| Topic | Document |
|---|---|
| Frontend integration (SDK, wallets, discovery, errors, transactions) | [contract/docs/INTEGRATION.md](contract/docs/INTEGRATION.md) |
| Threat model and financial invariants | [contract/docs/SECURITY.md](contract/docs/SECURITY.md) |
| Oracle verification | [contract/docs/ORACLE.md](contract/docs/ORACLE.md) |
| Deployment and upgrades | [contract/docs/DEPLOYMENT.md](contract/docs/DEPLOYMENT.md) |
| Troubleshooting | [contract/docs/TROUBLESHOOTING.md](contract/docs/TROUBLESHOOTING.md) |
| Devnet evidence (both lifecycles) | [timely](contract/docs/devnet-timely-evidence.json), [expiry](contract/docs/devnet-expiry-evidence.json) |
