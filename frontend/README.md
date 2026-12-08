# Covenant UI

Frontend for Covenant: creator-funded settlement deadline protection for prediction markets on Solana.

It talks to the Covenant program on **devnet** (`HnXMqxFnn5NLACF7RWckLhw84kiAnrQ1ZHVdHoMGhdL6`, TEST mint `DizfqNmqAjzCBkREh3WAwmUAc9JUAYntQJGZo5gQHCyX`) through a browser wallet (Phantom, Solflare, Backpack, …). A simulated program (`src/lib/sim.ts`) with the same rules powers the no-wallet walkthrough and is labelled *simulated* wherever it shows.

## Run

```sh
npm install
cp .env.example .env   # set PYTH_API_KEY to settle markets on time from the site
npm run dev            # http://localhost:5173 (also serves /api)
npm test               # simulator rule tests
npm run build
```

`.env` values have no `VITE_` prefix, so they stay on the server and never reach the browser bundle.

## What runs on devnet

| Instruction | Where in the UI |
| --- | --- |
| `create_market` | Creators → *Create & fund on devnet* |
| `acquire_sets` | `/devnet/:market` ticket, landing hero, Blinks |
| `finalize` | `/devnet/:market` → *Settle with Pyth* (from `observation_start` until the deadline) |
| `expire` | `/devnet/:market` once the deadline passes unsettled |
| `redeem`, `claim_benefit` | `/devnet/:market`, Portfolio → Devnet positions |
| `release_reserve`, `recover_excess_reserve` | `/devnet/:market` (creator) |

Live reads: Markets → *Live on devnet*, Leaderboard → *Live on devnet*, Creators → your reserves and record (connected wallet), Portfolio balance and positions (connected wallet), Verify.

## Server routes (`server/api.ts`)

Served by the Vite dev/preview server and, when deployed, by the functions in `api/` (Vercel layout, `vercel.json`).

- `GET /api/pyth-update?feed=<hex>&t=<unix>`: the first Pyth update at or after `t`, fetched from Hermes with the server-held `PYTH_API_KEY`. The wallet then posts it through the Pyth receiver and calls `finalize`.
- `GET|POST /api/actions/devnet/:market`: Solana Action (Blink). GET returns the card and 1 / 5 / 10 set buttons; POST returns an unsigned `acquire_sets` transaction for the caller.
- `GET /actions.json`: maps `/devnet/*` links to the action, so a shared market link unfurls as a Blink.

## Routes

- `/`: landing page; the hero card shows the next open devnet market
- `/markets`: featured market (simulated feed), live devnet markets, creators, all markets
- `/devnet/:market`: a real market, with every action above
- `/markets/:id`: simulated walkthrough (`sol-expired` late path, `btc-timely` on-time path)
- `/blinks`: load a post and buy from its live Blink
- `/portfolio`, `/creators`, `/leaderboard`, `/verify`, `/how`

## Design references

Yosuku (editorial black, column grid, dial, serif italic) and PRDT (large mono countdown, entry/settlement bar). Brass marks funded reserve only; milk surfaces mark where you commit (sign in, trade). Light and dark themes share one token set (`src/styles/global.css`).
