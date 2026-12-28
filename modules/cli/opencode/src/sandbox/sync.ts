import { Effect } from "effect"
import { snapshot, snapshotRef, type Clone } from "../shared/clone.ts"
import { answered, type Prompts } from "./prompts.ts"

export function createSync(prompts: Prompts, clone: Clone | undefined) {
  const allowed = new Set<string>()
  return {
    name: "request_sync",
    options: { codemode: false },
    description:
      "Ask the user for their uncommitted work: takes a snapshot of the saved files in their repository, ignored ones aside, " +
      "which you then fetch. Use it when they mention changes you cannot see. Call it again for newer changes.",
    input: { type: "object", properties: {}, additionalProperties: false },
    execute: (_input: unknown, context: { sessionID: string }) =>
      Effect.gen(function* () {
        if (!clone) return { content: "This folder is not a Git repository, so there is nothing to sync." }
        const root = yield* prompts.findRoot(context.sessionID)
        const answer = allowed.has(root)
          ? "session"
          : yield* prompts.prompt(context.sessionID, "Allow reading your uncommitted changes")
        if (!answered(answer)) return { content: "The user denied the sync." }
        if (answer === "session") allowed.add(root)
        try {
          snapshot(clone)
        } catch (error) {
          return { content: `Could not take a snapshot: ${(error as Error).message}` }
        }
        return {
          content:
            `Run git fetch origin ${snapshotRef}. FETCH_HEAD is the snapshot and FETCH_HEAD~ is their HEAD, ` +
            "so git diff FETCH_HEAD~ FETCH_HEAD shows what is uncommitted.",
        }
      }),
  }
}
