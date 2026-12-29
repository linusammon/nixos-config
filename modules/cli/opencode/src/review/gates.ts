import { spawnSync } from "node:child_process"
import { lstatSync } from "node:fs"
import path from "node:path"
import { git, gitRaw, printableName, topLevel } from "../shared/clone.ts"

export const everySubmodule = "--ignore-submodules=none"

const paths = (output: string) => output.split("\0").filter(Boolean)

export const changedFiles = (repository: string, base: string, head: string) =>
  paths(gitRaw("-C", repository, "diff", everySubmodule, "-M", "--name-only", "-z", base, head))

export function looks(repository: string, base: string, head: string) {
  const fields = paths(gitRaw("-C", repository, "diff", everySubmodule, "-M", "--raw", "--no-abbrev", "-z", base, head))
  const found = new Map<string, string>()
  for (let at = 0; at < fields.length; ) {
    const change = fields[at++]!
    const names = fields.slice(at, (at += /[RC]\d*$/.test(change) ? 2 : 1))
    for (const name of names) found.set(name, `${found.get(name) ?? ""}${change} ${names.join("\0")}\n`)
  }
  return found
}

export const special = (raw: string) =>
  raw.split("\n").filter((line) => {
    const [before, after] = line.slice(1).split(" ")
    if (after === undefined) return false
    if (after === "000000") return before === "160000"
    // A symlink or submodule keeps its mode when what it points at changes.
    return before === "000000" ? after !== "100644" : before !== after || after === "160000" || after === "120000"
  })

export function hidden(repository: string, base: string, head: string) {
  const range = `${base}..${head}`
  const list = [everySubmodule, "--no-renames", "--name-only", "-z"]
  const shown = new Set(paths(gitRaw("-C", repository, "diff", ...list, base, head)))
  const touched = paths(gitRaw("-C", repository, "log", ...list, "--format=", range))
  return [...new Set(touched)].filter((file) => !shown.has(file))
}

export const lines = (output: string) => output.split("\n").filter(Boolean)

export function removed(repository: string, base: string, head: string) {
  const fork = git("-C", repository, "merge-base", base, head)
  const shown = new Set(changedFiles(repository, fork, head))
  return changedFiles(repository, base, head).filter((file) => !shown.has(file))
}

function resolved(repository: string, commit: string, file: string) {
  const args = ["-C", repository, "cat-file", "--batch", "--follow-symlinks"]
  const result = spawnSync("git", args, { input: `${commit}:${file}\n`, encoding: "utf8" })
  if (result.status !== 0) throw new Error(`git cat-file: ${result.stderr || result.error}`)
  return result.stdout.replaceAll(commit, "")
}

export function refusal(repository: string, base: string, head: string, approved: string[] = []) {
  const fork = git("-C", repository, "merge-base", base, head)
  const replaced = lines(git("-C", repository, "rev-list", `${head}..${base}`))
  if (replaced.some((commit) => !approved.includes(commit)))
    return "The branch moved. Run `git fetch origin` and rebase onto it."
  if (replaced.some((commit) => git("-C", repository, "for-each-ref", "--contains", commit, "refs/remotes")))
    return "Commits that are already pushed were rewritten. Run `git fetch origin`, rebase and add new commits."
  if (git("-C", repository, "rev-list", "--merges", `${fork}..${head}`)) return "Merge commits are not allowed; rebase."
  // `.gitattributes` picks which of the host's filters run when applying, and git-lfs, one of them, takes the server it
  // sends to from `.lfsconfig`, also through a link.
  if (changedFiles(repository, base, head).some((file) => path.basename(file) === ".gitattributes"))
    return "Changes to .gitattributes are not applied, as it picks programs the host runs; leave it to the user."
  if (resolved(repository, base, ".lfsconfig") !== resolved(repository, head, ".lfsconfig"))
    return "Changes to .lfsconfig are not applied, as it names a server for the host; leave it to the user."
  const files = hidden(repository, fork, head)
  if (files.length)
    return `Commits touch files the final diff does not show, so squash them away: ${files.map(printableName).join(", ")}`
}

function inTheWay(repository: string, base: string, head: string) {
  const changed = (filter: string) =>
    paths(gitRaw("-C", repository, "diff", everySubmodule, "--no-renames", `--diff-filter=${filter}`, "--name-only", "-z", base, head))
  const removed = new Set(changed("D"))
  const top = topLevel(repository)
  const isFolder = (file: string) => lstatSync(path.join(top, file), { throwIfNoEntry: false })?.isDirectory()
  return changed("A").flatMap((file) => {
    const parts = file.split("/")
    for (let length = 1; length < parts.length; length++) {
      const above = parts.slice(0, length).join("/")
      if (isFolder(above) === false) return removed.has(above) ? [] : [above]
    }
    if (isFolder(file) === undefined) return []
    if (!isFolder(file)) return [file]
    return paths(gitRaw("-C", top, "--literal-pathspecs", "ls-files", "--others", "-z", "--", file))
  })
}

// Not `reset --keep`, which moves whatever the branch has become by then.
function checkOut(repository: string, branch: string, base: string, head: string) {
  const lost = inTheWay(repository, base, head)
  if (lost.length) throw new Error(`Untracked files would be replaced: ${lost.map(printableName).join(", ")}`)
  const move = (from: string, to: string) =>
    git("-C", repository, "update-ref", "-m", "review: apply", `refs/heads/${branch}`, to, from)
  move(base, head)
  try {
    spawnSync("git", ["-C", repository, "update-index", "-q", "--refresh"])
    git("-C", repository, "read-tree", "-m", "-u", base, head)
  } catch (error) {
    move(head, base)
    throw error
  }
}

export function apply(repository: string, branch: string, base: string, head: string) {
  // An empty old value: only if it does not exist.
  if (!base) return void git("-C", repository, "update-ref", `refs/heads/${branch}`, head, "")
  const staged = ["diff", "--cached", "--name-only", "--ita-visible-in-index", everySubmodule]
  if (gitRaw("-C", repository, ...staged)) throw new Error("There are staged changes")
  if (git("-C", repository, "symbolic-ref", "--short", "HEAD") === branch) checkOut(repository, branch, base, head)
  else {
    if (lines(git("-C", repository, "worktree", "list", "--porcelain")).includes(`branch refs/heads/${branch}`))
      throw new Error(`${branch} is checked out in another worktree`)
    git("-C", repository, "update-ref", `refs/heads/${branch}`, head, base)
  }
}
