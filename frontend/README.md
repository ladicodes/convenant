# Covenant UI

Frontend for Covenant: creator-funded settlement deadline protection for prediction markets on Solana.

It talks to the Covenant program on **devnet** (`3tQzbodFN3k4MsdrB2QB51YVsyQeDiD8FZiNCnCpPDhv`) and the Predict pm-AMM (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) through a browser wallet (Phantom, Solflare, Backpack, …). Collateral is devnet **cUSD** `BawPbCF2jXJ2qWJB7WzhafFgtiGQEcARAJcHpVA8FW7b`, handed out by the site's faucet. A simulated program (`src/lib/sim.ts`) with the same rules powers the no-wallet walkthrough and is labelled *simulated* wherever it shows.

## Run

```sh
npm install
cp .env.example .env   # PYTH_API_KEY (settle from the site), FAUCET_SECRET_KEY (cUSD faucet), optional VITE_RPC_URL
npm run dev            # http://localhost:5173 (also serves /api)
npm test               # simulator rule tests
npm run build
```

Server values (`PYTH_API_KEY`, `FAUCET_SECRET_KEY`) have no `VITE_` prefix, so they stay on the server and never reach the browser bundle. `VITE_RPC_URL` is public: point it at a dedicated devnet RPC (Helius, Triton, …) for a demo, because the public endpoint rate-limits hard. The app retries 429s, but a private RPC is much faster.

## What runs on devnet

### pm-AMM markets (main flow)

| Instruction | Where in the UI |
| --- | --- |
| `create_amm_market` (CPIs pm-AMM `initialize_market`) + pm-AMM `deposit_liquidity` | Creators → *Create pm-AMM market* (two transactions, one approval) |
| pm-AMM `swap` (buy / sell YES or NO, simulated quote) | `/amm/:market` trade ticket |
| `cover`, `uncover` | `/amm/:market` → Cover, before trading closes |
| `finalize_amm` (Pyth → resolves the pm-AMM) | `/amm/:market` → *Settle with Pyth* |
| `expire_amm`, `resolve_amm_late` | `/amm/:market` after the deadline |
| `claim_amm_benefit` + `withdraw_covered` + pm-AMM `claim_winnings` | `/amm/:market` → *Collect everything owed* (one transaction) |
| `release_amm_reserve`, `collect_amm_fees` | `/amm/:market` |

Covered positions show in Portfolio → *pm-AMM positions*. The pm-AMM markets list sits at the top of Markets.

### Complete-set markets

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

- `GET /api/pyth-update?feed=<hex>&t=<unix>`: the first Pyth update at or after `t`, fetched from Hermes with the server-held `PYTH_API_KEY`. The wallet then posts it through the Pyth receiver and calls `finalize` / `finalize_amm`.
- `POST /api/faucet {"wallet": "<address>"}`: mints 1,000 devnet cUSD to the wallet (10-minute cooldown per wallet). Needs `FAUCET_SECRET_KEY`, the cUSD mint authority as a JSON byte array.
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
