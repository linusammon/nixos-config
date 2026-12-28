import { spawnSync } from "node:child_process"
import { realpathSync } from "node:fs"
import path from "node:path"
import { clonesRoot, git, layout, printable, printableName, refresh } from "../shared/clone.ts"
import { waits } from "../sandbox/launch.ts"
import { describe, hostFiles, tryLock } from "../shared/host.ts"
import { answerComments, verdict } from "./comments.ts"
import { apply, changedFiles, lines, looks, refusal } from "./gates.ts"
import { receipt, summary } from "./summary.ts"
import { openTool, reviewRange, savedSession, unmarkChanged } from "./tuicr.ts"

function attached(repository: string) {
  if (spawnSync("git", ["-C", repository, "symbolic-ref", "-q", "HEAD"]).status === 1)
    throw new Error(`${repository} has a detached HEAD; check out a branch and run this again`)
}

function bundledBranch(repository: string, bundle: string) {
  const heads = lines(git("-C", repository, "bundle", "list-heads", bundle)).map((line) => line.split(" "))
  const head = heads.find(([, ref]) => ref === "HEAD")?.[0]
  const names = heads.filter(([commit, ref]) => commit === head && ref?.startsWith("refs/heads/"))
  if (names.length !== 1) throw new Error("The commits name no branch to go to; request the review again")
  const name = names[0]![1]!.slice(11)
  git("check-ref-format", "--branch", name)
  return name
}

function clearRefs(repository: string, branch: string) {
  for (const root of ["refs/agent/", "refs/agent-base/"])
    for (const ref of lines(git("-C", repository, "for-each-ref", "--format=%(refname)", root))) {
      const other = ref.slice(root.length)
      if (other.startsWith(`${branch}/`) || branch.startsWith(`${other}/`)) git("-C", repository, "update-ref", "-d", ref)
    }
}

const tip = (repository: string, branch: string) =>
  spawnSync("git", ["-C", repository, "rev-parse", "-q", "--verify", `refs/heads/${branch}`], { encoding: "utf8" })
    .stdout.trim()

function startOf(repository: string, head: string) {
  const added = lines(git("-C", repository, "rev-list", "--topo-order", head, "--not", "--branches"))
  return added.length ? git("-C", repository, "rev-parse", `${added.at(-1)}^`) : head
}

// One at a time for a repository: its worktrees, also the user's, share its temporary refs.
export function review(clone: string, picked = false) {
  const { host, origin } = layout(clone)
  const common = realpathSync(path.resolve(origin, git("-C", origin, "rev-parse", "--git-common-dir")))
  const unlock = tryLock(path.join(clonesRoot(), `.applying-${Bun.hash(common).toString(16)}`))
  if (!unlock) throw new Error("Another review of this repository is open")
  try {
    if (picked && !waits(host)) throw new Error("That review is no longer waiting")
    reviewOne(clone, picked)
  } finally {
    unlock()
  }
}

function reviewOne(clone: string, picked: boolean) {
  const host = path.join(clone, "host")
  const files = hostFiles(host)
  const origin = files.origin.read()
  const request = files.request.read()
  const replaced = () => files.request.read() !== request || (picked && !waits(host))
  const gone = "That request was cancelled or replaced; run review again."
  const answer = (approved: boolean, message: string) => {
    files.result.write({ approved, message })
    console.log(printable(message))
  }
  attached(origin)
  const { shared, slot } = layout(clone)
  const { applied } = hostFiles(shared)
  const bundled = bundledBranch(origin, files.agentBundle)
  const branch = slot > 1 && bundled.endsWith(`@${slot}`) ? bundled.slice(0, -`@${slot}`.length) : bundled
  clearRefs(origin, branch)
  const ref = `refs/agent/${branch}`
  git("-C", origin, "-c", "fetch.fsckObjects=true", "fetch", "-q", "--no-write-fetch-head", files.agentBundle, `+HEAD:${ref}`)
  const head = git("-C", origin, "rev-parse", ref)
  const existing = tip(origin, branch)
  const base = existing || startOf(origin, head)
  const bare = !existing && base === head
  if (existing === head) return answer(false, "There is nothing to review.")
  const approved = applied.read()
  const early = refusal(origin, base, head, approved)
  if (early) {
    refresh({ host, origin })
    return answer(false, early)
  }

  const commits = lines(git("-C", origin, "rev-list", `${base}..${head}`))
  if (!bare && !commits.length) return answer(false, "There is nothing to review: the commits only drop earlier ones.")
  const target = existing ? `Onto branch ${branch}` : `New branch ${branch}`
  if (!bare) {
    const from = existing ? undefined : `refs/agent-base/${branch}`
    if (from) git("-C", origin, "update-ref", from, base)
    const spec = reviewRange(branch, from)
    const fork = git("-C", origin, "merge-base", base, head)
    answerComments(host, origin, spec, fork, head)
    const shown = looks(origin, base, head)
    unmarkChanged(files.tuicr, new Map(files.shown.exists() ? files.shown.read() : []), shown)
    files.shown.write([...shown])
    console.log(printable(target))
    console.log("Save with :w before quitting the review.")
    Bun.sleepSync(1500)
    if (replaced()) return console.log(gone)
    openTool(origin, spec, files.tuicr)
    if (replaced()) return console.log(gone)
    const changed = changedFiles(origin, fork, head)
    const { comments, unreviewed } = verdict(savedSession(files.tuicr, spec, commits)?.session, changed)
    if (comments.length) {
      files.comments.write(comments)
      files.round.write({ spec, commits, head })
      const next =
        "Reply to each through `request_review`, also if nothing changes. " +
        "Your commits are not applied until a review approves them."
      return answer(false, `Review comments:\n${comments.map(describe).join("\n")}\n\n${next}`)
    }
    if (unreviewed.length)
      return console.log(`Not marked reviewed: ${unreviewed.map(printableName).join(", ")}. Run this again.`)
  }

  console.log(`\n${printable(target)}`)
  console.log(`\n${summary(origin, base, head, process.stdout.columns || 80)}\n`)
  if (prompt("Type approve to apply ›") !== "approve") return console.log("Not approved. Run this again.")
  if (replaced()) return console.log(gone)

  // What was shown is what is applied, and only onto what it was compared with.
  const late =
    tip(origin, branch) !== existing
      ? "The branch moved during the review. Run `git fetch origin` and rebase."
      : refusal(origin, base, head, approved)
  if (late) return refresh({ host, origin }), answer(false, late)
  try {
    attached(origin)
    apply(origin, branch, existing, head)
  } catch (error) {
    return console.log(printable(`Nothing changed, commit or stash what is in the way and run this again. ${error}`))
  }
  applied.write([...approved, ...commits])
  files.result.write({ approved: true, message: `Approved and ${existing ? "applied to" : "created"} ${branch}.` })
  console.log(`\n${receipt(origin, branch, base, head, !existing)}`)
}
