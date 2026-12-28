import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileSandbox } from "../sandbox/bwrap.ts"
import type { Clone } from "../shared/clone.ts"
import { load } from "./harness.ts"
import { clone, repository } from "./repo.ts"

const tools = [...new Set(["cat", "find", "bash"].map((name) => path.dirname(realpathSync(Bun.which(name)!))))].join(":")
// Bun keeps the home directory it started with, so the fake one is named through these.
const set = ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "GIT_CONFIG_GLOBAL"]
const saved = set.map((name) => process.env[name])

let home: string, secret: string, granted: string, ignore: string, repo: Clone

beforeAll(() => {
  home = realpathSync(mkdtempSync("/tmp/opencode/home-"))
  process.env.XDG_CONFIG_HOME = path.join(home, "config")
  process.env.XDG_DATA_HOME = path.join(home, "data")
  process.env.GIT_CONFIG_GLOBAL = path.join(home, "gitconfig")
  secret = path.join(home, "secret")
  granted = path.join(home, "granted")
  ignore = path.join(home, "ignored")
  mkdirSync(secret)
  mkdirSync(granted)
  writeFileSync(path.join(granted, "lib"), "library")
  writeFileSync(ignore, "*.log\n")
  writeFileSync(path.join(home, "gitconfig"), `[core]\n\texcludesFile = ${ignore}\n[user]\n\tname = t\n`)
  mkdirSync(path.join(home, "config/opencode"), { recursive: true })
  writeFileSync(path.join(home, "config/opencode/AGENTS.md"), "mine")
  repo = clone()
})

afterAll(() => {
  set.forEach((name, at) => {
    if (saved[at] === undefined) delete process.env[name]
    else process.env[name] = saved[at]
  })
  rmSync(home, { recursive: true, force: true })
})

function sandbox(grants: string[] = [], folder?: string) {
  const box = fileSandbox({ clone: folder ? undefined : repo, folder, cwd: folder ?? repo.work, grants: () => grants.map((path) => ({ path })), bwrap: "bwrap", tools })
  const run = (script: string, args: string[], input?: string, cwd?: string) => {
    const result = Bun.spawnSync(box.wrap(["sh", "-c", script, "sh", ...args], cwd), {
      stdin: input === undefined ? "ignore" : Buffer.from(input),
    })
    return { code: result.exitCode, out: result.stdout.toString(), err: result.stderr.toString() }
  }
  return { box, run }
}

/** A file in the clone whose folder or self is a link out of it, as if swapped in after the host's check. */
function planted() {
  writeFileSync(path.join(secret, "key"), "secret")
  const directory = mkdtempSync(path.join(repo.work, "swap-"))
  symlinkSync(secret, path.join(directory, "dir"))
  symlinkSync(path.join(secret, "key"), path.join(directory, "file"))
  return { directory, under: path.join(directory, "dir/key"), file: path.join(directory, "file") }
}

const intact = () => {
  expect(readFileSync(path.join(secret, "key"), "utf8")).toBe("secret")
  expect(existsSync(path.join(secret, "new"))).toBe(false)
}

describe("escapes by a path swapped for a link", () => {
  for (const [name, script] of [
    ["read", 'cat -- "$1"'],
    ["write", 'printf owned > "$1"'],
    ["append", 'printf owned >> "$1"'],
  ])
    test(name!, () => {
      const { under, file } = planted()
      for (const target of [under, file]) {
        const result = sandbox().run(script!, [target])
        expect(result.code).not.toBe(0)
        expect(result.out).not.toContain("secret")
      }
      intact()
    })

  test("list, mkdir and a new file", () => {
    const { directory } = planted()
    const dir = path.join(directory, "dir")
    expect(sandbox().run('find -H "$1" -mindepth 1', [dir]).out).toBe("")
    expect(sandbox().run('mkdir -p -- "$1"', [path.join(dir, "new")]).code).not.toBe(0)
    expect(sandbox().run('printf owned > "$1"', [path.join(dir, "new")]).code).not.toBe(0)
    intact()
  })

  test("remove and move", () => {
    const { directory, under } = planted()
    sandbox().run('rm -rf -- "$1"', [under])
    expect(sandbox().run('mv -- "$1" "$2"', [under, path.join(directory, "moved")]).code).not.toBe(0)
    intact()
  })

  test("a folder to search in is not replaced by another", () => {
    const { directory } = planted()
    const result = sandbox().run("cat key", [], undefined, path.join(directory, "dir"))
    expect(result).toMatchObject({ code: 70, out: "" })
  })
})

