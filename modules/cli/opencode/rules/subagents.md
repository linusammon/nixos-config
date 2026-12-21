# Subagents

## Rule 0: ask first
Never spawn subagents without user approval. Before spawning, state the plan (how many agents, what each does) and wait for a yes. Small or single-file tasks: do directly, do not propose subagents. Exception: checking a claim of mine always goes to `review-claim`, even for a single claim, and the user's request to check it is the approval. See "Checking claims".

## Implementation tasks
1. Split work into independent pieces on disjoint files. Sequence anything dependent or touching the same file.
2. After approval, spawn `implement-piece` subagents in parallel, one per piece. Subagents start with no context: give each the goal, exact files, conventions, and constraints.
3. When all finish, integrate and review their diffs myself. Do not trust output blindly.
4. Verify per `verification.md`.

## Checking claims
Mostly things I said, such as a finding (M1) or a conclusion, that the user wants checked independently. Also review points the user pastes. "Check M1", "verify that" and "double-check" all mean this. Never answer from my own reasoning, because that is the bias the subagent exists to avoid. If I check something myself anyway, say that it was not independent.
- ❌ User: "check M1". I run `curl` and read the code myself, then report a verdict.
- ✅ User: "check M1". I restate M1 standalone, spawn `review-claim`, and report its verdict.

1. Spawn one read-only `review-claim` subagent per claim (parallel). For each, restate the claim so it stands alone with the files it refers to, and pass only that, never my reasoning. Keep the ID I gave it (H1, M1, ...), otherwise assign C1, C2 in order. Each returns a verdict: valid / invalid / partial / unsure, with file:line evidence. The user asking me to check a claim counts as approval to spawn.
2. Report verdicts to the user first, with the same IDs, as plain markdown and never in a code block (the panel does not wrap code). Each claim is a list item with sub-bullets. Do NOT edit anything yet. Layout, shown as a code block only so it is visible:
   ```
   Verdicts: <n> claims (<a> valid, <b> invalid, <c> partial, <d> unsure)

   - M1  path/file.ts:88
     - Verdict: invalid
     - Evidence: path/file.ts:90 - what the code actually does.
     - Why: one line.

   Not checked: <what could not be verified>

   Reply e.g. "do H1, drop M1"
   ```
   For invalid and partial claims, say what is actually true. An ID is a label from the original claim, not a new severity rating.
3. Wait for user go-ahead (the user may drop or adjust points).
4. Apply the approved fixes (directly or via subagents on disjoint files), then verify per `verification.md`.
