import { Effect } from "effect"
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { cloneAt, clonesRoot, contains, git, printable, printableName, topLevel, type Clone } from "../shared/clone.ts"
import { tryLock } from "../shared/host.ts"
import { credentialFolders, grantable, realPath } from "./guard.ts"
import { prepare } from "./launch.ts"
import { answered, type Prompts } from "./prompts.ts"
import type { Workspace } from "./workspace.ts"

type Saved = { origin: string; directory: string }

const expand = (file: string) => file.replace(/^~(?=\/|$)/, os.homedir())

export function createRepos(prompts: Prompts, workspace: Workspace) {
  const { cwd, clone: main, usable, unusable } = workspace
  const sessions = new Map<string, Clone[]>()
  const notes = new Map<string, string[]>()
  const record = (root: string) => path.join(clonesRoot(), ".sessions", `${root}.json`)
  const note = (root: string, text: string) => void notes.set(root, [...(notes.get(root) ?? []), printable(text)])

  function recorded(root: string): Saved[] {
    if (!existsSync(record(root))) return []
    try {
      const saved = JSON.parse(readFileSync(record(root), "utf8"))
      const valid = (item: Saved) => typeof item?.origin === "string" && typeof item.directory === "string"
      if (!Array.isArray(saved) || !saved.every(valid)) throw new Error("It is not a list of repositories")
      return saved
    } catch (error) {
      note(root, `The list of added repositories could not be read; add them again. ${(error as Error).message}`)
      return []
    }
  }

  // Git on the host takes settings, and programs to run, from a repository, so never from one a command could write.
  function refusal(target: string) {
    if (/[\p{Cc}\p{Cf}]|[^\P{Z} ]/u.test(target) || target.split(path.sep).some((part) => part !== part.trim()))
      return `${printableName(target)} has characters in its name that do not show`
    const temporary = process.env.OPENCODE_SANDBOX_TMP && realPath(process.env.OPENCODE_SANDBOX_TMP)
    const inTemporary =
      (temporary && (contains(temporary, target) || contains(target, temporary))) ||
      target.split(path.sep).some((part) => part.startsWith("opencode-private-"))
    if (inTemporary) return `${target} is or holds a folder the sandbox writes`
    if (contains("/nix/store", target)) return `${target} is in the Nix store`
    if (contains(target, realPath(os.homedir()))) return `${target} contains the home directory`
    const clones = realPath(clonesRoot())
    if (contains(clones, target) || contains(target, clones)) return `${target} holds the sandbox's clones`
    if (credentialFolders().some((secrets) => contains(target, secrets) || contains(secrets, target)))
      return `${target} holds OpenCode's credentials`
    if (!grantable(target)) return `${target} can never be used`
  }

  function open(root: string, origin: string, wanted?: string) {
    const report = (text: string) => note(root, `${origin}: ${text}`)
    const work = prepare(origin, { report, added: true, wanted })
    return cloneAt(realPath(work))!
  }

  function of(root: string): Clone[] {
    const known = sessions.get(root)
    if (known) return known
    const found: Clone[] = []
    sessions.set(root, found)
    if (!usable) return found
    for (const { origin, directory } of recorded(root)) {
      try {
        const refused = refusal(realPath(origin))
        if (refused) throw new Error(refused)
        const item = open(root, origin, directory)
        found.push(item)
        if (item.directory !== directory) note(root, `The earlier clone of ${origin} is gone; this is another one.`)
        note(root, `The added repository ${origin} is at ${item.work}.`)
      } catch (error) {
        note(root, `The added repository ${origin} could not be opened again: ${(error as Error).message}`)
      }
    }
    return found
  }

  function remember(root: string, item: Clone) {
    const list = of(root)
    mkdirSync(path.dirname(record(root)), { recursive: true })
    let unlock = tryLock(`${record(root)}.lock`)
    for (; !unlock; unlock = tryLock(`${record(root)}.lock`)) Bun.sleepSync(50)
    try {
      write(root, item)
    } finally {
      unlock()
    }
    list.push(item)
  }

  function write(root: string, item: Clone) {
    const others = recorded(root).filter((saved) => saved.origin !== item.origin)
    const fresh = `${record(root)}.${process.pid}.new`
    writeFileSync(fresh, JSON.stringify([...others, { origin: item.origin, directory: item.directory }]))
    renameSync(fresh, record(root))
  }

  function enclosing(folder: string) {
    try {
      return topLevel(folder)
    } catch {
      return undefined
    }
  }

  const empty = (target: string) =>
    Boolean(statSync(target, { throwIfNoEntry: false })?.isDirectory()) && readdirSync(target).length === 0

  function create(target: string) {
    const made = !existsSync(target)
    if (made) mkdirSync(target)
    else if (!empty(target)) throw new Error(`${target} is not empty`)
    try {
      git("init", "-q", target)
      git("-C", target, "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "chore: initial commit")
    } catch (error) {
      rmSync(made ? target : path.join(target, ".git"), { recursive: true, force: true })
      throw error
    }
  }

  function pick(root: string, name?: string): { clone?: Clone; problem?: string } {
    const all = [...(main ? [main] : []), ...of(root)]
    const list = all.map((item) => item.origin).join(", ")
    if (name === undefined) {
      if (main || all.length < 2) return { clone: all[0] }
      return { problem: `Name the repository with \`repo\`: ${list}` }
    }
    const asked = expand(name)
    let found: Clone[]
    if (asked.includes("/") || asked === "." || asked === "..") {
      const target = realPath(path.resolve(cwd, asked))
      found = existsSync(target) ? all.filter((item) => item.origin === target || contains(item.work, target)) : []
    } else found = all.filter((item) => [item.origin, item.directory].some((folder) => path.basename(folder) === asked))
    return found.length === 1
      ? { clone: found[0] }
      : { problem: `${name} does not name one repository of this session: ${list}` }
  }

  const addRepo = {
    name: "add_repo",
    options: { codemode: false },
    description:
      "Ask the user to let you change another Git repository. You get a private clone of it at a new path: work there, " +
      "not in the original, and deliver with `request_review`, naming it in `repo`. Read its AGENTS.md first. " +
      "With `create`, a new repository is made at a path that does not exist yet, or in an empty directory.",
    input: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path of the repository" },
        reason: { type: "string", description: "Shown to the user" },
        create: { type: "boolean", description: "Make a new repository there" },
      },
      required: ["path", "reason"],
      additionalProperties: false,
    },
    execute: (input: unknown, context: { sessionID: string }) =>
      Effect.gen(function* () {
        const { path: asked, reason, create: fresh } = input as { path: string; reason: string; create?: boolean }
        if (!usable) return { content: unusable }
        const root = yield* prompts.findRoot(context.sessionID)
        let target = path.resolve(cwd, expand(asked))
        if (fresh) {
          if (lstatSync(target, { throwIfNoEntry: false })) {
            if (!empty(target)) return { content: `${target} exists already and is not an empty directory.` }
          } else if (!statSync(path.dirname(target), { throwIfNoEntry: false })?.isDirectory())
            return { content: `${path.dirname(target)} is not a directory.` }
          target = realPath(target)
        } else {
          if (!statSync(target, { throwIfNoEntry: false })?.isDirectory()) return { content: `${target} is not a directory.` }
          target = realPath(target)
          const refused = refusal(target)
          if (refused) return { content: `${refused}.` }
          try {
            target = realPath(topLevel(target))
          } catch {
            return { content: `${target} is not in a Git repository.` }
          }
        }
        const refused = refusal(target)
        if (refused) return { content: `${refused}.` }
        if (main?.origin === target) return { content: `You started in ${target}; work in ${main.work}.` }
        const known = of(root).find((item) => item.origin === target)
        if (known) return { content: `${target} is added already, at ${known.work}.` }

        let title = "Allow changes to a clone of"
        if (fresh) {
          const around = enclosing(path.dirname(target))
          title = `Create a repository${around ? ` inside the one at ${around}` : ""} and allow changes to it`
        }
        const answer = yield* prompts.prompt(context.sessionID, `${title}: ${target}`, reason, false)
        if (!answered(answer)) return { content: "The user denied it." }
        const meanwhile = of(root).find((item) => item.origin === target)
        if (meanwhile) return { content: `${target} is added already, at ${meanwhile.work}.` }
        let created = false
        try {
          if (fresh) {
            if (realPath(target) !== target) throw new Error(`${target} has become a link`)
            const changed = refusal(target)
            if (changed) throw new Error(changed)
            create(target)
            created = true
          }
          const item = open(root, target)
          if (item.origin !== target) throw new Error(`the clone is of ${item.origin} instead`)
          remember(root, item)
          const said = (notes.get(root) ?? []).splice(0)
          return { content: [`Added ${target}. Your clone of it is ${item.work}; work there.`, ...said].join("\n") }
        } catch (error) {
          const left = created ? ` A repository was still created at ${target}.` : ""
          return { content: `Could not add ${target}: ${(error as Error).message}${left}` }
        }
      }).pipe(Effect.catchDefect((error) => Effect.succeed({ content: `Could not add it: ${(error as Error).message}` }))),
  }

  return {
    of,
    all: () => [...sessions.values()].flat(),
    pick,
    addRepo,
    takeNotes(root: string) {
      const lines = notes.get(root) ?? []
      notes.delete(root)
      return lines
    },
    drop(sessionID: string) {
      sessions.delete(sessionID)
      notes.delete(sessionID)
      rmSync(record(sessionID), { force: true })
    },
  }
}

export type Repos = ReturnType<typeof createRepos>
