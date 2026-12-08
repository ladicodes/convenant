# Covenant: frontend integration guide

Covenant is deployed on Solana **devnet**. Both settlement lifecycles (promise kept and promise broken) have been verified there against the deployed binary, using genuine authenticated Pyth data. A frontend needs only a wallet and an RPC connection: there is no backend, database or API key.

Paths below are relative to `contract/`.

## 1. Deployment facts

| | |
|---|---|
| Program ID | [`HnXMqxFnn5NLACF7RWckLhw84kiAnrQ1ZHVdHoMGhdL6`](https://explorer.solana.com/address/HnXMqxFnn5NLACF7RWckLhw84kiAnrQ1ZHVdHoMGhdL6?cluster=devnet) |
| Cluster | devnet, RPC `https://api.devnet.solana.com`, commitment `confirmed` |
| Test token (collateral) | [`DizfqNmqAjzCBkREh3WAwmUAc9JUAYntQJGZo5gQHCyX`](https://explorer.solana.com/address/DizfqNmqAjzCBkREh3WAwmUAc9JUAYntQJGZo5gQHCyX?cluster=devnet): **6 decimals** (1 token = 1,000,000 base units), no freeze authority, worthless test token |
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

const MINT = new PublicKey("DizfqNmqAjzCBkREh3WAwmUAc9JUAYntQJGZo5gQHCyX");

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
- **Demo tokens:** only the mint authority (the deployer) can mint. There is deliberately no public faucet or minting instruction. Ask the deployer to run `spl-token create-account DizfqNmqAjzCBkREh3WAwmUAc9JUAYntQJGZo5gQHCyX --owner <WALLET> -u devnet` (if the wallet has no token account yet) and then `spl-token mint DizfqNmqAjzCBkREh3WAwmUAc9JUAYntQJGZo5gQHCyX 100 --recipient-owner <WALLET> -u devnet`, or have a holder transfer tokens.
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
pnpm verify:timely --mint=DizfqNmqAjzCBkREh3WAwmUAc9JUAYntQJGZo5gQHCyX   # promise kept (needs PYTH_API_KEY), ~2 min
pnpm verify:expiry --mint=DizfqNmqAjzCBkREh3WAwmUAc9JUAYntQJGZo5gQHCyX   # promise broken, ~2 min
```

To drive a market from the UI instead, create a short market with the CLI and let users act in the browser:

```bash
pnpm cli create-market DizfqNmqAjzCBkREh3WAwmUAc9JUAYntQJGZo5gQHCyX 42 --cutoff-in=300 --buffer=30 --window=60 --deadline-after-start=300
# users acquire in the UI before the cutoff, then either:
pnpm cli finalize <creator> 42      # promise kept: UI shows FINALIZED → redeem; anyone can release the reserve
# ...or do nothing until the deadline: UI shows EXPIRABLE → expire, then redeem + claim
pnpm cli status <creator> 42        # balances, phase, recoverable reserve
```

## 8. Confirmed devnet transactions

All transactions below ran against the current deployed binary on 2026-12-07. Rejected rows are intentional attacks that failed on-chain. Full data: `docs/devnet-timely-evidence.json` and `docs/devnet-expiry-evidence.json`.

### Promise kept: authenticated Pyth settlement (`pnpm verify:timely`)

| Step | Result | Transaction |
|---|---|---|
| fund ephemeral participant + third party with SOL | confirmed | [`rKaemZoWVLP7…`](https://explorer.solana.com/tx/rKaemZoWVLP7cZVfyiQNa9NdmfTxdL1StRPWCtDqEeLd9Key7D7qRB1MtPgQMdjUSNaJt8weGAT6dn5ooy5StF8?cluster=devnet) |
| create_market: creator funds 20-token guarantee | confirmed | [`3GJBLhj8Yo5Q…`](https://explorer.solana.com/tx/3GJBLhj8Yo5QZs1xtxDEabiRL2Msmj9win9WBgKKdkNzy81pKGgJQDzJWVqpjyzodQGmrvTzwaQ2wvcqPPB8VLkC?cluster=devnet) |
| acquire_sets: participant buys 10 complete sets | confirmed | [`kMUgAvs8ZQV9…`](https://explorer.solana.com/tx/kMUgAvs8ZQV9LAgEeE7UCwFJvwD71zL39tiqH9A5ZgAUif9hrWEtYtRvHyrhYHTy8jYTrAxzNJidkWGJtN1MfKX?cluster=devnet) |
| release_reserve before finalization (attack) | rejected: MarketNotFinalized (6041) | [`EXVL9yxTzfx9…`](https://explorer.solana.com/tx/EXVL9yxTzfx9pwe63HSsUJPcMQmy6S2SdzxeeWwtNE9w6qJBFkVKSJRNYwAp4dngWYrnPLSBY1UcqbeTjYqPvdM?cluster=devnet) |
| finalize with a genuine later in-window update (attack: not first): pyth receiver posts/verifies VAA (1/1) | confirmed | [`49vFbYfjKLNe…`](https://explorer.solana.com/tx/49vFbYfjKLNeB1wpjkuZRqWv1ymrtqbF29p6GtxM4NmiCh6njUWQYy9htSc5UM48diSmVqRFKhLGPfrkdzkARkCC?cluster=devnet) |
| finalize with a genuine later in-window update (attack: not first) | rejected: ObservationNotFirstInWindow (6037) | [`kVGakk4qzebV…`](https://explorer.solana.com/tx/kVGakk4qzebVWKxMHF8anwEzu53EHMs2andtz7tEmd6zho1gghsBazngUbbwq7jPkXjL1rvtYFH7tS8AN3tKzqc?cluster=devnet) |
| finalize: third party posts first update at observation_start and settles: pyth receiver posts/verifies VAA (1/1) | confirmed | [`fSg6CZcDL9XL…`](https://explorer.solana.com/tx/fSg6CZcDL9XL2Cbsz3fRTCu1SM72DuDX8FdcSjvemievqywvCfgYrAtai6yff38eYSnnDp6bxjmjqxEpJuEM9Wb?cluster=devnet) |
| finalize: third party posts first update at observation_start and settles | confirmed | [`3qUPLKk3gY7Q…`](https://explorer.solana.com/tx/3qUPLKk3gY7QxBHnCcVHaobhqLqLuNgoRt8bKBmhtSU1bcjE4FvftdnfNEujLxL7qizncgJXmnR7e8Vy5rDSdtE1?cluster=devnet) |
| duplicate finalize (attack) | rejected: MarketAlreadyFinalized (6019) | [`4jKmkWxRVDZW…`](https://explorer.solana.com/tx/4jKmkWxRVDZWbphjHUiKgMkJGRyPvb2Upv6brT7uzzS7GgFH73YPzrBiNzqFjL3DCVRyLEj3nmvUV8bE89wRXMkA?cluster=devnet) |
| claim_benefit after timely settlement (attack: promise kept) | rejected: MarketNotExpired (6025) | [`3vBVrLzTttk8…`](https://explorer.solana.com/tx/3vBVrLzTttk8bXXggGDDPMMboDnv1og96uFPoexgCuL3n7raikzsMNjnQny1MXE4Ajmip2WnYQHkZy4dogi6HQxe?cluster=devnet) |
| expire a finalized market (attack) | rejected: MarketAlreadyFinalized (6019) | [`3hBkhwBUr9M5…`](https://explorer.solana.com/tx/3hBkhwBUr9M5m7u5L94XBB5zXw6GuZfqKRaghvsLRr2c4VFBj65dorwn17hB3HPSELkCUJKdbhtTvYgKA4ErL7bQ?cluster=devnet) |
| release_reserve redirected to a non-creator account (attack) | rejected: ConstraintTokenOwner (2015) | [`2ccSNPXynsER…`](https://explorer.solana.com/tx/2ccSNPXynsERhkGMy17ThVXAKxYUr21LAUWEPzK1Fx7TdrgCrcJvEWxBDFeQheqMjAPBTuQFzHBL4ViWDLXrdCKr?cluster=devnet) |
| release_reserve: permissionless, reserve returns to creator | confirmed | [`2kivQkgp4QSG…`](https://explorer.solana.com/tx/2kivQkgp4QSGQgkkTLmc5gVtNiMCr1EHEj97vAL2nE6yTdaBGyroTXwpeyVpiCwCcL5qDMULhxJru9PdPN8S2zjg?cluster=devnet) |
| duplicate release_reserve (attack) | rejected: GuaranteeNotActive (6021) | [`qwb5gLHByCzp…`](https://explorer.solana.com/tx/qwb5gLHByCzpNrHT8SccwZFvGjZEdzzXJ82Qvy3VgLcMwJiyhtay8H7eBiYazRR7zAudJ5gs5GFwobxUKKMJc9f?cluster=devnet) |
| redeem: participant collects winning units x C | confirmed | [`3MR3ntYouMLc…`](https://explorer.solana.com/tx/3MR3ntYouMLcpU5MsjR1YpoRRSJVEoHWjSD67YKEhLJ491gndfoJZr79AGmfUHXEuWNb9FFQqSfuGMYzKGamFoQC?cluster=devnet) |
| duplicate redeem (attack) | rejected: AlreadyRedeemed (6023) | [`5mU6SBEtxzNp…`](https://explorer.solana.com/tx/5mU6SBEtxzNpxzkxmzNyQDb4CS6nua78a6VjELhvBrrWHwnkTcS3fYDQzoYHRqfgSm27wLmGnHDG8D6jVU7AK3ym?cluster=devnet) |

Market `Cwmi8K9tth5oW3kZiVSpzNjGjzPMU77Xx8VwgerUQUCB`. Threshold 60.25 USD, set from the live price at creation. First update at `observation_start` 1796664467: price 60.24081866 USD (prev_publish_time 1796664466), so the outcome is **NO**. Price-update evidence account `9DdyexJ96Mmf3xKKousoT86XNvqyUHdNTVrCUu1MQyGo` (receiver-owned, fully verified). A genuine later update (publish 1796664477, prev 1796664476) was rejected as not first. Finalized at cluster time 1796664493, before the deadline 1796665067, by an unrelated third party.

Balances: creator 1158.00 → 1158.00 (reserve of 20 returned in full). Participant 100.00 → 100.00 (paid 10, redeemed 10). Third party unchanged. Both vaults end at 0. All 18 checks in the evidence file are `true`.


### Promise broken: deadline missed (`pnpm verify:expiry`)

| Step | Result | Transaction |
|---|---|---|
| fund ephemeral participant + stranger with SOL | confirmed | [`oMxboPsHr3zm…`](https://explorer.solana.com/tx/oMxboPsHr3zmbT9kDsckeeGp4F4gvcP4xFDRpGuyPexQTZ47VNRngwZEu7yjR1RgFRJx6Ff7iay5vSRmk3bnbcm?cluster=devnet) |
| create_market: creator funds 20-token guarantee | confirmed | [`yAyEE6uXoqWU…`](https://explorer.solana.com/tx/yAyEE6uXoqWUqqRSdFBVrSg5Tf4XhB7dHJf8wXvjcAASADwG6HHUjZd5Bf1B9f7kyVAN9LjhPKKo4fmnjcLq8Vk?cluster=devnet) |
| acquire_sets: participant buys 10 complete sets | confirmed | [`5RCSThftUtLK…`](https://explorer.solana.com/tx/5RCSThftUtLKWu5tCj6RG8qWFwfYZE7BRidjFYuZxQTAqRBKVXnZUA6RVgjwyMbCwtph9WizHgZDhPGvaeNuEBa4?cluster=devnet) |
| expire before deadline (attack) | rejected: DeadlineNotReached (6018) | [`4v2v1RGwikgs…`](https://explorer.solana.com/tx/4v2v1RGwikgs78VWnXpeHopdg6idtWMJbm58r2Fmg3bMRcjGQjdFRknKqAeEzSyz9BX4gawtaxnGoJdo8NPvErw9?cluster=devnet) |
| expire: permissionless, by an unrelated stranger | confirmed | [`2KnyrBv9Yzbs…`](https://explorer.solana.com/tx/2KnyrBv9YzbsGBvdc2fcUcSdj5j9T2rzkE77ZDoqMASuYEubgXihUEQrka4hRhc4ah4vvFHodXDAgT1TF3ucWAJo?cluster=devnet) |
| recover_excess_reserve signed by non-creator (attack) | rejected: ConstraintHasOne (2001) | [`5fqjESeNy1KN…`](https://explorer.solana.com/tx/5fqjESeNy1KNRxxc4vmmwES2j1tc4Qp2H8UZqNYZvASMbYvCGcniZcjTi5W5BxHjnwWm9f31bA4P4HFWAX4zVE2b?cluster=devnet) |
| direct SPL transfer out of guarantee vault by creator (attack) | rejected: TokenOwnerMismatch (4) | [`BdKdWtBmhT1f…`](https://explorer.solana.com/tx/BdKdWtBmhT1fY4YP9ozJYnKMN8s6ZB1nCEx1SXukCE8NmaFZJUniLuzEnqDTgusnBhZMoVe8M91VBAfuxiMxqvC?cluster=devnet) |
| claim_benefit by stranger with no position (attack) | rejected: AccountNotInitialized (3012) | [`pthzkkK7ZkCx…`](https://explorer.solana.com/tx/pthzkkK7ZkCxewT39q9et478MN42pNEibBK81enXELig3La9SpXYWvnYyzJ4MqMZHEucRTFpQUY6Z8fg4r5ZYst?cluster=devnet) |
| recover_excess_reserve: creator takes only unallocated reserve | confirmed | [`5KDQdKED2m6H…`](https://explorer.solana.com/tx/5KDQdKED2m6HVRjqfNkw4skQaZcs8ku6pFm88ZsW5Tjhg7CwUGDajrKZvQnooiLKYpa61fXgWWMfmA2KXLwugCac?cluster=devnet) |
| redeem: participant underlying refund | confirmed | [`LJkxANAeDrG3…`](https://explorer.solana.com/tx/LJkxANAeDrG3AUHpPNwp9w2qUCPSLz6HHptvc1JugRUjyi6ETYCmYipNrrvtYWQfYARYtX92iBAftgbua8TeVzj?cluster=devnet) |
| claim_benefit: participant deadline compensation | confirmed | [`5weZLgxo58pb…`](https://explorer.solana.com/tx/5weZLgxo58pbxuSXQVbaDcia7mLbjDwJrGiDupdK4R5bdCmivBVd9uetkqrRcCNQrABUDR5cxLnmXSvojKMseTii?cluster=devnet) |
| duplicate claim_benefit (attack) | rejected: BenefitAlreadyClaimed (6027) | [`3gPZmeiW7xAF…`](https://explorer.solana.com/tx/3gPZmeiW7xAFcEZfAAAZQRpwCBoZSAyEtkrZRndUdi1siH2LoFud1AJaBEbwiwt1BfntrMRLT7EK1JbghjgEhYDA?cluster=devnet) |
| duplicate redeem (attack) | rejected: AlreadyRedeemed (6023) | [`52eF3Lv3HPBX…`](https://explorer.solana.com/tx/52eF3Lv3HPBX33ED2UaBA7zW4zRKKAXTq8yZbeqPy21KiXDA6RAn3eRSSX88XpZo9UoJB91GvDwKd1utphnGtAFH?cluster=devnet) |
| duplicate recover_excess_reserve (attack) | rejected: NoExcessReserve (6042) | [`5rvf1cA6AoAQ…`](https://explorer.solana.com/tx/5rvf1cA6AoAQ9bATf4jATA6Um2Vk3YLrrx3FeFgYPZWjjQ4S8dKEHEW3tD7LHZiWUZyGo5YMbeusY62XwqfvKqsN?cluster=devnet) |

Market `8LgSGAP4Ad4oVikoVm2HHoFn13zZLm2hV8koHqDvSPwF`. Balances: creator 2158.00 → 2156.00 (net cost 2.00 = compensation paid). Participant 100.00 → 102.00 (refund 10.00 + compensation 2.00 − 10 paid in). The creator recovered exactly 18.00 = 20 − 2.00 outstanding liability. Both vaults end at 0. All 12 checks in the evidence file are `true`.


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
