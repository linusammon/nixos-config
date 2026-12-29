import { Effect } from "effect"
import { snapshot, snapshotRef } from "../shared/clone.ts"
import { answered, type Prompts } from "./prompts.ts"
import type { Repos } from "./repos.ts"

export function createSync(prompts: Prompts, repos: Repos) {
  const allowed = new Set<string>()
  return {
    name: "request_sync",
    options: { codemode: false },
    description:
      "Ask the user for their uncommitted work: takes a snapshot of the saved files in their repository, ignored ones aside, " +
      "which you then fetch. Use it when they mention changes you cannot see. Call it again for newer changes.",
    input: {
      type: "object",
      properties: { repo: { type: "string", description: "Path of an added repository; leave out for the one you started in" } },
      additionalProperties: false,
    },
    execute: (input: unknown, context: { sessionID: string }) =>
      Effect.gen(function* () {
        const root = yield* prompts.findRoot(context.sessionID)
        const { clone, problem } = repos.pick(root, (input as { repo?: string }).repo)
        if (!clone) return { content: problem ?? "This folder is not a Git repository, so there is nothing to sync." }
        const key = `${root} ${clone.directory}`
        const answer = allowed.has(key)
          ? "session"
          : yield* prompts.prompt(context.sessionID, `Allow reading your uncommitted changes in ${clone.origin}`)
        if (!answered(answer)) return { content: "The user denied the sync." }
        if (answer === "session") allowed.add(key)
        try {
          snapshot(clone)
        } catch (error) {
          return { content: `Could not take a snapshot: ${(error as Error).message}` }
        }
        return {
          content:
            `In ${clone.work}, run git fetch origin ${snapshotRef}. FETCH_HEAD is the snapshot and FETCH_HEAD~ is their HEAD, ` +
            "so git diff FETCH_HEAD~ FETCH_HEAD shows what is uncommitted.",
        }
      }),
  }
}
