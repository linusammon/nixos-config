import { git, gitRaw, printableName } from "../shared/clone.ts"

/** For every diff that decides what is shown or checked, which `.gitmodules` or the config could otherwise hide from. */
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

export function refusal(repository: string, base: string, head: string, approved: string[] = []) {
  const fork = git("-C", repository, "merge-base", base, head)
  const replaced = lines(git("-C", repository, "rev-list", `${head}..${base}`))
  if (replaced.some((commit) => !approved.includes(commit)))
    return "The branch moved. Run `git fetch origin` and rebase onto it."
  if (replaced.some((commit) => git("-C", repository, "for-each-ref", "--contains", commit, "refs/remotes")))
    return "Commits that are already pushed were rewritten. Run `git fetch origin`, rebase and add new commits."
  if (git("-C", repository, "rev-list", "--merges", `${fork}..${head}`)) return "Merge commits are not allowed; rebase."
  const files = hidden(repository, fork, head)
  if (files.length)
    return `Commits touch files the final diff does not show, so squash them away: ${files.map(printableName).join(", ")}`
}

export function apply(repository: string, branch: string, base: string, head: string) {
  // An empty old value: only if it does not exist.
  if (!base) return void git("-C", repository, "update-ref", `refs/heads/${branch}`, head, "")
  // `reset --keep` would unstage them.
  const staged = ["diff", "--cached", "--name-only", "--ita-visible-in-index", everySubmodule]
  if (gitRaw("-C", repository, ...staged)) throw new Error("There are staged changes")
  if (git("-C", repository, "symbolic-ref", "--short", "HEAD") === branch) git("-C", repository, "reset", "-q", "--keep", head)
  else {
    // Moving it under another worktree would leave that one's files and index behind.
    if (lines(git("-C", repository, "worktree", "list", "--porcelain")).includes(`branch refs/heads/${branch}`))
      throw new Error(`${branch} is checked out in another worktree`)
    git("-C", repository, "update-ref", `refs/heads/${branch}`, head, base)
  }
}
