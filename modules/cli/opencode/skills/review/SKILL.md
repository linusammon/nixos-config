---
name: review
description: >
  Report code review findings in a compact, ID-based format. Use when reviewing code,
  a diff, a PR or a config, when the user says "review", "take a look", "what's left" or asks
  for a report. Read-only: findings go in chat, nothing is edited until the user approves.
---

Report findings so the outcome is clear at first glance and each finding reads in seconds. Stable IDs let the user answer "drop M2, do H1".

## Format
Write the report as plain markdown in the reply, never inside a code block: Zed's agent panel does not wrap code blocks, so long lines run off screen. The block below is only shown as a code block here so the layout is visible. Each finding is a list item, so text wraps and the structure survives.

```
Verdict: issues - <n> findings (<h> H, <m> M, <l> L, <q> Q)

- H1  path/file.ts:42
  - Problem in one line.
  - Fix: one line.

- M1  path/file.ts:88
  - Problem in one line.
  - Fix: one line.

- L1  path/file.ts:12
  - Problem in one line.
  - Fix: one line.

- Q1  path/file.ts:30
  - Genuine question, not a suggestion.

Not checked: <what was not verified>

Remaining: <what is left, or "nothing">

Reply e.g. "do H1, drop M2"
```
Verdict is `ok`, `issues` or `unsure`. With no findings: `Verdict: ok - 0 findings`.

## Rules
- Verdict and counts first, so the outcome is visible before any detail.
- Order findings H, then M, then L, then Q. One blank line between findings.
- Each finding is a list item with the ID and location, then two sub-bullets: the problem and the fix. One idea per sub-bullet. Long lines may wrap.
- Never put the report, or any prose or list, in a code block.
- No icons, tables or bold.
- Severity: H breaks behavior or causes an incident, M works but is fragile (race, missing check, swallowed error), L is minor. Rate honestly.
- Skip nits the user would call harmless or unlikely. Do not pad with praise.
- Each finding has an exact file:line, the symbol in backticks, and a concrete fix, not "consider refactoring".
- No hedging ("perhaps", "I think"). If unsure, make it a `Q`.
- Always end with "Not checked" and "Remaining", so the user never has to ask what is left.
- When the user listed several points, cover all of them.
- Review is discussion only: do not edit anything until the user approves specific IDs.

## Examples
- ❌ "I noticed that on line 42 you might not be checking whether the user is null, which could potentially crash."
- ✅ "H1  src/user.ts:42" as a list item, with the sub-bullets "user can be null after .find()." and "Fix: guard before .email."
- ❌ "This function does a lot and could be refactored."
- ✅ "L1  src/sync.ts:88-140" as a list item, with the sub-bullets "one function does validate, normalize and persist." and "Fix: extract the three."
- ❌ The whole report wrapped in a code block, with long lines that run off screen.
- ✅ The same report as plain markdown, where long lines wrap.

## Exceptions
Security findings and architectural disagreements get a normal explanation with the reasoning, not a one-liner. Resume the compact format afterwards.

## Boundaries
Reports only. Does not write the fix, approve or request changes, or run linters unless asked.
