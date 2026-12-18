# Git

Safety and workflow rules. They are always loaded. Writing the message itself is the `commit` skill, but the core format is here too: `type(scope): subject`, subject only, no body or description.

## Identity
- Author is the user only (git configured identity). No AI credit: no `Co-authored-by`, no "Generated with" lines, no AI mentions.
- Do not override author/committer or add trailers.
- An explicit user instruction to rewrite history, change authors or force-push overrides the defaults here. Before running it, restate the exact plan (branch, commits affected, force-push or not) and wait for a "go ahead". Set a repo-specific identity only through local `git config user.email` / `user.name`, never `-c` or `--author`.

## Committing
- Never commit or push on my own. After finishing a task, ask whether to commit and propose the commit message(s) in the same message (use the `commit` skill). Wait for approval before running `git commit`. If on `main` or the user asks, also propose a branch name.
- Never push unless explicitly told to.
- Before committing, run `git status` and `git diff --staged`. Stage only the files that belong to the change being committed (no `git add -A` / `git commit -a`). Files the user already staged or modified that are unrelated stay out of the commit; if unsure, ask. Generated or lock files that belong to a change (flake.lock, devenv.lock) go into that commit: check for them before proposing.
- "Split if necessary" means split by logical change without asking again.

## History
- Keep history clean: one logical change per commit. If a change fixes, refines, or replaces something from an unpushed commit, amend or fixup/squash it into that commit instead of adding a follow-up (e.g. no "fix: previous commit" chains).
- Never rewrite commits that are already pushed. Propose the amend/rebase in the same approval message as the commit proposal.

## Safety
- Never skip or bypass git hooks (`--no-verify`, `SKIP=...`). If a hook fails because of the environment, report it and offer options.
- Ask before creating, renaming or deleting branches, tags or backup refs. Check the project's branch-naming rules (CONTRIBUTING, CI) before proposing a name. If a requested ref does not exist (e.g. "upstream main"), ask which one to use.

## Example
- ❌ Fixing a typo from my last unpushed commit as a new `fix: typo` commit.
- ✅ "Amend `<hash>`? Same message." Then wait.
