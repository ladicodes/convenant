# Covenant: frontend integration guide

Covenant is deployed on Solana **devnet**. Both settlement lifecycles (promise kept and promise broken) have been verified there against the deployed binary, using genuine authenticated Pyth data. A frontend needs only a wallet and an RPC connection: there is no backend, database or API key.

Paths below are relative to `contract/`.

## 1. Deployment facts

| | |
|---|---|
| Program ID | [`3tQzbodFN3k4MsdrB2QB51YVsyQeDiD8FZiNCnCpPDhv`](https://explorer.solana.com/address/3tQzbodFN3k4MsdrB2QB51YVsyQeDiD8FZiNCnCpPDhv?cluster=devnet) |
| Cluster | devnet, RPC `https://api.devnet.solana.com`, commitment `confirmed` |
| Collateral (devnet cUSD) | [`BawPbCF2jXJ2qWJB7WzhafFgtiGQEcARAJcHpVA8FW7b`](https://explorer.solana.com/address/BawPbCF2jXJ2qWJB7WzhafFgtiGQEcARAJcHpVA8FW7b?cluster=devnet): **6 decimals** (1 token = 1,000,000 base units), no freeze authority, worthless test token |
| Oracle | Pyth Core receiver `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`; example feed SOL/USD `ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d` |
| IDL | `sdk/idl/covenant.json` (types: `sdk/idl/covenant.ts`) |
| SDK | `sdk/index.ts`: PDAs, accounting helpers, `marketPhase`, `checkObservation`, `parsePriceUpdateV2`. `sdk/builders.ts`: one builder per instruction, plus `decodeCovenantError` |
| Binary | SBPF v3, 357,488 bytes, sha256 `94d1bc9755a282d394b047a376c2a4bf8b4a8d0a8e4d6d995eaba0501c183109`. `solana program dump` matches the build byte for byte |
| Deploy / upgrade | [initial deploy](https://explorer.solana.com/tx/FRs6oaG2gpiwQx5fvpvEix1wpneFREfCyvjyegeBAv6i647hYdMmCMV3GFw8A3WBqoiCTyZ8D8zRi9dCCVjTa9X?cluster=devnet) (slot 530527040). [Upgrade adding the oracle clock-skew bound](https://explorer.solana.com/tx/52T7Wei2yrusUHUUSrvVy1ZXtBN4dHv9Q2Q5Dva3Wwg9XtXwdFQob9CGgd3g26WKoScGsZjk2scnZpBisPkjstEa?cluster=devnet) (slot 530535845) |
| Upgrade authority | `EmxaQmLrYPdsmLzh1cCJ92muz6DCr5LeZ48ZWqsFU51X` (the deployer, **not revoked**: the program is upgradeable) |

### Example markets

All three use creator `EmxaQmLrYPdsmLzh1cCJ92muz6DCr5LeZ48ZWqsFU51X`, the test token, the SOL/USD feed, C = 1 token per set, N = 100 sets, B = 0.1 token per unit, and reserve R = 20 tokens.

| State | market_id | Market | Guarantee | Collateral vault | Guarantee vault |
|---|---|---|---|---|---|
| **Open**: acquirable until cutoff 1797267199 (2026-12-14 16:53 UTC); threshold $200 | `1` | `5N3yWTeZiQFaC9PTqLjBPRKrnR8UivzYREN65a1Cjiag` | `DPStnCJzmDR5KVp5LXN3qw4yQjZWbB5KSpstnowof3RE` | `5z3bARzWBHRWHbaBGEY8hskdDs1shCfieeLLq27Vqvme` | `4L5u1ZiAc2XSSMyHQ7ABSN7BiX1azxgvzSrYWUDReoDi` |
| **Finalized** (promise kept), reserve released | `1796664423210` | `Cwmi8K9tth5oW3kZiVSpzNjGjzPMU77Xx8VwgerUQUCB` | `GC7Kbbg9G99i5pXDhCnU77wwZQZopea8qAh3sMAziCPz` | `2q2bxWSdj13Ethmputc8NAPEJQiUkQVBFrKoKCUbm3Dh` | `93UDUcxDdfxQgDeuw4NoHKqWNhbTD5pD9Ah7NurzQ7X1` |
| **Expired** (promise broken), compensation paid | `1796664538402` | `8LgSGAP4Ad4oVikoVm2HHoFn13zZLm2hV8koHqDvSPwF` | `8mYmWzBZ2nusz7FUBQLSGrjsyBm2LRngprrUVAkyU8Ty` | `3aevh6acD6Tsmm3FM2jNVi1bkmNi4yuHg6q2xqDiQMx5` | `5iZ6g4mBkt49KjSbNJBCAPXMBXh925KRxUj7Y553sk3c` |

## 2. Install and import

```bash
# in the frontend project
pnpm add @anchor-lang/core@1.2.0 @solana/web3.js@1.98.4 @solana/spl-token@0.4.14
pnpm add @solana/wallet-adapter-react @solana/wallet-adapter-react-ui @solana/wallet-adapter-wallets buffer
cp -r ../contract/sdk src/covenant      # index.ts, builders.ts, idl/ (re-copy if the IDL changes)
```

- The SDK is plain TypeScript. Its only dependencies are the three packages above, and its versions must match (web3.js v1, not `@solana/kit`).
- It imports `idl/covenant.json`, so enable `resolveJsonModule` (Vite and Next.js support JSON imports by default).
- web3.js v1 uses `Buffer`. In Vite, add `globalThis.Buffer = Buffer` (from `buffer`) at startup.

```ts
import { Covenant, idl, PROGRAM_ID, marketAddresses, positionPda, marketPhase } from "./covenant";
import { buildAcquireSetsIx, buildRedeemIx, buildClaimBenefitIx, buildExpireIx,
         buildReleaseReserveIx, buildCreateMarketIx, buildRecoverExcessReserveIx,
         buildFinalizeIx, decodeCovenantError, MarketRef } from "./covenant/builders";
```

## 3. Wallet connection and signing

```tsx
import { AnchorProvider, Program } from "@anchor-lang/core";
import { useAnchorWallet, useConnection } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";

const MINT = new PublicKey("BawPbCF2jXJ2qWJB7WzhafFgtiGQEcARAJcHpVA8FW7b");

function useCovenant() {
  const { connection } = useConnection();          // ConnectionProvider endpoint = devnet RPC
  const wallet = useAnchorWallet();                // Phantom / Solflare / Backpack via WalletProvider
  if (!wallet) return null;
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
  return { provider, program: new Program<Covenant>(idl as Covenant, provider) };
}

// Buy `qty` complete sets in a market (the user's wallet signs; nothing else is needed)
async function acquire(c: ReturnType<typeof useCovenant>, m: MarketRef, qty: bigint) {
  const user = c!.provider.wallet.publicKey;
  const tx = new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(user, getAssociatedTokenAddressSync(m.collateralMint, user), user, m.collateralMint),
    await buildAcquireSetsIx(c!.program, m, user, qty),
  );
  try {
    return await c!.provider.sendAndConfirm(tx);   // wallet popup → signature
  } catch (e) {
    const { name, message } = decodeCovenantError(e); // e.g. ParticipationClosed, CapacityExceeded
    throw new Error(message ?? name);
  }
}

const market1: MarketRef = {
  creator: new PublicKey("EmxaQmLrYPdsmLzh1cCJ92muz6DCr5LeZ48ZWqsFU51X"), marketId: 1n, collateralMint: MINT,
};
```

After expiry, a holder takes the refund and the compensation in one transaction. The creator can later recover only what no holder can claim. After timely settlement, anyone can return the reserve to the creator:

```ts
import { excessReserve } from "./covenant";

// Holder, market EXPIRED: refund (yes+no)·C/2 + compensation (yes+no)·B, one signature
async function collectAfterExpiry(c: CovenantClient, m: MarketRef) {
  const user = c.provider.wallet.publicKey;
  const pos = await c.program.account.position.fetch(positionPda(marketAddresses(m.creator, m.marketId).market, user));
  const tx = new Transaction();
  if (!pos.collateralRedeemed) tx.add(await buildRedeemIx(c.program, m, user));
  if (!pos.compensationClaimed) tx.add(await buildClaimBenefitIx(c.program, m, user));
  return tx.instructions.length ? c.provider.sendAndConfirm(tx) : null;
}

// Creator, market EXPIRED: show and recover the provably unowed part of the reserve
async function recoverReserve(c: CovenantClient, m: MarketRef) {
  const { market, guarantee } = marketAddresses(m.creator, m.marketId);
  const [mk, g] = await Promise.all([c.program.account.market.fetch(market), c.program.account.guarantee.fetch(guarantee)]);
  const n = (v: { toString(): string }) => BigInt(v.toString());
  const { excess, outstanding } = excessReserve({
    fundedReserve: n(g.fundedReserve), totalClaimed: n(g.totalClaimed), releasedAmount: n(g.releasedAmount),
    issuedSets: n(mk.issuedSets), benefitPerUnit: n(g.benefitPerUnit),
  });
  // `outstanding` stays in the vault for holders who have not claimed yet
  if (excess > 0n) return c.provider.sendAndConfirm(new Transaction().add(await buildRecoverExcessReserveIx(c.program, m)));
}

// Anyone, market FINALIZED: returns the reserve to the creator (destination fixed on-chain)
const release = async (c: CovenantClient, m: MarketRef) =>
  c.provider.sendAndConfirm(new Transaction().add(await buildReleaseReserveIx(c.program, m, c.provider.wallet.publicKey)));
```

`type CovenantClient = NonNullable<ReturnType<typeof useCovenant>>` in these snippets. A runnable read-only discovery example (phases, coverage, unclaimed compensation, recoverable reserve) is in `scripts/examples/discover-markets.ts` (`pnpm example:markets`).

Builders return a `TransactionInstruction`, so you can put several in one transaction (for example `redeem` and `claim_benefit` after expiry). Token accounts default to the signer's associated token account for the market mint.

## 4. Reading markets (no backend)

```ts
const { market, guarantee, guaranteeVault } = marketAddresses(m.creator, m.marketId);
const mkt = await program.account.market.fetch(market);
const g = await program.account.guarantee.fetch(guarantee);
const pos = await program.account.position.fetchNullable(positionPda(market, user)); // null = no position
const now = BigInt((await connection.getBlockTime(await connection.getSlot()))!); // cluster time, never Date.now()
const phase = marketPhase(mkt, now); // "OPEN" | "LOCKED" | "FINALIZED" | "EXPIRABLE" | "EXPIRED"

// Discovery: all markets, markets by creator, a user's positions (offsets include the 8-byte discriminator)
const all = await program.account.market.all();
const byCreator = await program.account.market.all([{ memcmp: { offset: 8, bytes: creator.toBase58() } }]);
const myPositions = await program.account.position.all([{ memcmp: { offset: 40, bytes: user.toBase58() } }]);
```

| Phase | Shown to users | Actions (builder) |
|---|---|---|
| OPEN (`now < participation_cutoff`) | price C, capacity `max_sets - issued_sets`, guaranteed benefit B per unit, deadline | `buildAcquireSetsIx` |
| LOCKED (`cutoff ≤ now < deadline`, not finalized) | awaiting oracle settlement | none for users. Settlement is posted by an operator (§6) |
| FINALIZED | outcome, settlement evidence (`mkt.settlement`) | `buildRedeemIx` (holder). `buildReleaseReserveIx` (anyone; pays the creator only) |
| EXPIRABLE (`now ≥ deadline`, not finalized) | promise broken | `buildExpireIx` (anyone) |
| EXPIRED | refund + compensation | `buildRedeemIx` + `buildClaimBenefitIx` (holder). `buildRecoverExcessReserveIx` (creator) |

Useful amounts (base units): position cost `qty × cost_per_set`. Expiry refund `(yes+no) × C/2`. Compensation `(yes+no) × benefit_per_unit`. Finalized payout `winning units × C`. The SDK exposes `collateralForSets`, `expiryRefund`, `benefitAmount`, `requiredReserve` and `excessReserve`.

## 5. Test wallets and demo tokens

- **Devnet SOL:** `solana airdrop 1 <WALLET> -u devnet` or https://faucet.solana.com. About 0.01 SOL covers a position (≈0.0017 SOL rent), a token account (≈0.002 SOL) and fees.
- **Demo tokens (cUSD):** the site's wallet menu has *Get test cUSD* (`POST /api/faucet`, 1,000 per wallet every 10 minutes). Scripts mint with the faucet key in `.secrets/faucet-keypair.json`.
- **pm-AMM program:** Predict `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`. SDK helpers for addresses, swaps and the cover lifecycle are in `sdk/amm.ts`.
- **Your own mint** (for creating markets): `pnpm cli setup-mint` creates a 6-decimal mint without a freeze authority (mints with a freeze authority are rejected).

## 6. Oracle posting workflow (operator CLI) and its limits

Finalizing a market requires the **first** Pyth update at or after `observation_start`, fetched from Pyth Hermes. Hermes requires an API key, held server-side only, never in the browser bundle. Two ways to settle:

- **From the site:** the devnet market page shows *Settle with Pyth* once `observation_start` has passed. The browser asks the site's server route `GET /api/pyth-update?feed=<hex>&t=<observation_start>` (which holds `PYTH_API_KEY`) for the update, then the connected wallet posts it through the Pyth receiver (full Wormhole verification) and calls `finalize`, approving the batch once. See `frontend/server/api.ts`.
- **From the operator CLI**, on a machine with `PYTH_API_KEY` in a git-ignored `.env`:

```bash
pnpm cli finalize <creator> <marketId> --dry-run   # fetch from Hermes + pre-check only
pnpm cli finalize <creator> <marketId>             # post through the Pyth receiver (full Wormhole verification) + finalize
```

`finalize` is permissionless. Anyone with Hermes access can settle any market, and the program accepts only the unique authenticated first-in-window update, so the operator cannot choose the outcome. If nobody finalizes before `settlement_deadline`, anyone can expire the market and holders receive the funded compensation. A frontend can show LOCKED markets as "awaiting settlement" and refresh. Limits: settlement depends on an operator with Hermes access, and there is no in-browser posting.

## 7. Demonstrating both lifecycles

The scripts run end to end on devnet using the local wallet as creator, plus ephemeral participant and third-party keys:

```bash
pnpm verify:timely --mint=BawPbCF2jXJ2qWJB7WzhafFgtiGQEcARAJcHpVA8FW7b   # promise kept (needs PYTH_API_KEY), ~2 min
pnpm verify:expiry --mint=BawPbCF2jXJ2qWJB7WzhafFgtiGQEcARAJcHpVA8FW7b   # promise broken, ~2 min
```

To drive a market from the UI instead, create a short market with the CLI and let users act in the browser:

```bash
pnpm cli create-market BawPbCF2jXJ2qWJB7WzhafFgtiGQEcARAJcHpVA8FW7b 42 --cutoff-in=300 --buffer=30 --window=60 --deadline-after-start=300
# users acquire in the UI before the cutoff, then either:
pnpm cli finalize <creator> 42      # promise kept: UI shows FINALIZED → redeem; anyone can release the reserve
# ...or do nothing until the deadline: UI shows EXPIRABLE → expire, then redeem + claim
pnpm cli status <creator> 42        # balances, phase, recoverable reserve
```

## 8. Confirmed devnet transactions

All transactions below ran against the current deployed binary (`3tQzbodFN3k4MsdrB2QB51YVsyQeDiD8FZiNCnCpPDhv`) on 2026-12-08. Rejected rows are intentional attacks that failed on-chain. Full data: `docs/devnet-amm-evidence.json`, `docs/devnet-timely-evidence.json` and `docs/devnet-expiry-evidence.json`.

### pm-AMM markets, both paths (`pnpm verify:amm`)

Market F settles on time from Pyth (`finalize_amm` resolves the pm-AMM); market E misses its deadline and pays covered holders from the reserve.

| Step | Result | Transaction |
|---|---|---|
| fund ephemeral trader and stranger with SOL | confirmed | [`4pb96BEGSSjt…`](https://explorer.solana.com/tx/4pb96BEGSSjtrLFQhizmcUVoqVjXR2wTZF3mQizLuPhQtKRe9Ck5P2xxv1rwnWZoCwebaKHimaqM3A2oFg9kv9vr?cluster=devnet) |
| protocol DAO mUSDC account exists (idempotent) | confirmed | [`3SamTEVacnga…`](https://explorer.solana.com/tx/3SamTEVacngamcn5fTyaDs2cXxhg2fPVNVRQe112NcSK6zaxJ1co384XNYAKgrJ2byT6qtuouYBKxh2jVhfcjVjK?cluster=devnet) |
| faucet mints 220 cUSD | confirmed | [`5uuuLNtVxkGa…`](https://explorer.solana.com/tx/5uuuLNtVxkGaC6wZGLoKMxpASqh4Ncr3Ty9mgfjuaE1gWSSKh72yM46gxUtStKWbTLAbZmcwpMgZegqM991GZvtM?cluster=devnet) |
| faucet mints 40 cUSD | confirmed | [`5kBAk7nrK2H9…`](https://explorer.solana.com/tx/5kBAk7nrK2H9J5ctyHLRGhGjV68WXQ8oFhV9g9rusvhSQ4ra3FLaVFLhFQrNsyvxCJw1zCf4UUNYpZjw7mGYzg6s?cluster=devnet) |
| [E] create_amm_market (pm-AMM market created by CPI, reserve locked) | confirmed | [`2SLva58Njbcs…`](https://explorer.solana.com/tx/2SLva58NjbcsVUctNgcBjcSLpUfuh6keeJ7sMy9etArc11jdzoDk3KZEPWK35wnyRPef2Dnbc9aaMGCtdMuUTMJX?cluster=devnet) |
| [E] creator seeds pm-AMM liquidity | confirmed | [`5mTkWomiCgnW…`](https://explorer.solana.com/tx/5mTkWomiCgnWUm8dCTrF1efPCTp929iBLazLLckZiKHnQKtPNsyCD1PdP4FY8SRq8XFuRy1kZSJZ9qDtxye1QZwF?cluster=devnet) |
| [E] trader buys on the pm-AMM curve (swap) | confirmed | [`2iRQ3Snvuf8y…`](https://explorer.solana.com/tx/2iRQ3Snvuf8yK5JyCb1zKADCqViPGNSBMz1Ek2XaPSXZNveptvZfB8rpxWMFKXdrcR1mZRCczvNpHckuwSrxepiG?cluster=devnet) |
| [E] trader covers pm-AMM tokens | confirmed | [`4MeyMpnQbcDC…`](https://explorer.solana.com/tx/4MeyMpnQbcDCMsmJLME5cHCPZtwiYo5Sqi4xFFAb1jhCSHKGG7rNBQGbpVFFk1umRYJ4fye8D3t5kRgZ8UBm8msj?cluster=devnet) |
| [F] create_amm_market (pm-AMM market created by CPI, reserve locked) | confirmed | [`482J9ZB88q2i…`](https://explorer.solana.com/tx/482J9ZB88q2iFgrzPcExSNDsyQzHGLoJaCUUY8UpuSVhV7knQ6pDJNLREG9HfdwEvJGPLSf8JkNRCedVx9ZDgSEv?cluster=devnet) |
| [F] creator seeds pm-AMM liquidity | confirmed | [`4HCsagokky39…`](https://explorer.solana.com/tx/4HCsagokky39RcgyuKE1ohSvi92ZH9LC3VtcPyckoTbFsWuB1yhmBpWz2LyXdE3wy6xfbdr6hERV2ZPk32hKoh4f?cluster=devnet) |
| [F] trader buys on the pm-AMM curve (swap) | confirmed | [`pUuh2YTG9Jke…`](https://explorer.solana.com/tx/pUuh2YTG9JkevYwjvPc8PiPADgjycEiEY8rsE5yQiTFzGkmNzRSBX8jMNSuNwx2tEcXey9qoMK6LXm4MUSzEbB2?cluster=devnet) |
| [F] trader covers pm-AMM tokens | confirmed | [`mREMMGcYg9WQ…`](https://explorer.solana.com/tx/mREMMGcYg9WQYgd1vUGKaJyzfonxuCaZTnMHNnSdMRCc7h4q7DjW4Upqic7MGAvuCsB2LHyZtDrJNCZS1qdKPBV?cluster=devnet) |
| [E] cover after cutoff (attack) | rejected: `ParticipationClosed` (6016) | [`2wSxj5gLGCrf…`](https://explorer.solana.com/tx/2wSxj5gLGCrfUJZFfomzbv97cKABwTgqZuzi4yW4nf5e3Gsqhsi7vEM8d7DnKMPuwbamX7mhn7fKcrZzxLBgJhpe?cluster=devnet) |
| [F] pyth receiver posts VAA (1) | confirmed | [`45g2zJvbfq1b…`](https://explorer.solana.com/tx/45g2zJvbfq1bDNz3QRMLz5xyZPRrmZCDExjkP8by7jpvvb7Le74orNuwH8dQ4dEybDLsV4YP2k6NZE9DNg99Cc8A?cluster=devnet) |
| [F] finalize_amm from authenticated Pyth (resolves the pm-AMM) | confirmed | [`4RYfsJ4zagwN…`](https://explorer.solana.com/tx/4RYfsJ4zagwN5sKu4P6r9Cbki6QtC9U1LUvJaQNQzxBLg8M1FccQP5PxQRwye6Ng1hymE9pmqKjHKDoUqNQq4aQH?cluster=devnet) |
| [F] withdraw covered tokens + claim pm-AMM winnings | confirmed | [`2ew5kV9PKkLt…`](https://explorer.solana.com/tx/2ew5kV9PKkLtttV6G1uwzweU5oF6SSrdrJeBknd34uUV39ndVRtTpKGviooHVdBTRfC4QqAXmXccz4RXDpw7EHps?cluster=devnet) |
| [F] release reserve to creator | confirmed | [`53HEfmVHV43M…`](https://explorer.solana.com/tx/53HEfmVHV43MZN3j3NtgjMQdKkh2brZY1Grx6aUuCAxwrA8TVe5W5j7MjkhRq12YSXrSPJ4xmTop5F4ExADTck8E?cluster=devnet) |
| [E] expire_amm (permissionless) | confirmed | [`46Gb7a5M3ExM…`](https://explorer.solana.com/tx/46Gb7a5M3ExMhtrDC5ATheFsgxHqsgNoZEHbuMgUX9KGX6M55r6pxdQmTkdq5h4rQskXEYnSs7nec9VvcK3G62c2?cluster=devnet) |
| [E] claim deadline benefit | confirmed | [`2ZWoRYbGudkb…`](https://explorer.solana.com/tx/2ZWoRYbGudkbC4CodfvdtJhPmGGogvrULQXbFFVe9D3didEXzLbQieguRJ5KazFCFTQaWqJ9g7bEiXr96jyXmehB?cluster=devnet) |
| [E] claim benefit twice (attack) | rejected: `BenefitAlreadyClaimed` (6027) | [`4M7sJBT9Hoz2…`](https://explorer.solana.com/tx/4M7sJBT9Hoz28g2ptjXAY7H8PGZt9P9cfKXSWB98nmLHpkv2toSgzKLeAUa319NcnZMhhR3EMJngP4H3G41b4UiT?cluster=devnet) |
| [E] release excess reserve to creator | confirmed | [`3snWiM7dw3jy…`](https://explorer.solana.com/tx/3snWiM7dw3jyzrm648dj1YwLYbsaWTMdFoZN6UizNYTgcmVdr9uUGj9gyBpQQa7QsGgBnVar7cZKehghim55pUMb?cluster=devnet) |
| [E] collect creator swap fees | confirmed | [`VYeAuoQF31LV…`](https://explorer.solana.com/tx/VYeAuoQF31LVaTNPbZJwYU85T7yfhntLXFcUyJKZNXyaS1vKs1aZKkZzQr68DanqvWZoAx2udM3ytp9H5FZXxXB?cluster=devnet) |
| [E] withdraw covered tokens after expiry | confirmed | [`btKHi5Rfqdb6…`](https://explorer.solana.com/tx/btKHi5Rfqdb6RxnA6vTgRZs9UJgNEDpB1nB1dSuupSoDcbER9zUzZYhd5mbksB7cxyYrwyorWDYh7FAqXX7nsUt?cluster=devnet) |
| return leftover SOL from ephemeral key | confirmed | [`2FEsq2eU9XYi…`](https://explorer.solana.com/tx/2FEsq2eU9XYiWWNiVHdbZmcmvhV8YtkKT5TNcTNwnAK25L74oukqy351viTDu8EDEh96EhMm8tSV2kx7RvoaFNyd?cluster=devnet) |
| return leftover SOL from ephemeral key | confirmed | [`3DJw5NXJFTVD…`](https://explorer.solana.com/tx/3DJw5NXJFTVDxTc7paXw12z5dsoMtgYEYk1zrBjKTwHo9ATw17GNQcEGSP5ooshfpd1fM219rNFfG8M7Pct36mFd?cluster=devnet) |

### Promise kept: authenticated Pyth settlement (`pnpm verify:timely`)

| Step | Result | Transaction |
|---|---|---|
| fund ephemeral participant + third party with SOL | confirmed | [`547Zz7WTPKMe…`](https://explorer.solana.com/tx/547Zz7WTPKMefyXUcX5MuarhS7CpTmGfazP6mXujm8g2EuATMCivSZaRoNYNXvDUQS2X1A8SKAAwMtX5DzAAtfdZ?cluster=devnet) |
| create_market: creator funds 20-token guarantee | confirmed | [`4wVf7Mqv9NR9…`](https://explorer.solana.com/tx/4wVf7Mqv9NR9tpFofwa96bMQ57KPxGKAUyjqoFA1X5Z4bQJpiJNTy4ndsteeDL5E95qyb1k16Bpw1u1BVek9YrRv?cluster=devnet) |
| acquire_sets: participant buys 10 complete sets | confirmed | [`TWJbrFQ4ydnq…`](https://explorer.solana.com/tx/TWJbrFQ4ydnqmHM8wvaW35ZjLWEK5fwPoF8ujMjsnDPBSK7D4b5iJnGrc4sD7SjBot7R8tWenB9vJ6RaNuutVMP?cluster=devnet) |
| release_reserve before finalization (attack) | rejected: `MarketNotFinalized` (6041) | [`5VSxmRKSnypi…`](https://explorer.solana.com/tx/5VSxmRKSnypikQgrKTJDD8tHtQ4N4ysarnXTYKfNk7gaD1oMP3tJnNZzfNo1qEmMcF8NUrFD1SqJxZ2vYo5zcgv6?cluster=devnet) |
| finalize with a genuine later in-window update (attack: not first): pyth receiver posts/verifies VAA (1/1) | confirmed | [`4FuNFa7vB4Ho…`](https://explorer.solana.com/tx/4FuNFa7vB4HoFvA8VuvXwvzeQWgpmgtNnuVZtC3ktAjH6VDTQZs4V2MhoKax7qrJ8LRtsai6kfMnAQAMGjC1xZTs?cluster=devnet) |
| finalize with a genuine later in-window update (attack: not first) | rejected: `ObservationNotFirstInWindow` (6037) | [`2byUdm1AbK3r…`](https://explorer.solana.com/tx/2byUdm1AbK3rDo2abcuVmCSz3csufXToba6swXzySoyQpLjL9MTGXisH6ULtue8cw34wx3gZEXT3ZhoEgsggGNkg?cluster=devnet) |
| finalize: third party posts first update at observation_start and settles: pyth receiver posts/verifies VAA (1/1) | confirmed | [`3ntsr532B9X8…`](https://explorer.solana.com/tx/3ntsr532B9X8pKqUmRpsWECnFmAnEomKj1xXoxGk8U5nDx8V1jxPdx4SnoESgjXxNTRGEMTCGZJVmin2KRnNv1Un?cluster=devnet) |
| finalize: third party posts first update at observation_start and settles | confirmed | [`3GfWYNraEo5x…`](https://explorer.solana.com/tx/3GfWYNraEo5xcpd6CRWTqUKkZ6NQ2Q314Qi5jqPKoeoHYziFAcwiu46XotTFN29oVA79rx84xaCWpLrACjYf6Wo7?cluster=devnet) |
| duplicate finalize (attack) | rejected: `MarketAlreadyFinalized` (6019) | [`2XwmLFqi8Q7Q…`](https://explorer.solana.com/tx/2XwmLFqi8Q7QFms2hh5TUrJJEFXLo7d2HUZtA6kL6HGNgUWJVzbmsrNPcfTLf37NTdzbvfT9mM61GJCjQDkC7tuM?cluster=devnet) |
| claim_benefit after timely settlement (attack: promise kept) | rejected: `MarketNotExpired` (6025) | [`2AvrfetqL2L8…`](https://explorer.solana.com/tx/2AvrfetqL2L8gYuxEUo1NgnjvXS6c8jKhDPDpiWVaxtNJHbosXmJM6WDJU9B6Zr6AVou2D4sd4a7AtGMHmNgKoh?cluster=devnet) |
| expire a finalized market (attack) | rejected: `MarketAlreadyFinalized` (6019) | [`5MapHp5Mgndx…`](https://explorer.solana.com/tx/5MapHp5MgndxMnfBGb3KmwpAugyCozVyFXBHFRhRZERYxuSEytbx33r9BYJzWW7Z41DzUkSCYmfPSVW5eLjKzGLT?cluster=devnet) |
| release_reserve redirected to a non-creator account (attack) | rejected: `ConstraintTokenOwner` (2015) | [`298sVvLUnNT4…`](https://explorer.solana.com/tx/298sVvLUnNT4TR3HxPc7Ue5S5uJmU5juipc2kXNT2h6ksymhvVxzCKRxWE2iXDEgFYcwmZHREHZLMueuaB5nNRmN?cluster=devnet) |
| release_reserve: permissionless, reserve returns to creator | confirmed | [`4mdza3utcDcc…`](https://explorer.solana.com/tx/4mdza3utcDccoGkVzDcDuzHkq454mHikXq3uDKMPu9jqkPpFqMU5kKzymGA256e5j7L6yPCg5PeoumbFhh5JxHCX?cluster=devnet) |
| duplicate release_reserve (attack) | rejected: `GuaranteeNotActive` (6021) | [`ATLV3eC8ksdj…`](https://explorer.solana.com/tx/ATLV3eC8ksdj9tHJ4Ff3Kjb9frGPmf6G2am5d2s6qWrVfwE3bYvdJzGHeLxbrTG3QqYLhUmDFfwBGYSqdb9DSgA?cluster=devnet) |
| redeem: participant collects winning units x C | confirmed | [`22i4R6Vp2pxR…`](https://explorer.solana.com/tx/22i4R6Vp2pxRvwjmTsNyofcnkiFkpwLt4rfc6QwFza74Q1tNJarHM73348rCbJNQNoDYGJz3aprFi3vcMGAMf2L9?cluster=devnet) |
| duplicate redeem (attack) | rejected: `AlreadyRedeemed` (6023) | [`iEu4p732vF3X…`](https://explorer.solana.com/tx/iEu4p732vF3XVt34HcEwzpEjXv2HbwHBHSTzzpZVJFirfdDtyjMvm6XpJuem6XAsgy29UeVQyEUznxeQPZkGQSW?cluster=devnet) |

### Promise broken: deadline missed (`pnpm verify:expiry`)

| Step | Result | Transaction |
|---|---|---|
| fund ephemeral participant + stranger with SOL | confirmed | [`4fFYymhZdQzT…`](https://explorer.solana.com/tx/4fFYymhZdQzTsjSUoByMf7Cc1C4GQ3rLxwKcqFcL8TiNKoVBSB5AdSWydub5kJ8ZD1rLT392PAZSV3CE8ba8fyPo?cluster=devnet) |
| create_market: creator funds 20-token guarantee | confirmed | [`8z3bbc5zUZot…`](https://explorer.solana.com/tx/8z3bbc5zUZotNysoidnCLGiaessjprK234mgDiQsNvczpsx37FTZ6q54f4fPQSvDyJRGtB9fPd48Cd2GvtMMWkx?cluster=devnet) |
| acquire_sets: participant buys 10 complete sets | confirmed | [`4YviZqdN5ow3…`](https://explorer.solana.com/tx/4YviZqdN5ow3v3Sz9t6xWhAHTojtAGPULUfFH9eXCBCxmXpyAoZuyVmUHTydsYetyWXqfDPM1gG6EA3kARKzePSt?cluster=devnet) |
| expire before deadline (attack) | rejected: `DeadlineNotReached` (6018) | [`4jTuUerthEjS…`](https://explorer.solana.com/tx/4jTuUerthEjS1kH1VU6nweqs93prPgtYffzZzix55hBx59F48HmZ9KqLaKbikXqYzv8Jb3G3QUt9Jw5WAcPneMxh?cluster=devnet) |
| expire: permissionless, by an unrelated stranger | confirmed | [`4YsAsqF96oFi…`](https://explorer.solana.com/tx/4YsAsqF96oFi2AmyX9DmQshjMm6J8mr9UgPaUKwqKQjssS8PW2WBFNYSGKRZjEnuY1NtvKSHFhuoFH1aYrX2GjYj?cluster=devnet) |
| recover_excess_reserve signed by non-creator (attack) | rejected: `ConstraintHasOne` (2001) | [`43taHhCdwSuJ…`](https://explorer.solana.com/tx/43taHhCdwSuJ4WdMvBxCNA89TTRxFtbNStcwsnevoHoXzuLuNjBGprmuagDsbvC1BwyFwqSrrN77pcv5Qn4QgRRK?cluster=devnet) |
| direct SPL transfer out of guarantee vault by creator (attack) | rejected: `TokenOwnerMismatch` (4) | [`5bcRw9AjsqcF…`](https://explorer.solana.com/tx/5bcRw9AjsqcFS4EUQHtZTMYASxZdohHrorsPojLgVGjadQn2WRDb7cYHvtUbQbRp8nz2b7bLHQPjeh5wPUxDgCoM?cluster=devnet) |
| claim_benefit by stranger with no position (attack) | rejected: `AccountNotInitialized` (3012) | [`5T4FCtLkLTXK…`](https://explorer.solana.com/tx/5T4FCtLkLTXKDe2PCTNN1omV6HJDvFMKWYgEEDrVBYmkCVBT3aWPR56Z8cWh5UATxLmhok1GXCdeEn4JiD8yEsGu?cluster=devnet) |
| recover_excess_reserve: creator takes only unallocated reserve | confirmed | [`4UU1qM48SzCn…`](https://explorer.solana.com/tx/4UU1qM48SzCnue2q8WPQrUk3yCAoWd2N7AqvsD2dV8cd8ELdSGVqM3jRunEp3mEnYCj1SVxDqLqo9hP1vcXWX6yi?cluster=devnet) |
| redeem: participant underlying refund | confirmed | [`2dmPgdKy9mqK…`](https://explorer.solana.com/tx/2dmPgdKy9mqKKsZsSEd1uRGugL6VVFbzUJx9EndmkQogfmcJaWczKYVoX3mB1Zh4n5fFuuvto8eYtnratERPfJ3e?cluster=devnet) |
| claim_benefit: participant deadline compensation | confirmed | [`2r1eLtSc2SKT…`](https://explorer.solana.com/tx/2r1eLtSc2SKT5NdJjRbwVQ5AkPW8ffkfdVMnvoCeF5Pho3SF5EeHfv59bVwiNnvkxm4WgmwCHPGDvVY9aHea2Y4a?cluster=devnet) |
| duplicate claim_benefit (attack) | rejected: `BenefitAlreadyClaimed` (6027) | [`2iXX9ytpC6kY…`](https://explorer.solana.com/tx/2iXX9ytpC6kYtJv9meyakckouSvoYGuf6dJ5gJv27HSYsQyhc3svkyUja64nfHiz8nJXwyEMhFu6RyPLQMN28ynn?cluster=devnet) |
| duplicate redeem (attack) | rejected: `AlreadyRedeemed` (6023) | [`LbfTsFta8GD4…`](https://explorer.solana.com/tx/LbfTsFta8GD4MdZ8Yz8NY5TFxnsDpcP52CFQE5syQM2wiauPYVxthzA2iRy8uPC8dEUQJCEBeEQdLqwVJVCMeQF?cluster=devnet) |
| duplicate recover_excess_reserve (attack) | rejected: `NoExcessReserve` (6042) | [`4g6eGGMLRxHZ…`](https://explorer.solana.com/tx/4g6eGGMLRxHZko1j4C2XUr8Xe7PpCcMmZDxkEDUyk7MFyFnVwun5ZsSDutK7a8NeS6PSA7z9NYAe6MWEnGcWmtqd?cluster=devnet) |

## 9. Error handling

`decodeCovenantError(err)` maps a thrown send error, simulation logs or a raw code to `{ code, name, message }`. Show `message` for program codes (6000 and up).

| Code(s) | Meaning | UI response |
|---|---|---|
| 6016 ParticipationClosed, 6018 DeadlineNotReached, 6032 SettlementDeadlinePassed | phase changed | refresh the phase from cluster time |
| 6017 CapacityExceeded, 6013 InsufficientParticipantFunds | quantity too large | lower the quantity or show the balance |
| 6023 AlreadyRedeemed, 6027 BenefitAlreadyClaimed, 6019 MarketAlreadyFinalized, 6020 MarketAlreadyExpired, 6021 GuaranteeNotActive | already done | refresh the account and hide the action |
| 6022 MarketNotTerminal, 6025 MarketNotExpired, 6041 MarketNotFinalized | action not available in this phase | hide the action |
| 3012 AccountNotInitialized | the wallet has no position in this market | show "no position" |
| 2015 ConstraintTokenOwner, 2014 ConstraintTokenMint | wrong token account | use the wallet's ATA for the market mint |
| 6033–6040, 6044 | oracle update rejected (CLI only) | refetch the Hermes update at `observation_start` |
| 1 (SPL Token) InsufficientFunds | not enough tokens | show the balance |

## 10. Protocol reference

**Instructions**

| Instruction | Signer | Effect |
|---|---|---|
| `create_market(params)` | creator | commits immutable terms and atomically funds R = 2·N·B into the guarantee vault (`expected_reserve` must equal R) |
| `acquire_sets(quantity)` | participant | pays quantity × C, records quantity YES + quantity NO (before the cutoff) |
| `finalize()` | anyone | settles from the authenticated first Pyth update in the window, before the deadline |
| `release_reserve()` | anyone | after finalization: returns `funded − claimed − released` to the creator's token account |
| `expire()` | anyone | at or after the deadline if not finalized: Expired, and the guarantee is Triggered |
| `redeem()` | holder | winning units × C (finalized) or (yes+no) × C/2 (expired) |
| `claim_benefit()` | holder | expired only: (yes+no) × B from the guarantee vault |
| `recover_excess_reserve()` | creator | expired only: withdraws `funded − released − 2·issued·B`, which no holder can ever claim |

**PDAs:** Market `["market", creator, market_id u64 LE]`. Guarantee `["guarantee", market]`. Position `["position", market, owner]`. Collateral vault `["collateral_vault", market]` (authority = Market). Guarantee vault `["guarantee_vault", market]` (authority = Guarantee). The two vaults have separate PDA authorities, so no single signer can move both.

**Accounts:** Market (390 bytes), Guarantee (131 bytes) and Position (115 bytes). Field lists are in the IDL. `market.settlement` stores the price-update account, price, conf, expo, publish_time, prev_publish_time, finalizer, finalized_at and finalized_slot.

**Timeline:** creation requires `now < cutoff ≤ observation_start < observation_end ≤ settlement_deadline`. Acquire requires `now < cutoff`, finalize requires `now < deadline`, and expire requires `now ≥ deadline` (all on the cluster clock).

**Oracle rules** (`finalize`, in order): owner = Pyth receiver plus discriminator (Anchor). Verification level Full (6033). Feed matches (6034). `observation_start ≤ publish_time ≤ observation_end` (6035/6036). `publish_time ≤ cluster clock + 30 s` (6044). `prev_publish_time < observation_start` (6037), which selects the unique first update at or after the window opens. Price > 0 (6038). Exponent in [−18, 0] (6039). `conf × 10000 ≤ max_confidence_bps × price` (6040). YES iff `price·10^expo ≥ threshold·10^threshold_expo`, using exact integer exponent alignment.

Why exactly one update qualifies, and how the 30 s bound was chosen: [ORACLE.md](ORACLE.md).

**Error codes:** 6000–6044 are stable and append-only. See `errors` in the IDL. 6044 `ObservationInFuture` was added with the upgrade.
