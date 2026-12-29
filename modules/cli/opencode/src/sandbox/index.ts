import { Tool } from "@opencode/plugin/effect"
import type { Context } from "@opencode/plugin/effect/plugin"
import { Effect, Stream } from "effect"
import { mkdtempSync, realpathSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { quote, rebasing } from "../shared/clone.ts"
import { fileSandbox, shellArguments } from "./bwrap.ts"
import { createFiles } from "./files.ts"
import { createNetwork } from "./network.ts"
import { createOutside, isBlocked } from "./outside.ts"
import { createPrompts } from "./prompts.ts"
import { createRepos } from "./repos.ts"
import { createReviewRequest } from "./review-request.ts"
import { filterFile, removeFiles } from "./seccomp.ts"
import { createSync } from "./sync.ts"
import { workspaceAt } from "./workspace.ts"

const shell = path.join(import.meta.dirname, "sandbox-shell")

export default {
  id: "sandbox",
  effect: (ctx: Context) =>
    Effect.gen(function* () {
      const temporary = (process.env.OPENCODE_SANDBOX_TMP ??= realpathSync(mkdtempSync(path.join(os.tmpdir(), "opencode-private-"))))
      const workspace = workspaceAt(ctx.location.directory)
      const { cwd, clone, usable, unusable } = workspace
      const prompts = createPrompts(ctx)
      const repos = createRepos(prompts, workspace)
      const files = createFiles(ctx, prompts, workspace, repos)
      const network = createNetwork(prompts)
      const outside = createOutside(ctx, prompts)
      const requestReview = createReviewRequest(ctx, prompts, repos)
      const warned = new Set<string>()

      const tools = process.env.OPENCODE_SANDBOX_TOOLS
      if (tools) {
        const registry = Symbol.for("opencode.sandbox.files")
        const shared = globalThis as { [key: symbol]: Map<string, unknown> | undefined }
        const box = fileSandbox({
          folder: !clone && usable ? cwd : undefined,
          temporary,
          cwd,
          clones: () => [...(clone ? [clone] : []), ...repos.all()],
          grants: files.mounted,
          bwrap: process.env.OPENCODE_SANDBOX_BWRAP ?? "bwrap",
          tools,
        })
        ;(shared[registry] ??= new Map()).set(ctx.location.directory, box)
      }

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          network.close()
          removeFiles()
        }),
      )

      yield* ctx.event.subscribe({ types: ["shell.exited", "shell.deleted"] }).pipe(
        Stream.runForEach((event) => Effect.sync(() => network.shellExited((event.data as { id: string }).id))),
        Effect.forkScoped,
      )

      yield* ctx.event.subscribe({ types: ["session.deleted"] }).pipe(
        Stream.runForEach((event) =>
          Effect.sync(() => {
            const sessionID = (event.data as { sessionID: string }).sessionID
            network.drop(sessionID)
            files.drop(sessionID)
            repos.drop(sessionID)
            prompts.drop(sessionID)
          }),
        ),
        Effect.forkScoped,
      )

      yield* ctx.event.subscribe({ types: ["session.tool.success"] }).pipe(
        Stream.runForEach((event) =>
          Effect.sync(() => {
            const { sessionID, metadata } = event.data as { sessionID: string; metadata?: Record<string, unknown> }
            files.recorded(sessionID, "", metadata)
          }),
        ),
        Effect.forkScoped,
      )

      yield* ctx.event.subscribe({ types: ["session.tool.failed"] }).pipe(
        Stream.runForEach((event) => Effect.sync(() => files.ended(event.data as { sessionID: string; id: string }))),
        Effect.forkScoped,
      )

      yield* outside.removeLocalServers

      yield* ctx.shell.hook("create.before", (event) =>
        Effect.sync(() => {
          event.shell = shell
          Object.defineProperty(event.env, "OPENCODE_SANDBOX", {
            enumerable: true,
            get: () => {
              if (!usable) throw new Error(unusable)
              const sessionID = event.env.OPENCODE_SESSION_ID ?? ""
              const root = prompts.rootOf(sessionID)
              const callID = event.env.OPENCODE_CALL_ID ?? ""
              const command = shellArguments({
                folder: clone ? undefined : cwd,
                clones: [...(clone ? [clone] : []), ...repos.of(root)],
                temporary,
                grants: files.grantsFor(root, callID, event.env.OPENCODE_SCRIPT_ID),
                env: { OPENCODE_SESSION_ID: sessionID },
                bwrap: process.env.OPENCODE_SANDBOX_BWRAP,
                proxy: network.proxyFor(callID),
              })
              return command.map(quote).join(" ")
            },
          })
          event.env.OPENCODE_SANDBOX_FILTER = filterFile()
        }),
      )

      yield* ctx.permission.hook("evaluate", (event) =>
        Effect.gen(function* () {
          if (event.action === "shell" && event.resources.some((item) => item.startsWith("opencode api"))) {
            event.effect = "deny"
            return
          }
          // The config asks for every command, so that nothing runs unasked if this plugin fails to load.
          if (event.action === "shell") {
            if (event.effect === "ask" && usable && network.socat) event.effect = "allow"
            return
          }
          // It would resolve the name again after any check here, so a changed DNS answer could reach this machine.
          if (event.action === "webfetch") {
            event.effect = "deny"
            event.message = "The sandbox turns off webfetch and fetch; use curl in the shell, which asks per host"
            return
          }
          if (outside.asks(event.action) && event.effect !== "deny") return yield* outside.evaluate(event)
          if (!["read", "edit", "external_directory"].includes(event.action) || event.effect === "deny") return
          yield* files.evaluate(event)
        }),
      )

      yield* ctx.tool.hook("execute.before", (event) =>
        Effect.gen(function* () {
          const root = yield* prompts.findRoot(event.sessionID)
          for (const item of [...(clone ? [clone] : []), ...repos.of(root)]) {
            const key = `${root} ${item.directory}`
            if (!rebasing(item) || warned.has(key)) continue
            warned.add(key)
            const where = item === clone ? "" : ` in ${item.work}`
            const note = `A rebase onto the user's branch stopped on conflicts${where}. Resolve them and run git rebase --continue first.`
            prompts.note(event.id, note)
          }
          for (const note of repos.takeNotes(root)) prompts.note(event.id, note)
          const input = (event.input ?? {}) as { path?: string; patchText?: string }
          if (isBlocked(event.tool))
            return yield* new Tool.Error({ message: `The sandbox does not allow ${event.tool}` })
          if (yield* outside.denied(event)) return yield* new Tool.Error({ message: `The user denied ${event.tool}` })
          const touches = ["shell", "read", "edit", "write", "patch", "grep", "glob"].includes(event.tool)
          if (touches && !usable) return yield* new Tool.Error({ message: unusable })
          files.started(event)
          yield* Effect.gen(function* () {
            if (event.tool === "shell") {
              if (!network.socat) return yield* new Tool.Error({ message: "Sandbox: socat was not found, so no command can run" })
              yield* network.openProxy(event.sessionID, event.id)
            }
            if (event.tool === "grep" || event.tool === "glob") yield* files.search(event, input)
          }).pipe(Effect.onError(() => Effect.sync(() => files.ended(event))))
        }),
      )

      yield* ctx.tool.hook("execute.after", (event) =>
        Effect.gen(function* () {
          files.ended(event)
          if (event.tool === "shell" && event.status === "completed") {
            const output = event.result?.output as { fullOutputPath?: unknown } | undefined
            files.wrote(event.sessionID, output?.fullOutputPath)
          }
          const saved = event.status === "completed" ? event.result?.metadata : event.error?.metadata
          files.recorded(event.sessionID, event.tool, saved)
          const lines = prompts.takeNotes(event.id)
          if (lines && event.status === "completed" && event.result) {
            const { content } = event.result
            const before = typeof content === "string" ? [{ type: "text", text: content }] : (content ?? [])
            event.result = { ...event.result, content: [...before, { type: "text", text: `\n${lines.join("\n")}` }] }
          }
          if (event.tool !== "shell") return
          const metadata = event.status === "completed" ? event.result?.metadata : undefined
          const shellID = metadata?.status === "running" ? metadata.shellID : undefined
          network.commandEnded(event.id, typeof shellID === "string" ? shellID : undefined)
        }),
      )

      yield* ctx.tool.transform((editor) => {
        editor.add(files.requestAccess)
        editor.add(repos.addRepo)
        editor.add(requestReview)
        editor.add(createSync(prompts, repos))
      })
    }),
}
