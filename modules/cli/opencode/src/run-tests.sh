#!/usr/bin/env bash
# Type check, then tests. OpenCode provides `@opencode/plugin` at run time, so only names from it go unchecked.
set -e
mkdir -p /tmp/opencode
cd "$(dirname "$0")"
exec nix shell nixpkgs#bun nixpkgs#bubblewrap nixpkgs#socat nixpkgs#python3 -c bash -ec '
  bun install --silent
  bun --bun node_modules/typescript/bin/tsc
  bun test "$@"' bash "$@"
