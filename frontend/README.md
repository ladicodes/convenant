# Covenant UI

Frontend for Covenant: creator-funded settlement deadline protection for prediction markets on Solana.

The UI currently runs against a simulated program (`src/lib/sim.ts`). It enforces the same rules the Anchor program will enforce: reserve lock, cap, cutoff, trigger timing, one claim per position, and timely release. Every action is recorded as a success or a rejection with an error code. When the devnet program ships, replace `CovenantClient` with an RPC-backed client that has the same methods. The pages do not need to change.

## Run

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # simulator rule tests
npm run build
```

## Routes

- `/`: landing page with the protected and unprotected market comparison, worked example, two paths, enforced rules, scope boundary and FAQ
- `/markets`: market grid with filters
- `/markets/:id`: coverage record, positions and receipts, transaction log, and trader/creator actions
  - `sol-expired`: late path (trigger, failed creator withdrawal, claim, redeem)
  - `btc-timely`: on-time path (release reserve)
- `/verify`: independent read of the raw guarantee account, with invariant checks

## Design references

Yosuku (editorial black, column grid, corner frames, dial, serif italic) and PRDT (large mono countdown, square grid, live dot, entry/settlement bar). Only the brass accent marks funded reserve.
