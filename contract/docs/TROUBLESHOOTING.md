# Troubleshooting

Every entry below is a failure actually hit while building this project.

| Symptom | Cause | Fix |
|---|---|---|
| `anchor build` complains about a CLI/crate version mismatch | Anchor CLI version differs from the pinned `anchor-lang` | Install Anchor CLI **1.2.0** exactly (`avm install 1.2.0 && avm use 1.2.0`). The crates are pinned `=1.2.0` |
| `pnpm test` fails at startup with TypeScript syntax errors under Node ≥ 22 | Node's built-in type stripping intercepts ts-mocha | The scripts set `NODE_OPTIONS=--no-experimental-strip-types`. Keep it when running mocha by hand |
| `ERR_PACKAGE_PATH_NOT_EXPORTED` from `rpc-websockets` when importing the Pyth receiver | a second, newer `@solana/web3.js` was pulled in | `package.json` pins `pnpm.overrides["@solana/web3.js"] = 1.98.4`. Reinstall with `pnpm install` |
| LiteSVM suite aborts with `std::bad_alloc` a few tests in | observed with Node 22 on Linux (GitHub Actions). The same suite passes on Node 24 | Use Node 24, as development and CI do |
| LiteSVM: `ELF error` / program fails to load | LiteSVM 0.8 cannot load SBPF v3 | `pnpm test` builds a v0 copy into `target/sbf-v0` (`pnpm build:test`). Don't point tests at `target/deploy` |
| Deploy: `Detected sbpf_version required by the executable which are not enabled` | v0, v1 or v2 binary on devnet (SIMD-0500) | Build v3: `pnpm build` |
| Deploy: `invalid file header` or `ELF error` with a v3 binary | solana-cli 3.1.x cannot parse v3 | Use an Agave 4.x CLI via `SOLANA_BIN` (see [DEPLOYMENT.md](DEPLOYMENT.md)) |
| `solana feature status` says v3 is inactive on devnet | the 3.1.x CLI doesn't know the 4.x feature gates | Query with an Agave 4.x CLI |
| Local validator: `Unsupported program id` for the v3 binary | the 3.1.x `solana-test-validator` cannot run v3 | Use LiteSVM tests locally and devnet for the deployed binary |
| Preflight: `program id mismatch keypair=…` | fresh clone: Anchor generated a random `target/deploy/covenant-keypair.json` | Expected for contributors. Deployers copy the real program keypair in (never commit it) |
| Hermes returns **401** | Hermes requires an API key | Put `PYTH_API_KEY` in `contract/.env` (copy `.env.example`). It is never printed or committed |
| `finalize` fails with `exceeded CUs meter` after the Pyth post succeeds | `tightComputeBudget` gives consumer instructions almost no CU | Pass `computeUnits: FINALIZE_COMPUTE_UNITS` with the finalize instruction (the CLI and verify scripts do) |
| `ObservationInFuture` (6044) right after the window opens | the update's `publish_time` is more than 30 s ahead of the cluster clock | Wait a few seconds and retry. The cluster clock catches up long before the deadline |
| `ObservationNotFirstInWindow` (6037) | a later update was posted | Refetch Hermes **at `observation_start`** (`getPriceUpdatesAtTimestamp`) |
| Verify script: websocket `429` / `confirmTransaction` hangs | public devnet RPC rate limits | The scripts confirm by HTTP polling. Use your own `RPC_URL` if it persists |
| `AccountNotInitialized` (3012) on claim or redeem | the wallet has no position in that market | Expected. Only holders can redeem or claim |
| `ConstraintTokenOwner` (2015) | the token account isn't owned by the signer (or by the creator, for release) | Use the owner's associated token account for the market mint |
| Phases look wrong in the UI | browser clock used instead of cluster time | Use `getBlockTime(getSlot())` with `marketPhase` |
