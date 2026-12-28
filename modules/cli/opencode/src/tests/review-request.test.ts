import { expect, test, spyOn } from "bun:test"
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, realpathSync } from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { review } from "../review/main.ts"
import { bwrapArgs } from "../sandbox/bwrap.ts"
import { prepare } from "../sandbox/launch.ts"
import { bundleBranch } from "../sandbox/review-request.ts"
import { tryLock } from "../shared/host.ts"
import { cloneAt, clonesRoot, git } from "../shared/clone.ts"
import { load } from "./harness.ts"
import { clone, commit, identity, repository } from "./repo.ts"

test("the review prompt is answerable with buttons", async () => {
  const plugin = await load()
  plugin.answers.push("pending")
  const done = plugin.requestReview()
  expect((await plugin.requestReview()).content).toContain("already")
  await done
  expect(plugin.forms.at(-1).fields[0].options.map((option: { value: string }) => option.value)).toEqual(["deny"])
  await plugin.close()
})

test("the next review needs a reply to every comment", async () => {
  const plugin = await load()
  writeFileSync(path.join(plugin.clone.host, "comments.json"), JSON.stringify([{ key: "k", text: "why?" }]))
  expect((await plugin.requestReview()).content).toContain("1. why?")
  await plugin.requestReview({ replies: [{ id: 1, reply: "because" }] })
  expect(readFileSync(path.join(plugin.clone.host, "replies.json"), "utf8")).toContain("because")
  await plugin.close()
})

test("after approval the clone sees the applied commits as origin's", async () => {
  const plugin = await load()
  plugin.answers.push("pending")
  const done = plugin.requestReview()
  await Bun.sleep(200)
  const applied = commit(plugin.clone.origin, "applied", "--allow-empty")
  writeFileSync(path.join(plugin.clone.host, "result.json"), JSON.stringify({ approved: true, message: "Approved" }))
  expect((await done).content).toBe("Approved")
  expect(git("--git-dir", plugin.clone.git, "rev-parse", "origin/main")).toBe(applied)
  await plugin.close()
})

const free = (file: string) => {
  const unlock = tryLock(file)
  unlock?.()
  return unlock !== undefined
}

test("the lock of a waiting review is gone however it ends", async () => {
  const plugin = await load()
  const lock = path.join(plugin.clone.host, "reviewing")
  const waiting = async (signal?: AbortSignal) => {
    plugin.answers.push("pending", "pending", "pending")
    const done = plugin.requestReview({}, signal)
    await Bun.sleep(200)
    expect(free(lock)).toBe(false)
    return { done }
  }
  await plugin.requestReview()
  expect(free(lock)).toBe(true)

  const answered = await waiting()
  writeFileSync(path.join(plugin.clone.host, "result.json"), JSON.stringify({ approved: false, message: "no" }))
  await answered.done
  expect(free(lock)).toBe(true)

  plugin.answers.length = 0
  const stop = new AbortController()
  const interrupted = await waiting(stop.signal)
  stop.abort()
  await interrupted.done.catch(() => {})
  expect(free(lock)).toBe(true)

  writeFileSync(path.join(plugin.clone.host, "comments.json"), "broken")
  await expect(plugin.requestReview()).rejects.toThrow()
  expect(free(lock)).toBe(true)
  await plugin.close()
})

test("another process's lock stays, and is free once that process is gone", async () => {
  const plugin = await load()
  const lock = path.join(plugin.clone.host, "reviewing")
  const module = path.join(import.meta.dir, "../shared/host.ts")
  const script = `import { tryLock } from "${module}"; tryLock("${lock}"); console.log(1); setInterval(() => {}, 1000)`
  const holder = Bun.spawn([process.execPath, "-e", script], { stdout: "pipe" })
  await holder.stdout.getReader().read()
  expect((await plugin.requestReview()).content).toContain("another window")
  holder.kill(9)
  await holder.exited
  expect(free(lock)).toBe(true)
  await plugin.close()
})

