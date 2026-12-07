# Deployment and upgrades (devnet)

The program is deployed **upgradeable** at `HnXMqxFnn5NLACF7RWckLhw84kiAnrQ1ZHVdHoMGhdL6`, with upgrade authority `EmxaQmLrYPdsmLzh1cCJ92muz6DCr5LeZ48ZWqsFU51X`. Only the deployer needs this document. Frontends need only the program ID and IDL.

## Requirements

- **SBPF v3 binary.** Devnet (Agave 4.5) rejects v0, v1 and v2 deployments (SIMD-0500). `pnpm build` runs `anchor build --arch v3`.
- **An Agave 4.x CLI for deploys.** solana-cli 3.1.x cannot parse v3 ELFs ("invalid file header"). Download an official release from https://github.com/anza-xyz/agave/releases, verify its SHA-256 against the release page, and pass its path with `SOLANA_BIN`. You don't need to change your default `solana` install.
- **Keys** (never commit or share them; both are git-ignored):
  - the upgrade-authority wallet (default `~/.config/solana/id.json`, or `WALLET`)
  - `target/deploy/covenant-keypair.json`, which must match `declare_id!`. A fresh clone generates a random one. Copy the real one over before deploying, or the preflight refuses to run.
- **Balance:** at least 2.2 × the ProgramData rent (about 0.92 SOL for 357 KB). The temporary buffer is refunded after a successful deploy.

## Deploy or upgrade

```bash
pnpm build                                                    # v3 binary + IDL sync
SOLANA_BIN=<agave-4.x>/bin/solana ./scripts/deploy-devnet.sh            # read-only preflight
SOLANA_BIN=<agave-4.x>/bin/solana ./scripts/deploy-devnet.sh --execute  # deploy, or upgrade in place
pnpm verify:deployed                                          # on-chain bytes == local build
```

The preflight checks that the keypair, `declare_id!` and the IDL all name the same program ID. It also checks that the binary is SBPF v3, that the balance is sufficient, and whether the program already exists (in which case deploy means upgrade). An upgrade keeps the program ID and all market accounts. If the new binary is larger, the CLI extends ProgramData automatically.

After an upgrade that changes the interface, re-copy `sdk/` (including `sdk/idl/`) into any frontend. Error codes are append-only, and account layouts must not change for existing markets.

## Interrupted deploys

A failed deploy can leave a buffer account holding rent. The CLI prints a recovery seed phrase for it. Treat that phrase as a secret and don't paste it into issues or docs.

```bash
$SOLANA_BIN program show --buffers -u devnet        # list buffers owned by your wallet
$SOLANA_BIN program close <BUFFER_ADDRESS> -u devnet  # reclaim the rent
```

## Upgrade authority

While the authority exists, it can replace all program logic, including the vault rules. Users must trust its holder. To make the program immutable (irreversible, and it also prevents bug fixes):

```bash
$SOLANA_BIN program set-upgrade-authority HnXMqxFnn5NLACF7RWckLhw84kiAnrQ1ZHVdHoMGhdL6 --final -u devnet
```

## History

| Date | Change | Transaction |
|---|---|---|
| 2026-12-07 | Initial deploy (SBPF v3, slot 530527040) | [FRs6oaG2…](https://explorer.solana.com/tx/FRs6oaG2gpiwQx5fvpvEix1wpneFREfCyvjyegeBAv6i647hYdMmCMV3GFw8A3WBqoiCTyZ8D8zRi9dCCVjTa9X?cluster=devnet) |
| 2026-12-07 | Upgrade: oracle clock-skew bound, error 6044 (slot 530535845, sha256 `94d1bc97…`) | [52T7Wei2…](https://explorer.solana.com/tx/52T7Wei2yrusUHUUSrvVy1ZXtBN4dHv9Q2Q5Dva3Wwg9XtXwdFQob9CGgd3g26WKoScGsZjk2scnZpBisPkjstEa?cluster=devnet) |
