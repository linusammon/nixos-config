import { afterEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileSandbox } from "../sandbox/bwrap.ts"
import { cloneAt, clonesRoot, git } from "../shared/clone.ts"
import { prepare } from "../sandbox/launch.ts"
import { identify } from "../shared/host.ts"
import { load } from "./harness.ts"
import { clone, commit, repository } from "./repo.ts"

type Plugin = Awaited<ReturnType<typeof load>>

const startOf = (pid: number) => identify(pid).split(":")[1]!

const record = (sessionID = "session") => path.join(clonesRoot(), ".sessions", `${sessionID}.json`)
afterEach(() => rmSync(record(), { force: true }))

async function add(plugin: Plugin, target: string, extra: { create?: boolean } = {}) {
  plugin.answers.push("session")
  const { content } = await plugin.addRepo({ path: target, reason: "test", ...extra })
  const work = content.match(/Your clone of it is (.*); work there/)?.[1]
  if (!work) throw new Error(content)
  return work
}

async function sandboxed(plugin: Plugin, script: string) {
  const id = "shell-call"
  await plugin.before("shell", {}, id)
  const settings = await plugin.command(id)
  const env = { ...process.env, OPENCODE_SANDBOX: settings, OPENCODE_SANDBOX_FILTER: plugin.filter() }
  const shell = path.join(import.meta.dir, "../sandbox/sandbox-shell")
  const result = Bun.spawnSync([shell, "-c", script], { cwd: plugin.project, env })
  await plugin.after("shell", id)
  return result.stdout.toString()
}

function workspace() {
  const folder = realpathSync(mkdtempSync("/tmp/opencode/work-"))
  const make = (name: string) => {
    const directory = path.join(folder, name)
    git("init", "-q", "-b", "main", directory)
    writeFileSync(path.join(directory, "file"), name)
    commit(directory, "first")
    return directory
  }
  return { folder, front: make("front"), back: make("back") }
}

test("an added repository is changed in a clone, not in the original", async () => {
  const plugin = await load()
  const other = repository()
  const work = await add(plugin, other)
  expect(plugin.forms.at(-1).fields[0].options.map((option: { value: string }) => option.value)).toEqual(["deny", "session"])
  expect((await plugin.permission("edit", [`${work}/new`], "edit", "ask")).effect).not.toBe("deny")
  expect((await plugin.permission("edit", [`${other}/new`])).effect).toBe("deny")
  expect((await plugin.permission("edit", [`${work}/.git/config`])).effect).toBe("deny")
  const script = `cd ${work} && echo a > a && git add a && git commit -qm a && git fetch -q && git log --format=%s -1; echo x > ${other}/x || echo refused`
  expect(await sandboxed(plugin, script)).toBe("a\nrefused\n")
  expect(existsSync(path.join(other, "x"))).toBe(false)
  await plugin.close()
})

test("the starting clone and an added one each reach their own origin", async () => {
  const plugin = await load()
  const other = repository()
  commit(other, "theirs", "--allow-empty")
  const work = await add(plugin, other)
  const script = `git fetch -q && git log --format=%s -1 origin/main; cd ${work} && git fetch -q && git log --format=%s -1 origin/main`
  expect(await sandboxed(plugin, script)).toBe("first\ntheirs\n")
  await plugin.close()
})

test("a clone made with the shared origin path is switched when it is added", async () => {
  const old = clone()
  git("--git-dir", old.git, "config", "remote.origin.url", "/tmp/origin.bundle")
  Bun.spawnSync(["rm", "-r", path.join(old.host, "users")])
  const plugin = await load()
  const work = await add(plugin, old.origin)
  expect(work).toBe(old.work)
  expect(await sandboxed(plugin, `cd ${work} && git fetch -q && echo fetched`)).toBe("fetched\n")
  await plugin.close()
})

test("the starting clone is switched too, also from inside it and for a worktree", async () => {
  const old = clone()
  const share = () => git("--git-dir", old.git, "config", "remote.origin.url", "/tmp/origin.bundle")
  const fetches = async (work: string) => {
    const plugin = await load(cloneAt(work)!)
    expect(await sandboxed(plugin, "git fetch -q && echo fetched")).toBe("fetched\n")
    await plugin.close()
  }
  share()
  await fetches(prepare(old.origin, { owner: 1 }))
  share()
  rmSync(path.join(old.host, "users"), { recursive: true })
  await fetches(prepare(old.work))
})