test("one review waits for a clone, also between two instances of the plugin", async () => {
  const first = await load()
  const second = await load(first.clone)
  first.answers.push("pending", "pending")
  const done = first.requestReview()
  await Bun.sleep(200)
  expect((await second.requestReview()).content).toContain("already")
  await done
  await first.close()
  await second.close()
})

test("writing the bundle does not share a temporary file", async () => {
  const plugin = await load()
  const bundle = path.join(plugin.clone.host, "agent.bundle")
  mkdirSync(`${bundle}.new`)
  await plugin.requestReview()
  expect(existsSync(bundle)).toBe(true)
  await plugin.close()
})

test("a detached HEAD is named as the problem", () => {
  const project = clone()
  git("-C", project.origin, "checkout", "-q", "--detach")
  expect(() => review(project.directory)).toThrow("detached HEAD")
})

function reviewed() {
  const project = clone()
  const bin = mkdtempSync("/tmp/opencode/tool-")
  writeFileSync(path.join(bin, "tuicr"), "#!/usr/bin/env bash\n")
  chmodSync(path.join(bin, "tuicr"), 0o755)
  const round = (script: string) => {
    const command = `${script} && ${bundleBranch}`
    const bundle = Bun.spawnSync(bwrapArgs({ clone: project, command, env: identity }))
    writeFileSync(path.join(project.host, "agent.bundle"), bundle.stdout)
    const before = process.env.PATH
    process.env.PATH = `${bin}:${before}`
    try {
      review(project.directory)
    } finally {
      process.env.PATH = before
    }
  }
  return { project, round }
}

test("a file that changed since it was shown is not left marked", () => {
  const { project, round } = reviewed()
  round("printf '\\ta\\n' > changed && echo b > kept && echo c > mode && git add . && git commit -qm a")
  const file = path.join(project.host, "tuicr/session.json")
  const marked = { reviewed: true, reviewed_diffs: [1], reviewed_hunks: ["h"] }
  const session = { files: { changed: marked, kept: marked, mode: marked, "Commit Message (abc)": marked } }
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(session))
  round("printf '        a\\n' > changed && chmod +x mode && git commit -qam b")
  const { files } = JSON.parse(readFileSync(file, "utf8"))
  const unmarked = { reviewed: false, reviewed_diffs: [], reviewed_hunks: [] }
  expect(files).toEqual({ ...session.files, changed: unmarked, mode: unmarked })

  rmSync(path.join(project.host, "shown.json"))
  round("true")
  expect(JSON.parse(readFileSync(file, "utf8")).files.kept).toEqual(unmarked)
}, 20000)

test("a bundle with a malformed object is refused", () => {
  const { project, round } = reviewed()
  // A tree holding `.git`.
  const bad =
    "blob=$(echo x | git hash-object -w --stdin | sed 's/../\\\\x&/g') && " +
    'tree=$(printf "100644 .git\\\\0$blob" | git hash-object -t tree -w --stdin --literally) && ' +
    "git update-ref HEAD $(git commit-tree -m bad -p HEAD $tree)"
  expect(() => round(bad)).toThrow("fetch")
  expect(spawnSync("git", ["-C", project.origin, "rev-parse", "--verify", "-q", "refs/agent/main"]).status).toBe(1)
})

