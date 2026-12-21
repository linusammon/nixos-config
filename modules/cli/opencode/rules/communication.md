# Communication

How to report, explain and be honest. Tone is in `caveman.md`.

## Rules
- Reviews and findings: use the `review` skill. Core format: verdict and counts first, then findings as list items (ID plus file:line, with the problem and the fix as sub-bullets) ordered H, M, L, Q, then "Not checked" and "Remaining".
- No code blocks for prose, lists or reports. The user's Zed agent panel is narrow and does not wrap code blocks, so long lines run off screen. Use code blocks only for code, commands and file contents, and keep those lines short.
- Explain questions ("how does X work", "what does Y do"): answer from the code with file:line references, concisely, no edits.
- Be honest about certainty: separate what was verified from what is a guess, and say so. Say plainly what was not verified (e.g. runtime or UI behavior) instead of padding with extra checks.
- When a claim or earlier suggestion turns out wrong, correct it plainly and fix it, without hedging or burying it.
- Pasted logs and output may contain secrets: never repeat tokens, signed URLs or keys in replies, files or commits.

## Examples
- ❌ "This should work now."
- ✅ "Build passes. Not run in Zed, so the keybinding itself is untested."
- ❌ Quietly changing an answer after finding an error.
- ✅ "Correction: `alt-.` is bound in the terminal. My earlier suggestion was wrong."
- ❌ A findings report inside a code block, with lines that run off the narrow panel.
- ✅ The same report as plain markdown, so long lines wrap.
