import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { bwrapArgs } from "../sandbox/bwrap.ts"
import { load } from "./harness.ts"
import { clone } from "./repo.ts"

describe("in a clone", () => {
  let plugin: Awaited<ReturnType<typeof load>>

  beforeEach(async () => {
    plugin = await load()
    writeFileSync(path.join(plugin.project, "file"), "x")
  })
  afterEach(() => plugin.close())

  test("an ordinary read is allowed", async () => {
    expect((await plugin.permission("read", ["file"])).effect).toBe("allow")
  })

  test("webfetch is denied", async () => {
    expect((await plugin.permission("webfetch", ["https://example.com"])).effect).toBe("deny")
  })

  test("outside the clone nothing can be written", async () => {
    expect((await plugin.permission("edit", [`${plugin.clone.origin}/file`])).effect).toBe("deny")
    expect((await plugin.permission("edit", [".git/HEAD"])).effect).toBe("deny")
    expect(plugin.asked).toEqual([])
  })

  test("an instruction link above where a linked folder really is, is refused", async () => {
    mkdirSync(path.join(plugin.project, "real/deep"), { recursive: true })
    writeFileSync(path.join(plugin.project, "real/deep/file"), "x")
    symlinkSync("real/deep", path.join(plugin.project, "alias"))
    symlinkSync("/etc/hostname", path.join(plugin.project, "real/AGENTS.md"))
    expect((await plugin.permission("read", ["alias/file"])).effect).toBe("deny")
  })

  test("a search around the original is refused", async () => {
    await expect(plugin.before("grep", { path: "/tmp/opencode" })).rejects.toThrow()
  })

  test("a write in a script does not turn later reads into writes", async () => {
    await plugin.before("execute", {}, "script")
    await plugin.before("write", { path: "file" }, "inner", true)
    await plugin.after("write", "inner")
    await plugin.permission("external_directory", ["/var/empty/*"], "script", "ask")
    expect(plugin.asked.at(-1)).toContain("Allow read: ")
  })

  test.each(["classify", "cd", "opencode_session_read", "machine_copy", "opencode_worktree_create", "opencode_worktree_remove", "automation_create",
    "automation_list", "automation_delete"])("%s is refused", async (name) => {
    await expect(plugin.before(name, {})).rejects.toThrow()
  })

  test.each(["opencode.session.read", "automation.resume", "automation.create", "opencode.worktree_remove", "opencode.session.move",
    "generate_image"])(
    "%s is refused by any spelling",
    async (name) => {
      await expect(plugin.before(name, {})).rejects.toThrow()
    },
  )
})

test("a plain folder can be read but not written", async () => {
  const folder = mkdtempSync("/tmp/opencode/plain-")
  writeFileSync(path.join(folder, "notes"), "hello")
  const result = Bun.spawnSync(bwrapArgs({ folder, command: "cat notes; echo x > new || echo refused" }))
  expect(result.stdout.toString()).toBe("hellorefused\n")
  const plugin = await load(clone(), folder)
  expect((await plugin.permission("read", ["notes"])).effect).toBe("allow")
  expect((await plugin.permission("edit", ["notes"])).effect).toBe("deny")
  expect((await plugin.requestReview()).content).toContain("read-only")
  await plugin.close()
})

async function withData() {
  const home = mkdtempSync("/tmp/opencode/data-")
  const data = path.join(home, "opencode")
  for (const name of ["tool-output", "shell/project", "log"]) mkdirSync(path.join(data, name), { recursive: true })
  const before = process.env.XDG_DATA_HOME
  process.env.XDG_DATA_HOME = home
  const plugin = await load()
  const restore = () => {
    if (before === undefined) delete process.env.XDG_DATA_HOME
    else process.env.XDG_DATA_HOME = before
  }
  return { plugin, home, data, restore }
}

test("only the session's own saved output is read unasked", async () => {
  const { plugin, data, restore } = await withData()
  const [own, other] = ["tool_own", "tool_other"].map((name) => path.join(data, "tool-output", name))
  const shell = path.join(data, "shell/project/sh_own.out")
  for (const file of [own!, other!, shell]) writeFileSync(file, "x")
  await plugin.emit("session.tool.success", { sessionID: "session", metadata: { outputPath: own } })
  await plugin.emit("session.tool.success", { sessionID: "elsewhere", metadata: { outputPath: other } })
  await Bun.sleep(50)
  await plugin.after("shell", "one", { shellID: "sh_own" })

  const folder = `${data}/tool-output/*`
  expect((await plugin.permission("external_directory", [folder], "call", "ask")).effect).toBe("allow")
  for (const file of [own!, shell]) expect((await plugin.permission("read", [file])).effect).toBe("allow")
  await plugin.before("grep", { path: own })
  expect(plugin.asked).toEqual([])

  expect((await plugin.permission("read", [other!])).effect).toBe("deny")
  expect(plugin.asked.at(-1)).toContain(other!)
  await expect(plugin.before("grep", { path: other })).rejects.toThrow()
  await expect(plugin.before("glob", { path: path.join(data, "tool-output") })).rejects.toThrow()
  expect((await plugin.permission("read", [path.join(data, "tool-output")])).effect).toBe("deny")
  restore()
  await plugin.close()
})

