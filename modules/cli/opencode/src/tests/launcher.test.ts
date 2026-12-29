import { expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { bwrapArgs } from "../sandbox/bwrap.ts"
import { launch, cloneToReview, prepare } from "../sandbox/launch.ts"
import { cloneAt, git } from "../shared/clone.ts"
import { hostFiles, identify } from "../shared/host.ts"
import { clone, commit, identity, repository } from "./repo.ts"

const dead = 999999999

function committed(directory: string, file: string, content: string) {
  writeFileSync(path.join(directory, file), content)
  commit(directory, file)
}

function resumable() {
  const origin = repository()
  git("-C", origin, "config", "user.name", "t")
  git("-C", origin, "config", "user.email", "t@t")
  committed(origin, "a", "one\n")
  return { origin, work: prepare(origin, { owner: dead }) }
}

test("a repository without commits is refused, and leaves no clone", () => {
  const directory = mkdtempSync("/tmp/opencode/empty-")
  git("init", "-q", directory)
  const before = readdirSync(process.env.OPENCODE_SANDBOX_CLONES!).length
  expect(() => launch(directory, [])).toThrow("no commits")
  expect(readdirSync(process.env.OPENCODE_SANDBOX_CLONES!).length).toBe(before)
})

test("a folder that is no repository is left as it is", () => {
  const directory = mkdtempSync("/tmp/opencode/plain-")
  expect(launch(directory, [])).toEqual([directory])
})

test("the launcher clones for a directory argument", () => {
  const origin = repository()
  const [cwd, ...args] = launch("/tmp/opencode", ["--standalone", origin])
  expect(args[0]).toBe("--standalone")
  expect(args[1]).not.toBe(origin)
  expect(args[1]).toContain("/work")
  expect(cwd).toBe("/tmp/opencode")
  expect(launch(origin, ["auth", "login"])).toEqual([origin, "auth", "login"])
  expect(launch(origin, [])[0]).toContain("/work")
})

test("flags that only print make no clone", () => {
  const origin = repository()
  expect(launch(origin, ["--version"])).toEqual([origin, "--version"])
})

test("the clone keeps the repository's identity", () => {
  const origin = repository()
  git("-C", origin, "config", "user.email", "work@example.test")
  expect(git("--git-dir", clone(origin).git, "config", "user.email")).toBe("work@example.test")
})

test("a directory in a clone is used as it is", () => {
  const origin = repository()
  const first = prepare(origin)
  writeFileSync(path.join(first, "kept"), "x")
  expect(prepare(first)).toBe(first)
  expect(readdirSync(first)).toContain("kept")
})

test("the session's branch is the base, and the clone follows it", () => {
  const origin = repository()
  git("-C", origin, "config", "user.name", "t")
  git("-C", origin, "config", "user.email", "t@t")
  const work = prepare(origin, { owner: dead })
  const host = path.join(path.dirname(work), "host")
  expect(hostFiles(host).base.read()).toBe("main")
  git("-C", origin, "checkout", "-q", "-b", "feature")
  writeFileSync(path.join(origin, "f"), "feature\n")
  commit(origin, "f")
  prepare(origin)
  expect(hostFiles(host).base.read()).toBe("feature")
  expect(readFileSync(path.join(work, "f"), "utf8")).toBe("feature\n")
})

test("a resumed clone gets the new commits and keeps unfinished work", () => {
  const { origin, work } = resumable()
  writeFileSync(path.join(work, "unfinished"), "x")
  committed(origin, "b", "two\n")
  expect(prepare(origin)).toBe(work)
  expect(readFileSync(path.join(work, "b"), "utf8")).toBe("two\n")
  expect(readFileSync(path.join(work, "unfinished"), "utf8")).toBe("x")
})

test("a resumed clone that conflicts is left for the agent", () => {
  const { origin, work } = resumable()
  writeFileSync(path.join(work, "c"), "mine\n")
  const clone = path.dirname(work)
  Bun.spawnSync(["git", `--git-dir=${clone}/git`, `--work-tree=${work}`, "add", "c"])
  Bun.spawnSync(["git", `--git-dir=${clone}/git`, `--work-tree=${work}`, "-c", "commit.gpgsign=false", "commit", "-qm", "c"])
  committed(origin, "c", "theirs\n")
  prepare(origin)
  expect(readFileSync(path.join(work, "c"), "utf8")).toContain("<<<<<<<")
  expect(existsSync(path.join(clone, "git/rebase-merge"))).toBe(true)
})

function branched() {
  const { origin, work } = resumable()
  git("-C", origin, "checkout", "-q", "-b", "feature")
  committed(origin, "f", "feature\n")
  return { origin, work, base: hostFiles(path.join(path.dirname(work), "host")).base }
}

test("a switch that fails stops the launch, and is tried again", () => {
  const { origin, work, base } = branched()
  writeFileSync(path.join(work, "f"), "in the way\n")
  expect(() => prepare(origin)).toThrow("could not switch to feature")
  expect(base.read()).toBe("main")
  rmSync(path.join(work, "f"))
  prepare(origin)
  expect(base.read()).toBe("feature")
  expect(readFileSync(path.join(work, "f"), "utf8")).toBe("feature\n")
})

test("a clone in a rebase keeps its base", () => {
  const { origin, work, base } = branched()
  mkdirSync(path.join(path.dirname(work), "git/rebase-merge"))
  prepare(origin)
  expect(base.read()).toBe("main")
})

test("a repository whose name starts with a dot has one clone", () => {
  const origin = path.join(mkdtempSync("/tmp/opencode/dot-"), ".dotfiles")
  git("init", "-q", "-b", "main", origin)
  commit(origin, "first", "--allow-empty")
  expect(prepare(origin, { owner: dead })).toBe(prepare(origin))
})

test("the value of a flag is not taken for the directory", () => {
  const origin = repository()
  for (const flag of ["--model", "-m", "--agent"]) {
    const [cwd, ...args] = launch(origin, [flag, "provider/model"])
    expect(cwd).toContain("/work")
    expect(args).toEqual([flag, "provider/model"])
  }
})

test("the arguments of a subcommand are not taken for the directory", () => {
  const origin = repository()
  for (const args of [
    ["--standalone", "run", "--model", "x", "summarize"],
    ["--server", "http://localhost:1", "run", "summarize"],
    ["--log-level", "debug", "mini"],
  ]) {
    const [cwd, ...rest] = launch(origin, args)
    expect(cwd).toContain("/work")
    expect(rest).toEqual(args)
  }
  expect(launch(origin, ["--standalone", "auth", "login"])).toEqual([origin, "--standalone", "auth", "login"])
})

test("a directory that leads out of the clone is replaced by its work folder", () => {
  const { origin, work } = resumable()
  mkdirSync(path.join(origin, "sub"))
  symlinkSync("/tmp/opencode", path.join(work, "sub"))
  expect(prepare(path.join(origin, "sub"), { owner: dead })).toBe(work)
})

test("words that look like printing flags still get a clone", () => {
  const origin = repository()
  for (const args of [["--prompt", "-h"], ["-s", "--version"], ["run", "--", "--help"], ["--log-level", "-v"]])
    expect(launch(origin, args)[0]).toContain("/work")
  for (const args of [["run", "--help"], ["--completions", "bash"], ["--completions=bash"]])
    expect(launch(origin, args)).toEqual([origin, ...args])
})

test("acp is found after global flags", () => {
  const origin = repository()
  for (const args of [["acp"], ["--log-level", "error", "acp"], ["--print-logs", "acp", "--login"]])
    expect(launch(origin, args)).toEqual(["acp"])
  expect(launch("/tmp/opencode", ["--log-level=error", "acp"])).toEqual(["acp"])
  expect(launch(origin, ["run", "acp"])[0]).toContain("/work")
})

test("review finds the clone by name, by path, and from the repository or the clone", () => {
  const origin = repository()
  const work = prepare(origin)
  const directory = path.dirname(work)
  expect(cloneToReview("/", path.basename(directory))).toBe(directory)
  expect(cloneToReview("/", directory)).toBe(directory)
  expect(() => cloneToReview(origin)).toThrow("No review is waiting")
  expect(() => cloneToReview(work)).toThrow("No review is waiting")
  hostFiles(path.join(directory, "host")).waiting.write(identify(process.pid))
  expect(cloneToReview(origin)).toBe(directory)
  expect(cloneToReview(work)).toBe(directory)
  expect(() => cloneToReview(repository())).toThrow("no clone")
})

test("a second process gets a worktree, which is kept", () => {
  const origin = repository()
  const first = prepare(origin, { owner: process.pid })
  const second = prepare(origin, { owner: 1 })
  expect(second).not.toBe(first)
  expect(path.dirname(second)).toBe(`${path.dirname(first)}@2`)
  const run = (command: string) => {
    const [bwrap, ...args] = bwrapArgs({ clones: [cloneAt(second)!], command, env: identity })
    return Bun.spawnSync([bwrap!, ...args]).stdout.toString()
  }
  expect(run("git symbolic-ref --short HEAD; git status --porcelain")).toBe("main@2\n")
  run("git gc -q && echo a > a && git add a && git commit -qm a")
  expect(run("git log --format=%s -1; git worktree list | wc -l")).toBe("a\n2\n")
  const [bwrap, ...args] = bwrapArgs({ clones: [cloneAt(first)!], command: "git worktree prune && git log --format=%s -1 main@2" })
  expect(Bun.spawnSync([bwrap!, ...args]).stdout.toString()).toBe("a\n")
  expect(run("git log --format=%s -1")).toBe("a\n")
  rmSync(path.join(path.dirname(second), "host/users/1"))
  expect(prepare(origin, { owner: 2 })).toBe(second)
})

test("a clone in use is not shared by starting inside it", () => {
  const work = prepare(repository(), { owner: 1 })
  expect(() => prepare(work, { owner: process.pid })).toThrow("in use")
})

test("a worktree is not given a branch that is checked out already, and is set up again", () => {
  const origin = repository()
  const first = prepare(origin, { owner: process.pid })
  const run = (command: string) => {
    const [bwrap, ...args] = bwrapArgs({ clones: [cloneAt(first)!], command, env: identity })
    Bun.spawnSync([bwrap!, ...args])
  }
  run("git checkout -q -b main@2")
  expect(() => prepare(origin, { owner: 1 })).toThrow("worktree could not be made")
  run("git checkout -q main")
  const second = prepare(origin, { owner: 1 })
  expect(path.dirname(second)).toBe(`${path.dirname(first)}@2`)
})

test("a clone is named after the folder, numbered when the name is taken", () => {
  const named = () => {
    const parent = mkdtempSync("/tmp/opencode/named-")
    const origin = path.join(parent, ".same@name")
    renameSync(repository(), origin)
    return path.basename(path.dirname(prepare(origin, { owner: 1 })))
  }
  expect([named(), named()]).toEqual(["same-name", "same-name-2"])
})
