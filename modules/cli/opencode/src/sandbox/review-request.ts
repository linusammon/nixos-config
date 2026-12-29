import type { Context } from "@opencode/plugin/effect/plugin"
import { Effect } from "effect"
import { spawnSync } from "node:child_process"
import { closeSync, openSync, renameSync, rmSync } from "node:fs"
import path from "node:path"
import { printableName, quote, rebasing, refresh, type Clone } from "../shared/clone.ts"
import { describe, hostFiles, identify, tryLock, type Reply } from "../shared/host.ts"
import { bwrapArgs } from "./bwrap.ts"
import type { Prompts } from "./prompts.ts"
import type { Repos } from "./repos.ts"

export const bundleBranch =
  'ref=$(git symbolic-ref -q HEAD) || { echo "HEAD is detached; check out a branch first." >&2; exit 1; }; ' +
  'git bundle create -q - HEAD "$ref"'

const reviewing = new Set<string>()

export function createReviewRequest(ctx: Context, prompts: Prompts, repos: Repos) {
  const review = (sessionID: string, clone: Clone, replies: Reply[], lock: () => boolean) =>
    Effect.gen(function* () {
      if (rebasing(clone)) return { content: "Finish the rebase first: resolve the conflicts and run git rebase --continue." }
      const files = hostFiles(clone.host)
      if (!lock()) return { content: "A review is already waiting for the user in another window." }
      if (files.comments.exists()) {
        const notes = files.comments.read()
        if (notes.some((_note, index) => !replies.some((item) => item.id === index + 1 && item.reply.trim())))
          return { content: `Reply to every comment of the last review:\n${notes.map(describe).join("\n")}` }
        files.replies.write(replies)
      }
      refresh(clone)
      const command = bwrapArgs({ clones: [clone], command: bundleBranch, bwrap: process.env.OPENCODE_SANDBOX_BWRAP })
      const fresh = `${files.agentBundle}.${process.pid}.new`
      const output = openSync(fresh, "w")
      const bundle = spawnSync(command[0]!, command.slice(1), { stdio: ["ignore", output, "pipe"] })
      closeSync(output)
      if (bundle.status !== 0) {
        rmSync(fresh)
        return { content: `Could not bundle the commits: ${bundle.stderr}` }
      }
      renameSync(fresh, files.agentBundle)
      files.request.write(crypto.randomUUID())
      files.result.remove(true)
      files.waiting.write(identify(process.pid))
      const form = yield* ctx.session.form.create({
        sessionID: sessionID as never,
        title: `Run: review ${quote(printableName(path.basename(clone.directory)))}`,
        metadata: { kind: "question", prompt: "permission" },
        fields: [
          {
            key: "answer",
            type: "string",
            title: `Waiting for the review of ${printableName(clone.origin)}`,
            required: true,
            options: [{ value: "deny", label: "Cancel the review" }],
          },
        ],
      })
      const cancel = ctx.session.form.cancel({ sessionID: sessionID as never, formID: form.id }).pipe(Effect.ignore)
      return yield* Effect.gen(function* () {
        for (;;) {
          if (files.result.exists()) {
            yield* cancel
            const { approved, message } = files.result.read()
            if (approved) {
              refresh(clone)
              const command = "git fetch -q origin"
              Bun.spawnSync(bwrapArgs({ clones: [clone], command, bwrap: process.env.OPENCODE_SANDBOX_BWRAP }))
            }
            return { content: message }
          }
          const { state } = yield* ctx.session.form.get({ sessionID: sessionID as never, formID: form.id })
          if (state.status !== "pending") return { content: "The user cancelled the review." }
          yield* Effect.sleep("500 millis")
        }
      }).pipe(Effect.onInterrupt(() => cancel))
    }).pipe(Effect.orDie)

  const requestReview = (sessionID: string, replies: Reply[], repo?: string) =>
    Effect.gen(function* () {
      const { clone, problem } = repos.pick(yield* prompts.findRoot(sessionID), repo)
      if (!clone)
        return { content: problem ?? "This folder is not a Git repository, so it is read-only and has nothing to review." }
      const key = clone.directory
      if (reviewing.has(key)) return { content: "A review is already waiting for the user." }
      reviewing.add(key)
      let unlock: (() => void) | undefined
      const lock = () => Boolean((unlock = tryLock(hostFiles(clone.host).reviewing)))
      const release = Effect.sync(() => {
        reviewing.delete(key)
        if (!unlock) return
        hostFiles(clone.host).waiting.remove()
        unlock()
      })
      return yield* review(sessionID, clone, replies, lock).pipe(Effect.ensuring(release))
    })

  return {
    name: "request_review",
    options: { codemode: false },
    description:
      "Ask the user to review your commits. You work in a private clone: once your changes are ready, commit them " +
      "without asking and call this right away, without waiting to be told. The review is the approval. It is the only way " +
      "your work reaches the user's repository. It goes to the branch checked out in your clone: to put it on another " +
      "one, as when the user names one, create it and commit there, and approval creates it for them. " +
      "Fold fixes into the commit they belong to. After a review with " +
      "comments, reply to each by its number: what you changed, or why you did not. If you discuss a comment with the " +
      "user first, call this again once that is settled, also if nothing changed: commits no review approved are not " +
      "in their repository.",
    input: {
      type: "object",
      properties: {
        repo: { type: "string", description: "Path of an added repository; leave out for the one you started in" },
        replies: {
          type: "array",
          items: {
            type: "object",
            properties: { id: { type: "number" }, reply: { type: "string" } },
            required: ["id", "reply"],
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
    execute: (input: unknown, context: { sessionID: string }) => {
      const { replies = [], repo } = input as { replies?: Reply[]; repo?: string }
      return requestReview(context.sessionID, replies, repo)
    },
  }
}
