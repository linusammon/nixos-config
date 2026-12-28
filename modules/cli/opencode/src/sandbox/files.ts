import { Tool } from "@opencode/plugin/effect"
import type { Context } from "@opencode/plugin/effect/plugin"
import { Effect } from "effect"
import { existsSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { clonesRoot, contains } from "../shared/clone.ts"
import type { Grant } from "./bwrap.ts"
import { createGrants } from "./grants.ts"
import { credentialFolders, decide, grantable, instructionLink, leavesProject, realPath, scan } from "./guard.ts"
import { answered, type Prompts } from "./prompts.ts"
import type { Workspace } from "./workspace.ts"

const expand = (file: string) => file.replace(/^~(?=\/|$)/, os.homedir())

type Evaluate = Parameters<Parameters<Context["permission"]["hook"]>[1]>[0]
type Call = { tool: string; sessionID: string; id: string }

export function createFiles(ctx: Context, prompts: Prompts, workspace: Workspace) {
  const { cwd, clone, project, view, usable, unusable } = workspace
  const grants = createGrants()
  const data = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local/share"), "opencode")
  const shells = path.join(data, "shell", ctx.location.project.id)
  const outputs = [path.join(data, "tool-output"), shells]
  // Those folders are shared by every session and repository, so only a session's own files are read unasked.
  const own = new Map<string, Set<string>>()
  const inOutputs = (target: string) => outputs.some((directory) => contains(realPath(directory), realPath(target)))
  const wrote = (sessionID: string, file: unknown) => {
    if (typeof file === "string" && inOutputs(file))
      own.set(sessionID, (own.get(sessionID) ?? new Set()).add(realPath(file)))
  }
  // Takes what a tool's result says it saved. OpenCode writes the metadata, not the agent or a tool's text.
  const recorded = (sessionID: string, tool: string, metadata: Record<string, unknown> | undefined) => {
    wrote(sessionID, metadata?.outputPath)
    if (tool === "shell" && typeof metadata?.shellID === "string")
      wrote(sessionID, path.join(shells, `${metadata.shellID}.out`))
  }
  const recovered = new Set<string>()
  const isOwn = (sessionID: string, target: string) =>
    Effect.gen(function* () {
      if (!inOutputs(target)) return false
      if (!recovered.has(sessionID)) {
        const messages = yield* ctx.session
          .context({ sessionID: sessionID as never })
          .pipe(Effect.orElseSucceed(() => undefined))
        if (messages) recovered.add(sessionID)
        for (const message of messages ?? [])
          for (const part of message.content ?? [])
            if (part.type === "tool") recorded(sessionID, part.name!, part.state?.metadata)
      }
      return own.get(sessionID)?.has(realPath(target)) === true
    })
  const scripts = new Map<string, Set<string>>()
  const inScript = (sessionID: string, callID: string) => scripts.get(sessionID)?.has(callID) === true
  const writers = new Set<string>()
  // OpenCode asks about the folder before the file. In these calls the file's own check follows and decides:
  // every `read`, and a `grep` of one file, by the folder it asks about.
  const fileCalls = new Map<string, string>()

  const ask = (sessionID: string, callID: string | undefined, grant: Grant, reason?: string) =>
    Effect.gen(function* () {
      // Calls inside a script are all recorded as the script's, so "once" covers the whole of it.
      const whole = callID && inScript(sessionID, callID) ? " (once = this whole script)" : ""
      const found = scan(grant.path, undefined, clone?.origin)
      const list = (title: string, items: string[]) =>
        items.length ? `${title}: ${items.slice(0, 20).join(", ")}${items.length > 20 ? ` and ${items.length - 20} more` : ""}` : undefined
      const holds = credentialFolders().some(
        (secrets) => contains(grant.path, secrets) || contains(secrets, grant.path),
      )
      const description = [
        holds ? "Contains OpenCode's credentials" : undefined,
        reason,
        list("Contains", found.files),
        list("Sockets, which connect to running programs", found.sockets),
        list("Could not look into", found.unreadable),
        found.complete ? undefined : "Too large to look through completely",
      ]
      const answer = yield* prompts.prompt(sessionID, `Allow read: ${grant.path}${whole}`, description.filter(Boolean).join(". "))
      const root = prompts.rootOf(sessionID)
      if (answer === "session") grants.addSession(root, grant)
      if (answer === "once" && callID) grants.addOnce(callID, root, grant)
      if (answer === "once" && !callID) grants.addNext(sessionID, root, grant)
      if (callID) prompts.tell(callID, answer, `read: ${grant.path}`)
      return answered(answer)
    })

  const evaluate = (event: Evaluate) =>
    Effect.gen(function* () {
      const callID = event.source?.id
      const write = event.action === "edit" || (callID !== undefined && writers.has(callID))
      const root = yield* prompts.findRoot(event.sessionID)
      if (callID && inScript(event.sessionID, callID)) grants.claim(event.sessionID, callID, "execute")
      let unknown = false
      for (const resource of event.resources) {
        // OpenCode could not tell which directories a command uses; the sandbox limits it, so keep the rules' answer.
        if (event.action === "external_directory" && resource === "*") {
          unknown = true
          continue
        }
        if (resource.startsWith("skill:")) continue
        if (!usable || /^(local|wrk_\w+|[A-Za-z][\w-]+):(\/|~|\*|[A-Za-z]:[\\/]|\\)/.test(resource)) {
          event.effect = "deny"
          event.message = usable ? `The sandbox does not allow ${resource}` : unusable
          return
        }
        const listed = event.action === "external_directory"
        const target = path.resolve(cwd, listed ? resource.replace(/\/\*$/, "") : resource)
        if (!write && inOutputs(target) && (listed || (yield* isOwn(event.sessionID, target)))) continue
        // Also from where the path really is, which may be below other instruction files.
        const link =
          event.action === "read"
            ? (instructionLink(path.dirname(target), project) ??
              instructionLink(path.dirname(realPath(target)), project))
            : undefined
        if (link || leavesProject(target, project)) {
          event.effect = "deny"
          event.message = link
            ? `${link} links out of the project and would be loaded as instructions; remove it first`
            : `${target} is a link out of the project; use ${realPath(target)}`
          return
        }
        const step = listed && !write && callID ? fileCalls.get(callID) : undefined
        if (step === "*" || step === target) continue
        let existing = target
        if (event.action === "read") while (!existsSync(existing)) existing = path.dirname(existing)
        for (const item of new Set([existing, target])) {
          const decision = decide(write, item, view, grants.forCalls(root, callID))
          if (decision === "allow") continue
          const grant: Grant = { path: realPath(item) }
          const reason = item === target ? undefined : `${target} does not exist, and names like it are shown`
          if (decision === "deny" || !(yield* ask(event.sessionID, callID, grant, reason))) {
            event.effect = "deny"
            event.message = `The sandbox does not allow ${write ? "write" : "read"} access to ${grant.path}`
            return
          }
        }
      }
      if (event.action === "external_directory" && !unknown) event.effect = "allow"
    })

  const search = (event: Call, input: { path?: string }) =>
    Effect.gen(function* () {
      if (!input.path) return
      const root = prompts.rootOf(event.sessionID)
      const target = path.resolve(cwd, expand(input.path))
      if (clone && contains(realPath(target), clone.origin))
        return yield* new Tool.Error({ message: `${target} contains the original repository; search below it` })
      if (contains(realPath(target), realPath(clonesRoot())))
        return yield* new Tool.Error({ message: `${target} contains the sandbox's clones; search below it` })
      const link = leavesProject(target, project)
      if (link) return yield* new Tool.Error({ message: `${target} is a link out of the project; use ${realPath(target)}` })
      const decision = decide(false, target, view, grants.forCalls(root, event.id))
      if (decision !== "allow" && !(yield* isOwn(event.sessionID, target))) {
        const grant: Grant = { path: realPath(target) }
        if (decision === "deny" || !(yield* ask(event.sessionID, event.id, grant)))
          return yield* new Tool.Error({ message: `The sandbox does not allow read access to ${grant.path}` })
      }
      if (event.tool === "grep" && !statSync(realPath(target), { throwIfNoEntry: false })?.isDirectory())
        fileCalls.set(event.id, path.dirname(target))
    })

  const requestAccess = {
    name: "request_access",
    options: { codemode: false },
    description:
      "Ask the user to make a file or directory outside the project readable by shell commands and file tools. " +
      "Use it when a command fails because a path is missing.",
    input: {
      type: "object",
      properties: {
        path: { type: "string", description: "Absolute path of the file or directory" },
        reason: { type: "string", description: "Shown to the user" },
      },
      required: ["path", "reason"],
      additionalProperties: false,
    },
    execute: (input: unknown, context: { sessionID: string }) =>
      Effect.gen(function* () {
        const { path: asked, reason } = input as Grant & { reason: string }
        const target = realPath(path.resolve(cwd, asked))
        if (!usable) return { content: unusable }
        if (contains(project, target)) return { content: `${target} is in the project; no access is needed or given.` }
        if ((clone && contains(clone.origin, target)) || !grantable(target)) return { content: `${target} can never be granted.` }
        const found = statSync(target, { throwIfNoEntry: false })
        if (!found?.isFile() && !found?.isDirectory()) return { content: `${target} is not an existing file or directory.` }
        const allowed = yield* ask(context.sessionID, undefined, { path: target }, reason)
        if (!allowed) return { content: "The user denied access." }
        const limit = allowed === "this once" ? " It covers your next call that uses it." : ""
        return { content: `Granted read access to ${target} ${allowed}.${limit}` }
      }),
  }

  const nested = new Map<string, Set<string>>()
  const ended = (event: { sessionID: string; id: string }) => {
    grants.release(event.id)
    writers.delete(event.id)
    fileCalls.delete(event.id)
    nested.get(event.sessionID)?.delete(event.id)
    const running = scripts.get(event.sessionID)
    if (running?.delete(event.id) && !running.size) for (const id of [...(nested.get(event.sessionID) ?? [])]) ended({ sessionID: event.sessionID, id })
  }

  return {
    evaluate,
    search,
    requestAccess,
    grantsFor: grants.forCalls,
    mounted: (): Grant[] => [...grants.all(), ...[...own.values()].flatMap((files) => [...files].map((path) => ({ path })))],
    wrote,
    recorded,
    started(event: Call & { codemode: boolean }) {
      if (event.codemode) nested.set(event.sessionID, (nested.get(event.sessionID) ?? new Set()).add(event.id))
      grants.claim(event.sessionID, event.id, event.tool)
      if (["write", "edit", "patch"].includes(event.tool)) writers.add(event.id)
      if (event.tool === "read") fileCalls.set(event.id, "*")
      if (event.tool === "execute") scripts.set(event.sessionID, (scripts.get(event.sessionID) ?? new Set()).add(event.id))
    },
    ended,
    drop(sessionID: string) {
      grants.drop(sessionID)
      scripts.delete(sessionID)
      nested.delete(sessionID)
      own.delete(sessionID)
      recovered.delete(sessionID)
    },
  }
}
