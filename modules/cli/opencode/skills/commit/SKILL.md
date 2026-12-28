---
name: commit
description: >
  Write or propose a git commit message: one terse Conventional Commits subject line.
  Use when proposing commit messages after a task, when the user asks to commit, asks for a
  commit message, or an amend/rebase message is needed. Only produces the message; the
  approval and safety rules in the global git rules still apply.
---

Write commit messages terse and exact. Subject line only. Why over what.

## Rules
- Format: `type(scope): subject`. Scope is optional if the project's convention omits it.
- Types: `feat`, `fix`, `refactor`, `perf`, `docs`, `test`, `chore`, `build`, `ci`, `style`, `revert`.
- Imperative mood: "add", "fix", "remove", not "added" or "adds".
- At most 50 characters when possible, hard cap 72. No trailing period.
- Subject only: no body, no description, no trailers, no issue references.
- Never write "this commit does X", "I", "we", "now" or "currently". The diff shows what changed.
- No AI mentions, no emoji. Match the project's capitalization after the colon.
- Propose one message per logical change. If the change fixes something in an unpushed commit, propose an amend instead (see the global git rules).

## Examples
- ❌ `feat: add a new endpoint to get user profile information from the database.`
- ✅ `feat(api): add user profile endpoint`
- ❌ `fixed the thing in zeditor`
- ✅ `fix(zeditor): drop escape dock-toggle bindings`

## Exceptions
A breaking change or a revert still gets a subject only, but mark it: `feat(api)!: rename orders route`, `revert: ...`. Ask the user if a body seems truly needed.

## Boundaries
Only produces the message as text. Never runs `git commit`, stages files or amends. Waiting for the user's approval is required by the global git rules.
