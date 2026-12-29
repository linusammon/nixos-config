import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { bwrapArgs, type Grant } from "../sandbox/bwrap.ts"
import { load } from "./harness.ts"
import { clone } from "./repo.ts"

const clones = () => realpathSync(process.env.OPENCODE_SANDBOX_CLONES!)

let plugin: Awaited<ReturnType<typeof load>>, outside: string, file: string

beforeEach(async () => {
  plugin = await load()
  outside = mkdtempSync("/tmp/opencode/outside-")
  file = path.join(outside, "file")
  writeFileSync(file, "hunter2")
  writeFileSync(path.join(outside, "other"), "x")
})
afterEach(() => plugin.close())

const folderStep = (folder: string, id: string) => plugin.permission("external_directory", [`${folder}/*`], id, "ask")

describe("a single file", () => {
  test("reading asks for the file only", async () => {
    await plugin.before("read", { path: file }, "one")
    expect((await folderStep(outside, "one")).effect).toBe("allow")
    expect(plugin.asked).toEqual([])
    plugin.answers.push("session")
    expect((await plugin.permission("read", [file], "one")).effect).toBe("allow")
    expect(plugin.asked).toEqual([`Allow read: ${file}?`])
    expect((await plugin.permission("read", [path.join(outside, "other")], "one")).effect).toBe("deny")
  })

  test.each(["write", "edit", "patch", "shell"])("the folder step of %s still asks for the folder", async (tool) => {
    await plugin.before(tool, {}, "one")
    expect((await folderStep(outside, "one")).effect).toBe("deny")
  })

  test("a missing file asks for its folder, whose names the read suggests", async () => {
    await plugin.before("read", {}, "one")
    expect((await plugin.permission("read", [path.join(outside, "no/such")], "one")).effect).toBe("deny")
    expect(plugin.asked).toEqual([`Allow read: ${outside}?`])
  })

  test("a file named * is not judged as its folder", async () => {
    mkdirSync(path.join(plugin.project, "sub"))
    symlinkSync(file, path.join(plugin.project, "sub/*"))
    expect((await plugin.permission("read", ["sub/*"])).effect).toBe("deny")
  })

  test("searching one file asks for it once", async () => {
    plugin.answers.push("once")
    await plugin.before("grep", { path: file }, "one")
    expect((await folderStep(outside, "one")).effect).toBe("allow")
    expect(plugin.asked).toEqual([`Allow read: ${file}?`])
  })

  test("a search of a missing file does not ask for its folder", async () => {
    plugin.answers.push("once")
    const missing = path.join(outside, "missing")
    await plugin.before("grep", { path: missing }, "one")
    expect((await folderStep(outside, "one")).effect).toBe("allow")
    expect(plugin.asked).toEqual([`Allow read: ${missing}?`])
  })

  test("request_access takes a file, also through a link", async () => {
    symlinkSync(file, path.join(outside, "alias"))
    plugin.answers.push("session")
    const result = await plugin.requestAccess({ path: path.join(outside, "alias"), reason: "test" })
    expect(result.content).toContain(`Granted read access to ${file}`)
    expect((await plugin.permission("read", [file])).effect).toBe("allow")
    expect((await plugin.permission("read", [path.join(outside, "other")])).effect).toBe("deny")
    const missing = await plugin.requestAccess({ path: path.join(outside, "missing"), reason: "test" })
    expect(missing.content).toContain("not an existing file or directory")
  })

  test("a .env file asked for by itself is named", async () => {
    writeFileSync(path.join(outside, ".env"), "x")
    await plugin.requestAccess({ path: path.join(outside, ".env"), reason: "test" })
    expect(plugin.forms.at(-1).fields[0].description).toContain(`Contains: ${outside}/.env`)
  })

  test("a command sees a granted file and not its neighbours", () => {
    const missing = path.join(outside, "missing")
    const command = `cat ${file}; ls ${outside}; echo x > ${file} || echo refused`
    const result = Bun.spawnSync(bwrapArgs({ clones: [plugin.clone], command, grants: [{ path: file }, { path: missing }] }))
    expect(result.stdout.toString()).toBe("hunter2file\nrefused\n")
  })
})

describe("a folder around the clones", () => {
  let other: ReturnType<typeof clone>

  beforeEach(() => {
    other = clone()
    writeFileSync(path.join(other.work, "theirs"), "hunter2")
  })

  test("can be granted, without showing the clones to file tools", async () => {
    const around = path.dirname(clones())
    plugin.answers.push("session")
    const result = await plugin.requestAccess({ path: around, reason: "test" })
    expect(result.content).toContain("Granted")
    expect((await plugin.permission("read", [file])).effect).toBe("allow")
    for (const hidden of [clones(), path.join(other.work, "theirs"), path.join(plugin.clone.host, "origin")])
      expect((await plugin.permission("read", [hidden])).effect).toBe("deny")
    symlinkSync(other.work, path.join(outside, "link"))
    expect((await plugin.permission("read", [path.join(outside, "link/theirs")])).effect).toBe("deny")
    expect((await plugin.permission("read", [path.join(plugin.project, "new")])).effect).toBe("allow")
  })

  test.each(["grep", "glob"])("is not searched as a whole by %s", async (tool) => {
    const before = process.env.OPENCODE_SANDBOX_CLONES!
    const around = mkdtempSync("/tmp/opencode/around-")
    process.env.OPENCODE_SANDBOX_CLONES = path.join(around, "clones")
    try {
      const own = await load()
      symlinkSync(around, path.join(outside, "link"))
      for (const folder of [around, path.join(around, "clones"), path.join(outside, "link")])
        await expect(own.before(tool, { path: folder })).rejects.toThrow("contains the sandbox's clones")
      expect(own.asked).toEqual([])
      await own.close()
    } finally {
      process.env.OPENCODE_SANDBOX_CLONES = before
    }
  })

  const run = (command: string, grants: Grant[]) =>
    Bun.spawnSync(bwrapArgs({ clones: [plugin.clone], command, grants })).stdout.toString()

  test("hides the clones from commands, whatever is granted", () => {
    const around = path.dirname(clones())
    symlinkSync(other.work, path.join(outside, "link"))
    const theirs = path.join(other.work, "theirs")
    const grants = [{ path: around }, { path: outside }, { path: other.work }, { path: theirs }]
    const command = `cat ${theirs} ${outside}/link/theirs ${plugin.clone.host}/origin; ls ${clones()}
      echo mine > new; cat new ${file}; git status --short`
    expect(run(command, grants)).toBe(`${path.basename(plugin.clone.directory)}\nmine\nhunter2?? new\n`)
  })

  test("also when the clones are set through a link, or do not exist yet", () => {
    const before = process.env.OPENCODE_SANDBOX_CLONES!
    const folder = mkdtempSync("/tmp/opencode/elsewhere-")
    const around = path.join(folder, "around")
    mkdirSync(around)
    symlinkSync(around, path.join(folder, "link"))
    try {
      process.env.OPENCODE_SANDBOX_CLONES = path.join(folder, "link/clones")
      const command = `touch ${around}/clones/x && ls ${around}; cat ${around}/clones/x && echo writable-mask`
      const result = Bun.spawnSync(bwrapArgs({ folder: outside, command, grants: [{ path: around }] }))
      expect(result.stdout.toString()).toBe("clones\nwritable-mask\n")
      expect(Bun.spawnSync(["ls", path.join(around, "clones")]).stdout.toString()).toBe("")
    } finally {
      process.env.OPENCODE_SANDBOX_CLONES = before
    }
  })
})