describe("mounts", () => {
  test("a sandbox that does not start is no empty search result", () => {
    const box = fileSandbox({ folder: path.join(home, "gone"), cwd: home, grants: () => [], bwrap: "bwrap", tools })
    const missing = Bun.spawnSync(box.wrap(["sh", "-c", "exit 1"], path.join(home, "gone")))
    expect(missing.exitCode).toBe(70)
    const broken = fileSandbox({ cwd: home, grants: () => [], bwrap: "bwrap", tools })
    const argv = broken.wrap(["true"])
    argv.splice(argv.indexOf("--unshare-all"), 0, "--ro-bind", path.join(home, "gone"), "/gone")
    expect(Bun.spawnSync(argv).exitCode).toBe(70)
    expect(sandbox().run("exit 1", []).code).toBe(1)
  })

  test("a global gitignore that disappears", () => {
    writeFileSync(ignore, "*.log\n")
    const { run } = sandbox()
    rmSync(ignore)
    expect(run("true", [])).toMatchObject({ code: 0, err: "" })
    writeFileSync(ignore, "*.tmp\n")
    expect(run('cat "$XDG_CONFIG_HOME/git/ignore"', []).out).toBe("*.tmp\n")
    writeFileSync(ignore, "*.log\n")
  })

  test("configured instructions, but not through links in the project or other clones", () => {
    const notes = path.join(home, "notes.md")
    writeFileSync(notes, "notes")
    writeFileSync(path.join(secret, "key"), "secret")
    const other = clone()
    const planted = [path.join(repo.work, "planted.md"), path.join(other.work, "planted.md")]
    for (const link of planted) symlinkSync(path.join(secret, "key"), link)
    const { box, run } = sandbox()
    for (const file of [notes, ...planted]) box.allow(file)
    expect(run('cat -- "$1"', [notes]).out).toBe("notes")
    expect(run('cat -- "$1"', [path.join(secret, "key")]).code).not.toBe(0)
    rmSync(planted[0]!)
  })

  test("only the clone is written, not its .git", () => {
    const file = path.join(repo.work, "new")
    expect(sandbox().run('cat > "$1"', [file], "text").code).toBe(0)
    expect(readFileSync(file, "utf8")).toBe("text")
    expect(sandbox([granted]).run('printf x > "$1"', [path.join(granted, "lib")]).code).not.toBe(0)
    for (const target of [path.join(repo.work, ".git/config"), path.join(home, "stray"), "/tmp/stray", "/stray"])
      expect(sandbox([granted]).run('printf x > "$1"', [target]).code).not.toBe(0)
    expect(sandbox().run('find "$1" -mindepth 1', [path.join(repo.work, ".git")]).out).toBe("")
  })

  test("grants are read, and nothing else", () => {
    expect(sandbox([granted]).run('cat -- "$1"', [path.join(granted, "lib")]).out).toBe("library")
    expect(sandbox().run('cat -- "$1"', [path.join(granted, "lib")]).code).not.toBe(0)
  })

  test("a grant around the fake home hides the original and the other clones", () => {
    const other = clone()
    writeFileSync(path.join(repo.origin, "file"), "original")
    writeFileSync(path.join(other.work, "file"), "other")
    const { run } = sandbox([home, "/tmp/opencode"])
    expect(run('cat -- "$1"', [path.join(granted, "lib")]).out).toBe("library")
    for (const file of [path.join(repo.origin, "file"), path.join(other.work, "file")]) {
      expect(run('cat -- "$1"', [file]).code).not.toBe(0)
      expect(run('printf x > "$1"', [file]).code).not.toBe(0)
    }
    expect(run('printf x > "$1"', [path.join(repo.work, "new")]).code).toBe(0)
  })

  test("instruction files and the global gitignore", () => {
    const { run } = sandbox()
    expect(run('cat -- "$1"', [path.join(home, "config/opencode/AGENTS.md")]).out).toBe("mine")
    expect(run('cat "$XDG_CONFIG_HOME/git/ignore"', []).out).toBe("*.log\n")
    expect(run('cat -- "$1"', [path.join(home, "gitconfig")]).code).not.toBe(0)
  })

  test("instruction files above a folder, but not links in it", () => {
    const parent = path.join(home, "parent")
    const folder = path.join(parent, "between/folder")
    mkdirSync(folder, { recursive: true })
    writeFileSync(path.join(parent, "AGENTS.md"), "above")
    writeFileSync(path.join(parent, "CLAUDE.md"), "also above")
    writeFileSync(path.join(secret, "key"), "secret")
    symlinkSync(path.join(secret, "key"), path.join(folder, "AGENTS.md"))
    const { run } = sandbox([], folder)
    expect(run('cat -- "$1"', [path.join(parent, "AGENTS.md")]).out).toBe("above")
    expect(run('cat -- "$1"', [path.join(parent, "CLAUDE.md")]).out).toBe("also above")
    expect(run('cat -- "$1"', [path.join(folder, "AGENTS.md")]).code).not.toBe(0)
    expect(run('printf x > "$1"', [path.join(folder, "new")]).code).not.toBe(0)
  })

  test("instructions of a folder that cannot be worked in", () => {
    const folder = mkdtempSync(path.join(home, "unused-"))
    writeFileSync(path.join(folder, "AGENTS.md"), "here")
    writeFileSync(path.join(folder, "other"), "other")
    const box = fileSandbox({ cwd: folder, grants: () => [], bwrap: "bwrap", tools })
    const read = (name: string) => Bun.spawnSync(box.wrap(["cat", path.join(folder, name)])).stdout.toString()
    expect(read("AGENTS.md")).toBe("here")
    expect(read("other")).toBe("")
  })

  test("a grant around the home directory", () => {
    expect(sandbox([path.dirname(os.homedir())]).run("true", [])).toMatchObject({ code: 0, err: "" })
  })

  test("a program named by a link into the store", () => {
    const link = path.join(home, "program")
    symlinkSync(realpathSync(Bun.which("cat")!), link)
    expect(sandbox().box.wrap([link]).at(-1)).toBe(realpathSync(link))
  })
})

