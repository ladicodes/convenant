#!/usr/bin/env bash
# Copies the generated IDL and TS types into sdk/idl so clients don't depend on target/.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p sdk/idl
cp target/idl/covenant.json sdk/idl/covenant.json
cp target/types/covenant.ts sdk/idl/covenant.ts
echo "IDL synced: $(node -p "require('./sdk/idl/covenant.json').address")"