test("what cannot be looked at or read is answered, not thrown", async () => {
  const plugin = await load()
  mkdirSync(path.dirname(record()), { recursive: true })
  const loop = `${repository()}-loop`
  symlinkSync(loop, loop)
  expect((await plugin.addRepo({ path: loop, reason: "test" })).content).toContain("Could not add")
  await plugin.close()
  for (const saved of ["{}", "[null]", '[{"origin":1}]']) {
    writeFileSync(record(), saved)
    const resumed = await load()
    await resumed.before("read", {}, "noted")
    expect(JSON.stringify(await resumed.after("read", "noted"))).toContain("could not be read")
    await resumed.close()
  }
})

test("without approval nothing is added or created", async () => {
  const plugin = await load()
  const other = repository()
  const fresh = `${other}-new`
  expect((await plugin.addRepo({ path: other, reason: "test" })).content).toContain("denied")
  expect((await plugin.addRepo({ path: fresh, reason: "test", create: true })).content).toContain("denied")
  expect(existsSync(fresh)).toBe(false)
  expect((await plugin.permission("edit", [`${other}/new`])).effect).toBe("deny")
  await plugin.close()
})

test("repositories a command could have written are refused unasked", async () => {
  const plugin = await load()
  const link = `${repository()}-link`
  symlinkSync(plugin.project, link)
  const temporary = process.env.OPENCODE_SANDBOX_TMP!
  git("init", "-q", path.join(temporary, "planted"))
  for (const target of [plugin.project, link, path.join(temporary, "planted")]) {
    expect((await plugin.addRepo({ path: target, reason: "test" })).content).toMatch(/holds the sandbox's clones|sandbox writes/)
  }
  const made = await plugin.addRepo({ path: path.join(temporary, "new"), reason: "test", create: true })
  expect(made.content).toContain("sandbox writes")
  expect(plugin.asked).toEqual([])
  await plugin.close()
})

test("a new repository gets a first commit, and nothing existing is overwritten", async () => {
  const plugin = await load()
  const target = path.join(realpathSync(mkdtempSync("/tmp/opencode/new-")), "split")
  const work = await add(plugin, target, { create: true })
  expect(git("-C", target, "log", "--format=%s")).toBe("chore: initial commit")
  expect(cloneAt(work)!.origin).toBe(target)
  expect((await plugin.addRepo({ path: target, reason: "test", create: true })).content).toContain("not an empty directory")
  await plugin.close()
})

test("an empty directory can become a repository, also the one the session is in", async () => {
  const folder = realpathSync(mkdtempSync("/tmp/opencode/empty-"))
  const plugin = await load(clone(), folder)
  const work = await add(plugin, folder, { create: true })
  expect(git("-C", folder, "log", "--format=%s")).toBe("chore: initial commit")
  expect((await plugin.permission("edit", [`${work}/new`], "edit", "ask")).effect).not.toBe("deny")
  expect((await plugin.permission("edit", [`${folder}/new`])).effect).toBe("deny")
  await plugin.close()
})

test("a name that does not show, or looks like another, is refused", async () => {
  const plugin = await load()
  const other = repository()
  for (const target of [`${other} `, `${other}\u200b`, `${other}\u202e`, `${other}\u200a`, `${other}\n`]) {
    const { content } = await plugin.addRepo({ path: target, reason: "test", create: true })
    expect(content).toContain("do not show")
    expect(existsSync(target)).toBe(false)
  }
  expect(plugin.asked).toEqual([])
  await plugin.close()
})

test("the Nix store, temporary folders and folders around them are refused", async () => {
  const plugin = await load()
  const elsewhere = path.join(mkdtempSync("/tmp/opencode/nested-"), "opencode-private-other/repo")
  mkdirSync(elsewhere, { recursive: true })
  const store = path.dirname(realpathSync(Bun.which("bash")!))
  for (const target of [store, elsewhere])
    expect((await plugin.addRepo({ path: target, reason: "test" })).content).toMatch(/Nix store|sandbox writes/)
  expect(plugin.asked).toEqual([])
  await plugin.close()
})

test("a read grant around an added repository does not show its original", async () => {
  const around = realpathSync(mkdtempSync("/tmp/opencode/around-"))
  const origin = path.join(around, "repo")
  git("init", "-q", "-b", "main", origin)
  commit(origin, "first", "--allow-empty")
  writeFileSync(path.join(origin, ".env"), "secret")
  writeFileSync(path.join(around, "beside"), "seen")
  const plugin = await load()
  await add(plugin, origin)
  plugin.answers.push("session")
  await plugin.requestAccess({ path: around, reason: "test" })
  expect((await plugin.permission("read", [`${around}/beside`])).effect).toBe("allow")
  expect((await plugin.permission("read", [`${origin}/.env`])).effect).toBe("deny")
  expect((await plugin.requestAccess({ path: origin, reason: "test" })).content).toContain("never")
  expect(await sandboxed(plugin, `cat ${around}/beside; cat ${origin}/.env || echo ' hidden'`)).toBe("seen hidden\n")
  await plugin.close()
})

test("the review names the repository it writes to", async () => {
  const plugin = await load()
  const other = repository()
  await add(plugin, other)
  plugin.answers.push("deny")
  await plugin.requestReview({ repo: other })
  expect(plugin.forms.at(-1).fields[0].title).toContain(other)
  await plugin.close()
})

test("adding the same repository twice at once adds it once", async () => {
  const plugin = await load()
  const other = repository()
  plugin.answers.push("session", "session")
  const input = { path: other, reason: "test" }
  await Promise.all([plugin.addRepo(input), plugin.addRepo(input)])
  plugin.answers.push("once")
  expect((await plugin.requestSync({ repo: other })).content).toContain("run git fetch")
  await plugin.close()
})

test("a resumed session has its added repositories again, until it is deleted", async () => {
  const plugin = await load()
  const work = await add(plugin, repository())
  await plugin.close()
  const resumed = await load(plugin.clone)
  expect((await resumed.permission("edit", [`${work}/new`], "edit", "ask")).effect).not.toBe("deny")
  await resumed.emit("session.deleted", { sessionID: "session" })
  await Bun.sleep(50)
  expect(existsSync(record())).toBe(false)
  expect((await resumed.permission("edit", [`${work}/new`])).effect).toBe("deny")
  await resumed.close()
})

test("another session cannot use an added clone", async () => {
  const plugin = await load()
  const work = await add(plugin, repository())
  const event = { sessionID: "other", resources: [`${work}/file`], source: { id: "call" }, effect: "allow", message: "" }
  for (const action of ["read", "edit"])
    expect((await plugin.run("permission.evaluate", { ...event, action })).effect).toBe("deny")
  await plugin.close()
})

test("a resumed session gets the same worktree, or is told it is taken", async () => {
  const other = clone()
  const users = (directory: string) => path.join(directory, "host/users")
  rmSync(users(other.directory), { recursive: true })
  prepare(other.origin, { owner: 1 })
  const plugin = await load()
  const work = await add(plugin, other.origin)
  expect(work).toBe(path.join(`${other.directory}@2`, "work"))
  writeFileSync(path.join(work, "unfinished"), "x")
  await plugin.close()

  for (const directory of [other.directory, `${other.directory}@2`]) rmSync(users(directory), { recursive: true })
  const resumed = await load(plugin.clone)
  expect((await resumed.permission("edit", [`${work}/unfinished`], "edit", "ask")).effect).not.toBe("deny")
  await resumed.close()

  rmSync(users(`${other.directory}@2`), { recursive: true })
  mkdirSync(users(`${other.directory}@2`))
  writeFileSync(path.join(users(`${other.directory}@2`), "1"), startOf(1))
  const blocked = await load(plugin.clone)
  expect((await blocked.permission("edit", [`${other.directory}/work/new`])).effect).toBe("deny")
  await blocked.before("read", {}, "noted")
  const result = await blocked.after("read", "noted")
  expect(JSON.stringify(result)).toContain("in use by another process")
  await blocked.close()
})

test("an added clone whose origin cannot be changed is not opened", async () => {
  const old = clone()
  git("--git-dir", old.git, "config", "remote.origin.url", "/tmp/origin.bundle")
  writeFileSync(path.join(old.common, "config.lock"), "")
  rmSync(path.join(old.host, "users"), { recursive: true })
  const plugin = await load()
  plugin.answers.push("session")
  expect((await plugin.addRepo({ path: old.origin, reason: "test" })).content).toContain("origin could not be changed")
  await plugin.close()
})

test("a record that cannot be read is reported, not thrown", async () => {
  mkdirSync(path.dirname(record()), { recursive: true })
  writeFileSync(record(), "[")
  const plugin = await load()
  await plugin.before("read", {}, "noted")
  expect(JSON.stringify(await plugin.after("read", "noted"))).toContain("could not be read")
  await plugin.close()
})

test("review and sync take the repository named, and no other", async () => {
  const plugin = await load()
  const other = repository()
  const work = await add(plugin, other)
  for (const repo of [path.basename(other), other, work]) {
    plugin.answers.push("once")
    expect((await plugin.requestSync({ repo })).content).toContain(`In ${work},`)
  }
  for (const repo of ["nonexistent", "./nonexistent", "~/nonexistent"]) {
    expect((await plugin.requestSync({ repo })).content).toContain("does not name one repository")
    expect((await plugin.requestReview({ repo })).content).toContain("does not name one repository")
  }
  plugin.answers.push("once")
  expect((await plugin.requestSync()).content).toContain(`In ${plugin.clone.work},`)
  await plugin.close()
})

test("a plain folder gets clones of the repositories in it, reviewed by name", async () => {
  const { folder, front, back } = workspace()
  const plugin = await load(clone(), folder)
  const first = await add(plugin, front)
  const second = await add(plugin, back)
  expect((await plugin.permission("edit", [`${first}/file`], "edit", "ask")).effect).not.toBe("deny")
  expect((await plugin.permission("edit", [`${front}/file`])).effect).toBe("deny")
  const script = `cat ${first}/file ${second}/file; echo x > ${front}/file || echo ' refused'`
  expect(await sandboxed(plugin, script)).toBe("frontback refused\n")
  expect((await plugin.requestReview()).content).toContain("Name the repository")
  plugin.answers.push("deny")
  expect((await plugin.requestReview({ repo: back })).content).not.toContain("Name the repository")
  expect(readFileSync(path.join(path.dirname(second), "host/request"), "utf8")).not.toBe("")
  expect(existsSync(path.join(path.dirname(first), "host/request"))).toBe(false)
  await plugin.close()
})

test("a link from an added clone to the outside is not followed by name", async () => {
  const plugin = await load()
  const work = await add(plugin, repository())
  const secret = mkdtempSync("/tmp/opencode/secret-")
  mkdirSync(path.join(work, "sub"))
  symlinkSync(secret, path.join(work, "sub/out"))
  expect((await plugin.permission("read", [`${work}/sub/out`])).effect).toBe("deny")
  await plugin.close()
})

test("file tools write an added clone, but not its Git folder or the original", () => {
  const [main, other] = [clone(), clone()]
  const tools = [...new Set(["cat", "bash"].map((name) => path.dirname(realpathSync(Bun.which(name)!))))].join(":")
  const box = fileSandbox({ cwd: main.work, clones: () => [main, other], grants: () => [], bwrap: "bwrap", tools })
  const writes = (file: string) => Bun.spawnSync(box.wrap(["sh", "-c", 'echo x > "$1"', "sh", file])).exitCode === 0
  expect(writes(path.join(other.work, "new"))).toBe(true)
  expect(writes(path.join(other.work, ".git/new"))).toBe(false)
  expect(writes(path.join(other.origin, "new"))).toBe(false)
  expect(existsSync(path.join(other.origin, "new"))).toBe(false)
})

test("creating inside a repository says so, and a path that became a link is left", async () => {
  const plugin = await load()
  const around = realpathSync(repository())
  plugin.answers.push("deny")
  await plugin.addRepo({ path: `${around}/inner`, reason: "test", create: true })
  expect(plugin.asked.at(-1)).toContain(`inside the one at ${around}`)
  const target = `${around}-new`
  const elsewhere = mkdtempSync("/tmp/opencode/elsewhere-")
  plugin.answers.push("pending", "session")
  const done = plugin.addRepo({ path: target, reason: "test", create: true })
  await Bun.sleep(100)
  symlinkSync(elsewhere, target)
  expect((await done).content).toContain("has become a link")
  expect(existsSync(path.join(elsewhere, ".git"))).toBe(false)
  await plugin.close()
})
