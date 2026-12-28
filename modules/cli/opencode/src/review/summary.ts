import { spawnSync } from "node:child_process"
import { git, gitRaw, printable, printableName, quote } from "../shared/clone.ts"
import { everySubmodule, removed, special } from "./gates.ts"

type Commit = { hash: string; short: string; author: string; subject: string; body: string }
type File = { status: string; names: string[]; counts: string }

function log(repository: string, range: string): Commit[] {
  const format = "--format=%H%x00%h%x00%an <%ae>%x00%s%x00%b"
  const fields = gitRaw("-C", repository, "log", "--reverse", "--no-show-signature", "-z", format, range).split("\0")
  const commits: Commit[] = []
  for (let at = 0; at + 4 < fields.length; at += 5) {
    const [hash, short, author, subject, body] = fields.slice(at, at + 5) as [string, string, string, string, string]
    commits.push({ hash, short, author, subject, body })
  }
  return commits
}

const diff = (repository: string, before: string, after: string, ...format: string[]) =>
  gitRaw("-C", repository, "diff", everySubmodule, "--no-ext-diff", "--no-textconv", ...format, "-z", before, after)
    .split("\0")

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`

const counted = (added: number, deleted: number) =>
  [added && `+${added}`, deleted && `−${deleted}`].filter(Boolean).join(" ")

function changes(repository: string, before: string, after: string) {
  const numbers = diff(repository, before, after, "-M", "--numstat")
  const names = diff(repository, before, after, "-M", "--name-status")
  const files: File[] = []
  let [added, deleted] = [0, 0]
  for (let at = 0, number = 0; at + 1 < names.length; ) {
    const status = names[at++]![0]!
    const renamed = status === "R"
    const [plus, minus] = numbers[number]!.split("\t") as [string, string]
    number += renamed ? 3 : 1
    added += Number(plus) || 0
    deleted += Number(minus) || 0
    files.push({
      status: status === "T" ? "M" : status,
      names: names.slice(at, (at += renamed ? 2 : 1)).map(printableName),
      counts: plus === "-" ? "binary" : counted(Number(plus), Number(minus)),
    })
  }
  return { files, added, deleted }
}

export function cut(text: string, room: number) {
  const characters = [...text]
  if (characters.length <= room) return text
  const head = Math.floor((room - 1) / 3)
  return `${characters.slice(0, head).join("")}…${characters.slice(head + 1 - room).join("")}`
}

const cutNames = (names: string[], room: number) =>
  names.map((name) => cut(name, Math.floor((room - 3 * (names.length - 1)) / names.length))).join(" → ")

function wrap(text: string, indent: string, width: number) {
  return text.split("\n").flatMap((line) => {
    const lead = line.match(/^ */)![0]
    const room = Math.max(width - indent.length, 20)
    const wrapped: string[] = []
    let rest = line
    while (rest.length > room) {
      let at = rest.lastIndexOf(" ", room)
      if (at <= lead.length) at = rest.indexOf(" ", Math.max(room, lead.length + 1))
      if (at < 0) break
      wrapped.push(rest.slice(0, at).trimEnd())
      rest = lead + rest.slice(at).trimStart()
    }
    return [...wrapped, rest].map((part) => (part ? indent + part : ""))
  })
}

function paired(old: Commit[], commits: Commit[]) {
  const only = (list: Commit[], subject: string) => {
    const found = list.filter((commit) => commit.subject === subject)
    return found.length === 1 ? found[0] : undefined
  }
  const pairs = commits.flatMap((commit) => {
    const before = only(old, commit.subject)
    return before && only(commits, commit.subject) ? [{ before, commit }] : []
  })
  return {
    amended: pairs,
    added: commits.filter((commit) => !pairs.some((pair) => pair.commit === commit)),
    dropped: old.filter((commit) => !pairs.some((pair) => pair.before === commit)),
  }
}

function checks(repository: string, base: string, head: string): Array<[string, string, string]> {
  const found: Array<[string, string, string]> = removed(repository, base, head).map((file) => [
    "undone",
    file,
    " (your change, not in the review)",
  ])
  const fields = diff(repository, base, head, "--raw", "--no-renames")
  for (let at = 0; at + 1 < fields.length; at += 2) {
    const [meta, file] = [fields[at]!, fields[at + 1]!]
    if (!special(meta).length) continue
    const [before, after] = meta.slice(1).split(" ") as [string, string]
    const kind = { "120000": "symlink", "160000": "submodule", "100755": "executable" }[after]
    if (after === "000000") found.push(["submodule", file, " → removed"])
    else if (before === "000000") found.push([`new ${kind}`, file, ""])
    else if (before !== after) found.push(["mode change", file, ` → ${kind ?? "regular file"}`])
    else found.push([kind!, file, after === "160000" ? " → new commit" : " → new target"])
  }
  return found
}

export function summary(repository: string, base: string, head: string, width: number) {
  const commits = log(repository, `${base}..${head}`)
  const { amended, added, dropped } = paired(log(repository, `${head}..${base}`), commits)
  const total = changes(repository, base, head)
  const short = (commit: string) => git("-C", repository, "rev-parse", "--short", commit)
  const ident = spawnSync("git", ["-C", repository, "var", "GIT_AUTHOR_IDENT"], { encoding: "utf8" })
  const user = ident.status === 0 ? ident.stdout.replace(/ \d+ [+-]\d+\n$/, "") : undefined

  const touched = new Map(
    [...amended.map(({ before, commit }) => [before.hash, commit] as const), ...added.map((commit) => [`${commit.hash}^`, commit] as const)]
      .map(([from, commit]) => [commit, changes(repository, from, commit.hash).files]),
  )
  const all = [...touched.values()].flat()
  const counts = Math.max(0, ...all.map((file) => file.counts.length))
  const room = Math.max(width - 9 - counts, 20)
  const column = Math.max(0, ...all.map((file) => [...cutNames(file.names, room)].length))
  const listed = (commit: Commit) =>
    touched.get(commit)!.map(({ status, names, counts }) => {
      const name = cutNames(names, room)
      return `    ${status} ${name}${counts && `${" ".repeat(column - [...name].length + 3)}${counts}`}`
    })
  const described = (commit: Commit, ref = commit.short) => [
    ...wrap(`${ref}   ${printableName(commit.subject)}`, "  ", width),
    ...(commit.author === user ? [] : wrap(`by ${printableName(commit.author)}`, "  ", width)),
    ...(commit.body.trim() ? wrap(printable(commit.body).trimEnd(), "    ", width) : []),
  ]
  const found = checks(repository, base, head)
  const labels = Math.max(0, ...found.map(([label]) => label.length))
  const sections: Array<[string, string[][]]> = [
    ["AMENDED", amended.map(({ before, commit }) => [...described(commit, `${before.short} → ${commit.short}`), ...listed(commit)])],
    ["NEW", added.map((commit) => [...described(commit), ...listed(commit)])],
    ["DROPPED", dropped.map((commit) => described(commit))],
    ["CHECK", found.length ? [found.map(([label, file, what]) => {
      const name = cut(printableName(file), Math.max(width - labels - 5 - what.length, 20))
      return `  ${label.padEnd(labels)}   ${name}${what}`
    })] : []],
  ]

  const totals = [
    amended.length && `${amended.length} amended`,
    added.length && `${added.length} new`,
    dropped.length && `${dropped.length} dropped`,
    total.files.length && plural(total.files.length, "file"),
    counted(total.added, total.deleted),
  ]
  const uncommitted = gitRaw(
    "-C", repository, "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", everySubmodule,
  ).split("\0").filter(Boolean).length
  return [
    `${short(base)} → ${short(head)}`,
    totals.filter(Boolean).join(" · "),
    ...sections.flatMap(([title, entries]) =>
      entries.length ? ["", title, ...entries.flatMap((entry) => ["", ...entry])] : [],
    ),
    ...(uncommitted
      ? ["", `Your ${plural(uncommitted, "uncommitted file")} ${uncommitted === 1 ? "stays as it is" : "stay as they are"}.`]
      : []),
  ].join("\n")
}

export function receipt(repository: string, branch: string, base: string, head: string, created = false) {
  const commits = Number(git("-C", repository, "rev-list", "--count", `${base}..${head}`))
  const files = changes(repository, base, head).files.length
  const short = git("-C", repository, "rev-parse", "--short", base)
  // A reset would move whichever branch is checked out.
  const name = /^[\w./-]+$/.test(branch) ? branch : quote(branch)
  const undo = created
    ? `git branch -D ${name}`
    : git("-C", repository, "symbolic-ref", "--short", "HEAD") === branch
      ? `git reset --keep ${short}`
      : `git branch -f ${name} ${short}`
  return `✓ Applied ${plural(commits, "commit")}, ${plural(files, "file")}\n  undo   ${printable(undo)}`
}
