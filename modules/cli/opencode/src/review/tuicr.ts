import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { quote } from "../shared/clone.ts"

export type Comment = { id: string; content: string; author?: string } & Record<string, unknown>
export type FileReview = {
  reviewed: boolean
  reviewed_diffs?: unknown[]
  reviewed_hunks?: unknown[]
  file_comments?: Comment[]
  line_comments?: Record<string, Comment[]>
}
export type Session = {
  updated_at: string
  revision_spec?: string
  commit_range?: string[]
  review_comments?: Comment[]
  files: Record<string, FileReview>
}

/** The same each round, so that the review tool carries over the marks of files whose changes are the same. */
export const reviewRange = (branch: string, from = `refs/heads/${branch}`) => `${from}..refs/agent/${branch}`

// The tool's hashes are 64-bit, which plain parsing would round.
export const parseSession = (text: string) =>
  JSON.parse(text, ((_key: string, value: unknown, context?: { source: string }) =>
    typeof value === "number" && !Number.isSafeInteger(value) && context
      ? (JSON as unknown as { rawJSON: (text: string) => unknown }).rawJSON(context.source)
      : value) as (key: string, value: unknown) => unknown)

export const unmark = (review: FileReview) =>
  void Object.assign(review, { reviewed: false, reviewed_diffs: [], reviewed_hunks: [] })

function sessions(directory: string) {
  if (!existsSync(directory)) return []
  return (readdirSync(directory, { recursive: true }) as string[])
    .filter((name) => name.endsWith(".json"))
    .map((name) => {
      const file = path.join(directory, name)
      return { file, session: parseSession(readFileSync(file, "utf8")) as Session }
    })
}

/**
 * The tool keeps a mark while the lines it shows hash the same, which misses changes of whitespace, line ends and more.
 * So every saved review loses the marks of files that are not as they were last shown.
 */
export function unmarkChanged(directory: string, before: Map<string, string>, now: Map<string, string>) {
  for (const { file, session } of sessions(directory)) {
    const stale = Object.entries(session.files ?? {}).filter(([name]) => now.has(name) && now.get(name) !== before.get(name))
    for (const [, review] of stale) unmark(review)
    if (stale.length) writeFileSync(file, JSON.stringify(session))
  }
}

export function savedSession(directory: string, spec: string, commits: string[]) {
  const wanted = [...commits].sort().join()
  return sessions(directory)
    .filter(({ session }) => session.revision_spec === spec && [...(session.commit_range ?? [])].sort().join() === wanted)
    .sort((a, b) => b.session.updated_at.localeCompare(a.session.updated_at))[0]
}

/**
 * The tool runs `git diff` itself, so the environment has to keep submodules from being ignored and textconv from
 * rewriting files. Only a setting for the submodule or driver by name overrides `.gitmodules` or the config.
 */
function showFiles(repository: string) {
  const names = (pattern: string, source: string[] = []) => {
    const args = ["-C", repository, "config", ...source, "-z", "--name-only", "--get-regexp", pattern]
    return spawnSync("git", args, { encoding: "utf8" }).stdout.split("\0").filter(Boolean)
  }
  const submodules = [["-f", ".gitmodules"], ["--blob", ":.gitmodules"], ["--blob", "HEAD:.gitmodules"], []].flatMap(
    (source) => names("^submodule\\..*\\.(path|ignore)$", source),
  )
  const drivers = names("^diff\\..*\\.textconv$").map((name) => name.replace(/\.[^.]*$/, ""))
  const values = new Map([
    ["diff.ignoreSubmodules", "none"],
    ...submodules.map((name): [string, string] => [name.replace(/\.[^.]*$/, ".ignore"), "none"]),
    ...drivers.flatMap((driver): Array<[string, string]> => [[`${driver}.textconv`, "cat"], [`${driver}.cachetextconv`, "false"]]),
  ])
  // Git reads this one last, so it also wins over an inherited one.
  const settings = [...values].map(([key, value]) => `${quote(key)}=${quote(value)}`)
  return { GIT_CONFIG_PARAMETERS: [process.env.GIT_CONFIG_PARAMETERS, ...settings].filter(Boolean).join(" ") }
}

export function openTool(repository: string, spec: string, data: string) {
  const tool = Bun.spawnSync(["tuicr", "-r", spec], {
    cwd: repository,
    env: { ...process.env, ...showFiles(repository), XDG_DATA_HOME: data },
    stdio: ["inherit", "inherit", "inherit"],
  })
  if (tool.exitCode !== 0) throw new Error("The review tool failed")
}
