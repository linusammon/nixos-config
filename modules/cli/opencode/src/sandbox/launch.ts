import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { bundlePath, cloneAt, clonesRoot, contains, git, layout, printable, quote, rebasing, refresh, topLevel, type Clone } from "../shared/clone.ts"
import { alive, hostFiles, tryLock } from "../shared/host.ts"
import { bwrapArgs } from "./bwrap.ts"

const branchOf = (clone: Clone, base: string) => (clone.slot > 1 ? `${base}@${clone.slot}` : base)

const switchTo = (name: string, base: string) => {
  const [branch, upstream] = [quote(name), quote(`origin/${base}`)]
  return `
git fetch -q origin || exit 1
if git rev-parse -q --verify ${quote(`refs/heads/${name}`)} >/dev/null; then git checkout -q ${branch}
else git checkout -q -b ${branch} ${upstream}; fi`
}

const rebase = (name: string, base: string) => `git fetch -q origin || exit 1
[ "$(git symbolic-ref -q --short HEAD)" = ${quote(name)} ] || exit 0
git rebase -q --autostash ${quote(`origin/${base}`)}`

const leftovers = "git status --short --ignore-submodules=none; git log --oneline HEAD --not --remotes"

function sandboxed(clone: Clone, command: string) {
  const [bwrap, ...args] = bwrapArgs({ clones: [clone], command, bwrap: process.env.OPENCODE_SANDBOX_BWRAP })
  return spawnSync(bwrap!, args, { encoding: "utf8" })
}

function point(clone: Clone, report: (text: string) => void, added: boolean) {
  const git = `git --git-dir=${quote(clone.mounted)}`
  const url = quote(bundlePath(clone))
  const moved = sandboxed(clone, `[ "$(${git} config remote.origin.url)" = ${url} ] || ${git} config remote.origin.url ${url}`)
  if (moved.status === 0) return
  const problem = `the clone's origin could not be changed: ${moved.stderr.trim()}`
  if (added) throw new Error(problem)
  report(`sandbox: ${problem}`)
}

function update(clone: Clone, base: string, switched: boolean, report: (text: string) => void) {
  const run = (command: string) => sandboxed(clone, command)
  const name = branchOf(clone, base)
  if (!rebasing(clone)) {
    const checkedOut = switched ? run(switchTo(name, base)) : undefined
    if (checkedOut && checkedOut.status !== 0) {
      throw new Error(`the clone could not switch to ${base}: ${checkedOut.stderr.trim()}`)
    }
    const result = run(rebase(name, base))
    if (result.status !== 0) report(`sandbox: the clone could not be brought up to date: ${result.stderr}`)
  }
  const left = run(leftovers).stdout?.trimEnd()
  if (left) report(`sandbox: the clone still has unfinished work:\n${left}`)
}

function taken(clone: Clone, owner: number) {
  const { users } = hostFiles(clone.host)
  return users.list().some((pid) => {
    if (Number(pid) === owner) return false
    if (users.alive(pid)) return true
    users.remove(pid)
    return false
  })
}