test("the plugin registers it with the grants and saved outputs", async () => {
  process.env.OPENCODE_SANDBOX_TOOLS = tools
  const repo = clone(repository())
  const plugin = await load(repo)
  delete process.env.OPENCODE_SANDBOX_TOOLS
  const registry = (globalThis as any)[Symbol.for("opencode.sandbox.files")]
  const read = (file: string) => Bun.spawnSync(registry.get(repo.work).wrap(["cat", file])).stdout.toString()
  const lib = path.join(granted, "lib")
  expect(read(lib)).toBe("")
  plugin.answers.push("once")
  await plugin.permission("read", [lib], "once")
  expect(read(lib)).toBe("library")
  await plugin.after("read", "once")
  expect(read(lib)).toBe("")
  const data = path.join(home, "data/opencode/tool-output")
  mkdirSync(data, { recursive: true })
  writeFileSync(path.join(data, "mine"), "output")
  writeFileSync(path.join(data, "other"), "other")
  await plugin.after("webfetch", "call", { outputPath: path.join(data, "mine") })
  expect(read(path.join(data, "mine"))).toBe("output")
  expect(read(path.join(data, "other"))).toBe("")
  await plugin.close()
})

test("a one-time grant ends with a call that fails, is interrupted or is left behind by its script", async () => {
  process.env.OPENCODE_SANDBOX_TOOLS = tools
  const repo = clone(repository())
  const plugin = await load(repo)
  delete process.env.OPENCODE_SANDBOX_TOOLS
  const registry = (globalThis as any)[Symbol.for("opencode.sandbox.files")]
  const lib = path.join(granted, "lib")
  const read = () => Bun.spawnSync(registry.get(repo.work).wrap(["cat", lib])).stdout.toString()
  const ahead = async () => {
    plugin.answers.push("once")
    await plugin.requestAccess({ path: lib, reason: "test" })
  }

  await ahead()
  await expect(plugin.before("grep", { path: repo.origin })).rejects.toThrow()
  expect(read()).toBe("")

  await plugin.before("read", {}, "interrupted")
  plugin.answers.push("once")
  await plugin.permission("read", [lib], "interrupted")
  expect(read()).toBe("library")
  await plugin.emit("session.tool.failed", { sessionID: "session", id: "interrupted" })
  await Bun.sleep(20)
  expect(read()).toBe("")

  await plugin.before("execute", {}, "script")
  await plugin.before("read", {}, "nested", true)
  plugin.answers.push("once")
  await plugin.permission("read", [lib], "nested")
  await plugin.after("execute", "script")
  expect(read()).toBe("")
  await plugin.close()
})