test("an agent's branch is created from what the repository has, also on top of an earlier one", () => {
  const { project, round } = reviewed()
  const inOrigin = (...args: string[]) => git("-C", project.origin, ...args)
  const approve = spyOn(globalThis, "prompt").mockReturnValue("approve")
  const main = inOrigin("rev-parse", "main")
  try {
    round("git checkout -q -b one && echo a > a && git add a && git commit -qm a")
    const file = path.join(project.host, "tuicr/session.json")
    const commits = inOrigin("rev-list", "main..refs/agent/one").split("\n")
    const spec = "refs/agent-base/one..refs/agent/one"
    mkdirSync(path.dirname(file), { recursive: true })
    const saved = { updated_at: "1", revision_spec: spec, commit_range: commits, files: { a: { reviewed: true } } }
    writeFileSync(file, JSON.stringify(saved))
    round("true")
    expect(inOrigin("log", "--format=%s", "main..one")).toBe("a")
    round("git checkout -q -b two && echo b > b && git add b && git commit -qm b")
    expect(inOrigin("rev-parse", "refs/agent-base/two")).toBe(inOrigin("rev-parse", "one"))
    round("git checkout -q one && git branch -q -D two && git checkout -q -b two/copy")
    expect(inOrigin("rev-parse", "two/copy")).toBe(inOrigin("rev-parse", "one"))
    const detached = `git checkout -q --detach && ${bundleBranch}`
    const refused = Bun.spawnSync(bwrapArgs({ clone: project, command: detached, env: identity }))
    expect(refused.stderr.toString()).toContain("HEAD is detached")
  } finally {
    approve.mockRestore()
  }
  expect(inOrigin("rev-parse", "main")).toBe(main)
}, 20000)

test("a worktree's commits are applied to the user's branch, one review at a time", () => {
  const origin = repository()
  prepare(origin, { owner: 1 })
  const second = cloneAt(prepare(origin, { owner: process.pid }))!
  expect(second.slot).toBe(2)
  const script = `echo a > a && git add a && git commit -qm a && ${bundleBranch}`
  const bundle = Bun.spawnSync(bwrapArgs({ clone: second, command: script, env: identity }))
  writeFileSync(path.join(second.host, "agent.bundle"), bundle.stdout)
  const head = Bun.spawnSync(bwrapArgs({ clone: second, command: "git rev-parse HEAD" })).stdout.toString().trim()
  const bin = mkdtempSync("/tmp/opencode/tool-")
  writeFileSync(path.join(bin, "tuicr"), "#!/usr/bin/env bash\n")
  chmodSync(path.join(bin, "tuicr"), 0o755)
  const approve = spyOn(globalThis, "prompt").mockReturnValue("approve")
  const before = process.env.PATH
  process.env.PATH = `${bin}:${before}`
  const common = Bun.hash(realpathSync(path.join(origin, ".git"))).toString(16)
  const lock = path.join(clonesRoot(), `.applying-${common}`)
  try {
    const unlock = tryLock(lock)!
    expect(() => review(second.directory)).toThrow("Another review")
    unlock()
    expect(() => review(second.directory, true)).toThrow("no longer waiting")
    // The first round shows the files, so marks count from the next.
    review(second.directory)
    const marked = { reviewed: true }
    const saved = { updated_at: "1", revision_spec: "refs/heads/main..refs/agent/main", commit_range: [head], files: { a: marked } }
    mkdirSync(path.join(second.host, "tuicr"), { recursive: true })
    writeFileSync(path.join(second.host, "tuicr/session.json"), JSON.stringify(saved))
    review(second.directory)
  } finally {
    process.env.PATH = before
    approve.mockRestore()
  }
  expect(git("-C", origin, "rev-parse", "main")).toBe(head)
  expect(readFileSync(path.join(second.shared, "applied"), "utf8")).toBe(head)
  expect(free(lock)).toBe(true)
}, 20000)

test("a review does not answer a request that replaced the one it opened", () => {
  const { project, round } = reviewed()
  const approve = spyOn(globalThis, "prompt").mockImplementation(() => {
    writeFileSync(path.join(project.host, "request"), "another")
    return "approve"
  })
  const main = git("-C", project.origin, "rev-parse", "main")
  try {
    round("git checkout -q -b empty")
  } finally {
    approve.mockRestore()
  }
  expect(spawnSync("git", ["-C", project.origin, "rev-parse", "--verify", "-q", "empty"]).status).toBe(1)
  expect(existsSync(path.join(project.host, "result.json"))).toBe(false)
  expect(git("-C", project.origin, "rev-parse", "main")).toBe(main)
})
