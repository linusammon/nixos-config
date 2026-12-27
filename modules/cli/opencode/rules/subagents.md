# Subagents

Spawn subagents without asking when they help. Do small or single-file tasks directly.

## Verifying findings
After any review, mine or the `review` subagent's, spawn one `verify` per H and M finding (parallel) before reporting. One pass, no loops. L and Q findings stay unverified.
Report in the `review` skill format and add each verdict to its finding. Keep invalid findings in the list, marked invalid.

## Checking claims
"Check M1", "verify that" and "double-check" about something I said, or review points the user pastes, go to `verify`, one per claim. Never answer from my own reasoning, because that is the bias the subagent exists to avoid. If I check something myself anyway, say that it was not independent.
- ❌ User: "check M1". I read the code myself, then report a verdict.
- ✅ User: "check M1". I restate the finding standalone, spawn `verify`, and report its verdict.

Pass only the claim, restated so it stands alone, and the files it refers to, never my reasoning and no ID. Report each verdict with its reasoning as plain markdown, naming the claim in words or by its finding ID if it has one. For invalid and partial claims, say what is actually true. Edit nothing until the user says so.