function clonesOf(origin: string) {
  return readdirSync(clonesRoot(), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .map((name) => layout(path.join(realpathSync(clonesRoot()), name)))
    .filter((clone) => clone.origin === origin && clone.slot === 1)
    .sort((a, b) => hostFiles(a.host).origin.made() - hostFiles(b.host).origin.made())
}

const slotName = (main: Clone, slot: number) => (slot > 1 ? `${main.directory}@${slot}` : main.directory)

function slotsOf(main: Clone) {
  const found = [main]
  while (existsSync(slotName(main, found.length + 1))) found.push(layout(slotName(main, found.length + 1)))
  return found
}

function createSlot(main: Clone, slot: number) {
  const fresh = mkdtempSync(path.join(clonesRoot(), ".new-"))
  const directory = slotName(main, slot)
  try {
    mkdirSync(path.join(fresh, "work"))
    writeFileSync(path.join(fresh, "work/.git"), `gitdir: ${main.work}/.git/worktrees/${path.basename(directory)}\n`)
    mkdirSync(path.join(fresh, "host"))
    const files = hostFiles(path.join(fresh, "host"))
    files.origin.write(main.origin)
    files.of.write(path.basename(main.directory))
    renameSync(fresh, directory)
    return layout(directory)
  } finally {
    rmSync(fresh, { recursive: true, force: true })
  }
}

// Written by the sandbox, as the host never writes where a command could have left a link.
function checkOut(clone: Clone, base: string) {
  const part = quote(path.join(clone.mounted, "worktrees", path.basename(clone.directory)))
  const [branch, upstream] = [quote(branchOf(clone, base)), quote(`origin/${base}`)]
  const result = sandboxed(clone, `
mkdir -p ${part} && cd ${part} && echo ../.. > commondir && echo ${quote(path.join(clone.work, ".git"))} > gitdir &&
echo sandbox > locked && echo 'ref: refs/heads/sandbox-unborn' > HEAD && rm -f index index.lock && cd ${quote(clone.work)} &&
git fetch -q origin && { git rev-parse -q --verify ${quote(`refs/heads/${branchOf(clone, base)}`)} >/dev/null ||
git branch -q ${branch} ${upstream}; } && git checkout -q -f ${branch}`)
  if (result.status !== 0) throw new Error(`the worktree could not be made: ${result.stderr.trim()}`)
  hostFiles(clone.host).ready.write("")
}

function picking<T>(action: () => T) {
  const file = path.join(clonesRoot(), ".picking")
  let unlock = tryLock(file)
  for (; !unlock; unlock = tryLock(file)) Bun.sleepSync(50)
  try {
    return action()
  } finally {
    unlock()
  }
}

function pick(main: Clone, owner: number, wanted?: string) {
  const slots = slotsOf(main)
  const same = slots.find((clone) => clone.directory === wanted)
  if (same && taken(same, owner)) throw new Error(`${same.directory} is in use by another process`)
  const free =
    same ??
    slots.find((clone) => hostFiles(clone.host).users.has(String(owner))) ??
    slots.find((clone) => !taken(clone, owner)) ??
    createSlot(main, slots.length + 1)
  const known = hostFiles(free.host).users.has(String(owner))
  hostFiles(free.host).users.add(String(owner))
  return { clone: free, known }
}

export function waits(host: string) {
  const { waiting, result } = hostFiles(host)
  return alive(waiting.read() ?? "") && !result.exists()
}

export function cloneToReview(cwd: string, name?: string) {
  if (name !== undefined) {
    const known = path.join(clonesRoot(), name)
    return existsSync(path.join(known, "host")) ? known : path.resolve(cwd, name)
  }
  const none = "No review is waiting; to open an earlier one, name its clone"
  const inside = cloneAt(realpathSync(cwd))
  if (inside) {
    if (!waits(inside.host)) throw new Error(none)
    return inside.directory
  }
  const origin = realpathSync(git("-C", cwd, "rev-parse", "--show-toplevel"))
  const [found] = existsSync(clonesRoot()) ? clonesOf(origin) : []
  if (!found) throw new Error(`${origin} has no clone to review`)
  const waiting = slotsOf(found).filter((clone) => waits(clone.host))
  if (!waiting.length) throw new Error(none)
  if (waiting.length < 2) return waiting[0]!.directory
  console.log(waiting.map((clone, index) => `${index + 1}. ${path.basename(clone.directory)}`).join("\n"))
  const chosen = waiting[Number(prompt("Which review ›")) - 1]
  if (!chosen) throw new Error("No review was chosen")
  return chosen.directory
}

function freeName(origin: string) {
  const name = path.basename(origin).replace(/^\.+/, "").replaceAll("@", "-") || "repository"
  const at = (number: number) => path.join(realpathSync(clonesRoot()), number > 1 ? `${name}-${number}` : name)
  let number = 1
  while (existsSync(at(number))) number++
  return at(number)
}

function create(origin: string) {
  const fresh = mkdtempSync(path.join(clonesRoot(), ".new-"))
  try {
    git("clone", "-q", "--no-local", origin, path.join(fresh, "work"))
    renameSync(path.join(fresh, "work/.git"), path.join(fresh, "git"))
    mkdirSync(path.join(fresh, "work/.git"))
    const set = (key: string, value: string) => git("--git-dir", path.join(fresh, "git"), "config", key, value)
    for (const key of ["user.name", "user.email"]) {
      const value = spawnSync("git", ["-C", origin, "config", key], { encoding: "utf8" }).stdout.trim()
      if (value) set(key, value)
    }
    mkdirSync(path.join(fresh, "host"))
    hostFiles(path.join(fresh, "host")).origin.write(origin)
    const directory = freeName(origin)
    renameSync(fresh, directory)
    const made = layout(directory)
    git("--git-dir", made.git, "config", "remote.origin.url", bundlePath(made))
    return made
  } finally {
    rmSync(fresh, { recursive: true, force: true })
  }
}

const print = (text: string) => console.error(printable(text))

type Options = {
  owner?: number
  report?: (text: string) => void
  added?: boolean
  wanted?: string
}

export function prepare(cwd: string, options: Options = {}) {
  const { owner = process.pid, report = print, added = false, wanted } = options
  const inClone = cloneAt(realpathSync(cwd))
  if (inClone) {
    picking(() => {
      if (taken(inClone, owner)) throw new Error(`${inClone.directory} is in use; start from the repository instead`)
      if (inClone.slot > 1 && hostFiles(inClone.host).ready.read() === undefined)
        throw new Error(`${inClone.directory} is not set up; start from the repository instead`)
      hostFiles(inClone.host).users.add(String(owner))
    })
    point(inClone, report, added)
    return cwd
  }
  const origin = realpathSync(topLevel(cwd))
  if (spawnSync("git", ["-C", origin, "rev-parse", "--verify", "-q", "HEAD"]).status !== 0)
    throw new Error(`${origin} has no commits yet; make one first`)
  const head = spawnSync("git", ["-C", origin, "symbolic-ref", "-q", "--short", "HEAD"], { encoding: "utf8" })
  const base = head.stdout.trim()
  if (!base) throw new Error(`${origin} has no branch checked out`)
  const prefix = path.relative(origin, realpathSync(cwd))
  mkdirSync(clonesRoot(), { recursive: true, mode: 0o700 })
  const { clone, known, found } = picking(() => {
    const [found] = clonesOf(origin)
    return { ...pick(found ?? create(origin), owner, wanted), found }
  })
  const { users, base: recorded } = hostFiles(clone.host)
  if (!known) {
    try {
      refresh(clone)
      const previous = recorded.read()
      const switched = previous !== undefined && previous !== base
      const held = switched && rebasing(clone)
      if (found) point(clone, report, added)
      if (clone.slot > 1 && hostFiles(clone.host).ready.read() === undefined) checkOut(clone, base)
      if (found) update(clone, base, switched, report)
      if (!held) recorded.write(base)
    } catch (error) {
      users.remove(String(owner))
      throw error
    }
  }
  const inside = path.join(clone.work, prefix)
  return existsSync(inside) && contains(clone.work, realpathSync(inside)) ? inside : clone.work
}

const valued = new Set([
  "--server", "--session", "-s", "--prompt", "-p", "--log-level", "--completions",
  "--model", "-m", "--agent", "--format", "--file", "-f", "--title", "--replay-limit",
])

function prints(args: string[]) {
  for (let at = 0; at < args.length && args[at] !== "--"; at++) {
    if (/^(-h|--help|-v|--version|--completions(=.*)?)$/.test(args[at]!)) return true
    if (valued.has(args[at]!)) at++
  }
  return false
}

export function launch(cwd: string, args: string[]): string[] {
  if (prints(args)) return [cwd, ...args]
  let at = 0
  while (args[at]?.startsWith("-")) at += valued.has(args[at]!) ? 2 : 1
  const command = args[at]
  if (command === "acp") return ["acp"]
  let directory: number | undefined
  if (command !== undefined && command !== "run" && command !== "mini") {
    if (!statSync(path.resolve(cwd, command), { throwIfNoEntry: false })?.isDirectory()) return [cwd, ...args]
    directory = at
  }
  const resume = { owner: Number(process.env.OPENCODE_SANDBOX_OWNER) || process.ppid }
  const target = directory === undefined ? cwd : path.resolve(cwd, args[directory]!)
  if (!cloneAt(realpathSync(target)) && spawnSync("git", ["-C", target, "rev-parse", "--show-toplevel"]).status !== 0)
    return [cwd, ...args]
  if (directory === undefined) return [prepare(cwd, resume), ...args]
  return [cwd, ...args.with(directory, prepare(target, resume))]
}
