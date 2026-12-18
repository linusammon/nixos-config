# Tools

What to do when a tool is missing.

## Rules
- If a tool is not installed, first use the project's environment (`nix develop`, devenv, direnv). Otherwise use `nix run nixpkgs#<pkg> -- <args>` or `nix shell nixpkgs#<pkg> -c <cmd>`. Never install globally or use other package managers.
- Do this immediately. Do not stop at "tool not found" or leave a check undone. On WSL or mixed setups, make sure the binary on PATH is the Linux one, not a Windows one.
- The command name may differ from the package attribute: look it up with `nix search nixpkgs <name>` (or `nix-locate`) before guessing.
- Unfree packages need `NIXPKGS_ALLOW_UNFREE=1` and `--impure`; ask before using them.
- If it still fails, say so and ask; do not retry in a loop.

## Example
- ❌ "Node is not in PATH, so I can't run the typecheck."
- ✅ `nix shell nixpkgs#nodejs -c npx tsc --noEmit`