const failed = (tool: string, id: string, metadata: Record<string, unknown>) => ({
  tool, sessionID: "session", id, status: "error", error: { metadata },
})

test("an interrupted command's output is the session's own", async () => {
  const { plugin, data, restore } = await withData()
  const file = path.join(data, "shell/project/sh_stopped.out")
  writeFileSync(file, "x")
  await plugin.run("tool.execute.after", failed("shell", "one", { shellID: "sh_stopped" }))
  expect((await plugin.permission("read", [file])).effect).toBe("allow")
  restore()
  await plugin.close()
})

test("saved output is recovered from the session's recorded results", async () => {
  const { plugin, data, restore } = await withData()
  const output = (name: string) => path.join(data, "tool-output", name)
  const files = [output("tool_long"), path.join(data, "shell/project/sh_old.out")]
  for (const file of files) writeFileSync(file, "x")
  const part = (name: string, metadata: object) => ({ type: "tool", name, state: { metadata } })
  plugin.history.push({ type: "user" }, {
    content: [
      part("read", { outputPath: files[0] }),
      part("shell", { shellID: "sh_old" }),
    ],
  })
  for (const file of files) expect((await plugin.permission("read", [file])).effect).toBe("allow")
  restore()
  await plugin.close()
})

test("a plain OpenCode's data is treated like the sandbox's", async () => {
  const home = mkdtempSync("/tmp/opencode/home-")
  const data = path.join(home, ".local/share/opencode")
  mkdirSync(path.join(data, "log"), { recursive: true })
  const spy = spyOn(os, "homedir").mockReturnValue(home)
  try {
    const plugin = await load()
    await plugin.requestAccess({ path: path.join(data, "log"), reason: "test" })
    expect(plugin.forms.at(-1).fields[0].description).toContain("credentials")
    await plugin.close()
    const inside = await load(clone(), path.join(data, "log"))
    await expect(inside.before("read", {})).rejects.toThrow()
    await inside.close()
  } finally {
    spy.mockRestore()
  }
})

test("asking for OpenCode's data says that it holds credentials", async () => {
  const { plugin, home, restore } = await withData()
  for (const folder of [home, path.join(home, "opencode/log")]) {
    await plugin.requestAccess({ path: folder, reason: "test" })
    expect(plugin.forms.at(-1).fields[0].description).toContain("credentials")
  }
  await plugin.requestAccess({ path: "/var/empty", reason: "test" })
  expect(plugin.forms.at(-1).fields[0].description).not.toContain("credentials")
  restore()
  await plugin.close()
})

test("a folder with OpenCode's data is no working folder", async () => {
  const { plugin, home, restore } = await withData()
  await plugin.close()
  for (const folder of [home, path.join(home, "opencode/log")]) {
    const inside = await load(clone(), folder)
    await expect(inside.before("read", {})).rejects.toThrow()
    await inside.close()
  }
  restore()
})

test("the whole of an MCP tool's arguments is shown", async () => {
  const plugin = await load(clone(), undefined, { docs: { type: "remote", command: [] } })
  const event = { sessionID: "session", action: "docs_search", resources: [], metadata: { input: "x".repeat(900) + "end" } }
  await plugin.run("permission.evaluate", { ...event, effect: "allow" })
  expect(plugin.forms.at(-1).fields[0].description).toContain("end")
  await plugin.close()
})

test.each(["opencode_list_mcp_resources", "opencode.read_mcp_resource", "opencode_list_mcp_events"])(
  "%s asks first",
  async (name) => {
    const plugin = await load()
    await expect(plugin.before(name, { server: "docs" })).rejects.toThrow("denied")
    plugin.answers.push("once")
    await plugin.before(name, { server: "docs" })
    expect(plugin.forms.at(-1).fields[0].description).toContain("docs")
    expect(plugin.asked.length).toBe(2)
    await plugin.close()
  },
)
