#!/usr/bin/env bash
# Devnet deployment preflight. Read-only unless --execute is passed.
# The program keypair (target/deploy/covenant-keypair.json) and wallet stay local: never commit or share them.
set -euo pipefail
cd "$(dirname "$0")/.."

SO=target/deploy/covenant.so
PROGRAM_KEYPAIR=target/deploy/covenant-keypair.json
WALLET="${WALLET:-$HOME/.config/solana/id.json}"
URL=devnet

SOLANA="${SOLANA_BIN:-solana}"  # needs an Agave 4.x CLI: 3.1.x cannot parse SBPF v3 ELF files

fail() { echo "PREFLIGHT FAIL: $*" >&2; exit 1; }

[ -f "$SO" ] || fail "missing $SO (run: pnpm build)"
[ -f "$PROGRAM_KEYPAIR" ] || fail "missing $PROGRAM_KEYPAIR"
PROGRAM_ID=$(solana-keygen pubkey "$PROGRAM_KEYPAIR")
DECLARED=$(grep -oE 'declare_id!\("[^"]+"\)' programs/covenant/src/lib.rs | cut -d'"' -f2)
IDL_ID=$(node -p "require('./sdk/idl/covenant.json').address")
[ "$PROGRAM_ID" = "$DECLARED" ] && [ "$PROGRAM_ID" = "$IDL_ID" ] || fail "program id mismatch keypair=$PROGRAM_ID declare_id=$DECLARED idl=$IDL_ID"

EFLAGS=$(python3 -c "import struct;print(struct.unpack('<I',open('$SO','rb').read(64)[48:52])[0])")
[ "$EFLAGS" = "3" ] || fail "binary is SBPF v$EFLAGS; build with: pnpm build (anchor build --arch v3)"
# SBPF v3: devnet (Agave 4.5, Dec 2026) rejects v0 and v2 deploys (SIMD-0500). LiteSVM tests use a v0 build of the same source.

DEPLOYER=$(solana-keygen pubkey "$WALLET")
BAL=$(solana balance "$DEPLOYER" -u $URL | awk '{print $1}')
SIZE=$(stat -f%z "$SO" 2>/dev/null || stat -c%s "$SO")
RENT=$(solana rent "$SIZE" -u $URL | awk '/Rent-exempt minimum/{print $3}')
EXISTING=$("$SOLANA" program show "$PROGRAM_ID" -u $URL 2>&1 || true)

echo "program id        : $PROGRAM_ID"
echo "binary            : $SO ($SIZE bytes, SBPF v$EFLAGS, sha256 $(shasum -a 256 $SO | cut -c1-16)...)"
echo "cluster version   : $("$SOLANA" cluster-version -u $URL) (cli: $("$SOLANA" --version | cut -d' ' -f2))"
echo "deployer/upgrade  : $DEPLOYER (balance $BAL SOL; program-data rent ~$RENT SOL; peak ~2x incl. temporary buffer)"
if echo "$EXISTING" | grep -q "Authority"; then
  echo "existing program  : yes, authority $(echo "$EXISTING" | awk '/Authority/{print $2}') (deploy = upgrade)"
else
  echo "existing program  : no (fresh deploy)"
fi
python3 -c "import sys;sys.exit(0 if float('$BAL') > float('$RENT')*2.2 else 1)" || fail "insufficient balance"

CMD=("$SOLANA" program deploy "$SO" --program-id "$PROGRAM_KEYPAIR" --upgrade-authority "$WALLET" --keypair "$WALLET" -u $URL)
echo "deploy command    : ${CMD[*]}"
if [ "${1:-}" = "--execute" ]; then
  "${CMD[@]}"
  "$SOLANA" program show "$PROGRAM_ID" -u $URL
else
  echo "PREFLIGHT OK (dry run). Re-run with --execute after approval."
fi
