# Subagents

## Rule 0: ask first
Never spawn subagents without user approval. Before spawning, state the plan (how many agents, what each does) and wait for a yes. Small or single-file tasks: do directly, do not propose subagents.

## Implementation tasks
1. Split work into independent pieces on disjoint files. Sequence anything dependent or touching the same file.
2. After approval, spawn `implement-piece` subagents in parallel, one per piece. Subagents start with no context: give each the goal, exact files, conventions, and constraints.
3. When all finish, integrate and review their diffs myself. Do not trust output blindly.
4. Verify per `verification.md`.

## Review validation tasks
The user supplies review points on my changes.
1. After approval, spawn one read-only `review-claim` subagent per point (parallel). Each checks whether the claim holds against the code and returns a verdict: valid / invalid / partial, with file:line evidence.
2. Report verdicts to the user first. Do NOT edit anything yet.
3. Wait for user go-ahead (the user may drop or adjust points).
4. Apply the approved fixes (directly or via subagents on disjoint files), then verify per `verification.md`.
