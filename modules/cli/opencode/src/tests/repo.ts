import { mkdirSync, mkdtempSync } from "node:fs"
import { prepare } from "../sandbox/launch.ts"
import { cloneAt, git } from "../shared/clone.ts"

mkdirSync("/tmp/opencode", { recursive: true })
process.env.OPENCODE_SANDBOX_CLONES ??= mkdtempSync("/tmp/opencode/clones-")
for (const role of ["AUTHOR", "COMMITTER"]) {
  process.env[`GIT_${role}_NAME`] = "t"
  process.env[`GIT_${role}_EMAIL`] = "t@t"
}

export const identity = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => /^GIT_(AUTHOR|COMMITTER)_/.test(name)),
) as Record<string, string>

export function repository() {
  const directory = mkdtempSync("/tmp/opencode/origin-")
  git("init", "-q", "-b", "main", directory)
  git("-C", directory, "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "first")
  return directory
}

export function commit(directory: string, message: string, ...args: string[]) {
  git("-C", directory, "add", "-A")
  git("-C", directory, "-c", "commit.gpgsign=false", "commit", "-q", "-m", message, ...args)
  return git("-C", directory, "rev-parse", "HEAD")
}

export const clone = (origin = repository()) => cloneAt(prepare(origin))!
