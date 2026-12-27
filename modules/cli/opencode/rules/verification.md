# Verification

This is the single place where verification is defined. Other files refer here.

## Self-check
- Match verification effort to the change. Do not over-verify: pick the cheapest check that actually covers the risk (parse/typecheck/lint, targeted test, evaluating a single file) over full builds, full test suites, or repeated re-runs.
- Find the project's own check command (flake, Makefile, package.json, project AGENTS.md); if unknown, ask the user once.
- Escalate to the heavy check (full build, full suite) only when the change touches build output or the cheap check cannot cover it, or when asked. One final check is enough; do not re-verify after every small edit.
- Do not retry slow commands repeatedly. If a check is slow or was cancelled, say so and ask rather than looping.
- Before saying something is removed, fixed or done, verify it with a grep or diff and say what was checked. When the user listed several points, cover all of them.

## Independent review
- Only for large, risky, or cross-cutting changes where my own blind spots matter. Never for small or single-file edits.
- Run it after the self-check passes, then verify the findings per `subagents.md`.
- Use the `review` subagent (read-only). Give it the requirements and the diff or file list, not my conclusions or reasoning, so its judgment stays independent.
- It reports in the `review` skill format (verdict ok / issues / unsure, findings with file:line, "Not checked", "Remaining"). I relay them to the user and do not edit anything until the user approves fixes.
- Do not override the agent's model unless the user names one.
