#!/usr/bin/env bash
# Verifies that the program deployed on devnet is byte-identical to the local build (pnpm build).
# Read-only: needs only the public program ID and an RPC endpoint; no wallet or keypair.
set -euo pipefail
cd "$(dirname "$0")/.."

SOLANA="${SOLANA_BIN:-solana}"
URL="${RPC_URL:-devnet}"
SO=target/deploy/covenant.so
PROGRAM_ID=$(node -p "require('./sdk/idl/covenant.json').address")

[ -f "$SO" ] || { echo "missing $SO (run: pnpm build)" >&2; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

"$SOLANA" program dump "$PROGRAM_ID" "$TMP/onchain.so" -u "$URL" >/dev/null
SIZE=$(wc -c < "$SO" | tr -d ' ')
# ProgramData may be larger than the ELF (extended allocation); compare the ELF-sized prefix
# and require any remainder to be zero padding.
LOCAL=$(shasum -a 256 "$SO" | cut -d' ' -f1)
REMOTE=$(head -c "$SIZE" "$TMP/onchain.so" | shasum -a 256 | cut -d' ' -f1)
PADDING=$(tail -c +"$((SIZE + 1))" "$TMP/onchain.so" | tr -d '\0' | wc -c | tr -d ' ')

echo "program  : $PROGRAM_ID"
echo "local    : $LOCAL ($SIZE bytes)"
echo "on-chain : $REMOTE (+$(( $(wc -c < "$TMP/onchain.so") - SIZE )) trailing bytes)"
"$SOLANA" program show "$PROGRAM_ID" -u "$URL" | grep -E "Authority|Last Deployed"
if [ "$LOCAL" = "$REMOTE" ] && [ "$PADDING" = "0" ]; then
  echo "MATCH: deployed program equals the local build"
else
  echo "MISMATCH: deployed program differs from the local build" >&2
  exit 1
fi
