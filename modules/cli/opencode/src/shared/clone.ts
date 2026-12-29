// The private clone a session works in. Each has `work`, its files with an empty `.git`, `git`, its Git directory, which
// is mounted there only inside the sandbox, and `host`, which the sandbox cannot write. The host never runs Git on the
// first two once a command has had them.
//
// A process that finds the clone taken works in a worktree of it, `<clone>@<slot>`. Its `work/.git` names the worktree's
// part of the first clone's Git directory, and only the sandbox writes there.
import { spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdtempSync, realpathSync, renameSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { hostFiles } from "./host.ts"

export type Clone = {
  directory: string
  work: string
  git: string
  common: string
  mounted: string
  host: string
  shared: string
  origin: string
  slot: number
}

export function contains(parent: string, child: string) {
  const relative = path.relative(parent, child)
  return relative !== ".." && !relative.startsWith(`..${path.sep}`)
}

export const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`

export const printable = (text: string) =>
  text.replace(/\r\n/g, "\n").replace(/\t/g, " ").replace(/(?!\n)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "\ufffd")

export function printableName(file: string) {
  const name = printable(file.replaceAll("\n", "\ufffd"))
  return /^\s|\s$/.test(name) ? `"${name}"` : name
}

export const bundlePath = (clone: Pick<Clone, "common">) => `/tmp/origins/${path.basename(path.dirname(clone.common))}.bundle`

export const clonesRoot = () =>
  process.env.OPENCODE_SANDBOX_CLONES ?? path.join(os.homedir(), ".local/share/opencode-sandbox/clones")

export function layout(directory: string): Clone {
  const host = path.join(directory, "host")
  const work = path.join(directory, "work")
  const first = hostFiles(host).of.read()
  const main = first === undefined ? directory : path.join(path.dirname(directory), first)
  const common = path.join(main, "git")
  return {
    directory,
    work,
    git: first === undefined ? common : path.join(common, "worktrees", path.basename(directory)),
    common,
    mounted: path.join(main, "work/.git"),
    host,
    shared: path.join(main, "host"),
    origin: hostFiles(host).origin.read(),
    slot: first === undefined ? 1 : Number(directory.slice(main.length + 1)),
  }
}

export function cloneAt(directory: string): Clone | undefined {
  if (!existsSync(clonesRoot())) return
  const root = realpathSync(clonesRoot())
  const [name, work] = path.relative(root, directory).split(path.sep)
  if (!contains(root, directory) || !name || work !== "work") return
  return layout(path.join(root, name))
}

export const rebasing = (clone: Pick<Clone, "git">) =>
  ["rebase-merge", "rebase-apply"].some((name) => existsSync(path.join(clone.git, name)))

export function gitRaw(...args: string[]) {
  const result = spawnSync("git", args, { encoding: "utf8" })
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr || result.error}`)
  return result.stdout
}

export const git = (...args: string[]) => gitRaw(...args).trim()

export const topLevel = (folder: string) => gitRaw("-C", folder, "rev-parse", "--show-toplevel").replace(/\n$/, "")

export function refresh(clone: Pick<Clone, "host" | "origin">, ...refs: string[]) {
  const file = hostFiles(clone.host).originBundle
  git("-C", clone.origin, "bundle", "create", "-q", `${file}.new`, "--branches", "HEAD", ...refs)
  renameSync(`${file}.new`, file)
}

export const snapshotRef = "refs/opencode/snapshot"

export function snapshot(clone: Pick<Clone, "host" | "origin">) {
  const temporary = mkdtempSync(path.join(clone.host, "snapshot-"))
  try {
    const index = path.join(temporary, "index")
    const current = path.resolve(clone.origin, git("-C", clone.origin, "rev-parse", "--git-path", "index"))
    if (existsSync(current)) copyFileSync(current, index)
    const env = { ...process.env, GIT_INDEX_FILE: index }
    for (const role of ["AUTHOR", "COMMITTER"])
      Object.assign(env, { [`GIT_${role}_NAME`]: "snapshot", [`GIT_${role}_EMAIL`]: "snapshot@localhost" })
    const run = (...args: string[]) => {
      const result = spawnSync("git", ["-C", clone.origin, ...args], { encoding: "utf8", env })
      if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr || result.error}`)
      return result.stdout.trim()
    }
    run("add", "-A")
    const commit = run("commit-tree", run("write-tree"), "-p", "HEAD", "-m", "uncommitted changes")
    run("update-ref", snapshotRef, commit)
    try {
      refresh(clone, snapshotRef)
    } finally {
      run("update-ref", "-d", snapshotRef)
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}
